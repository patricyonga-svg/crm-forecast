"use client";

import "leaflet/dist/leaflet.css";
import { useEffect, useRef } from "react";
import type { Map as LeafletMap, LayerGroup } from "leaflet";
import { STATE_COLOR, STATE_LABEL, type FacilityState } from "@/lib/network";

export type MapPoint = {
  id: number;
  name: string;
  lat: number;
  lng: number;
  state: FacilityState;
  subtitle: string;
  alert?: string | null;
  approximate?: boolean;
};

const ORDER: FacilityState[] = ["normal", "retire", "basse", "moyenne", "grande"];

/**
 * Carte OpenStreetMap des établissements : un point par établissement, couleur = état.
 * Les points en alerte sont dessinés au-dessus. `onPick` (fiche) : un clic sur la carte propose une nouvelle position.
 */
export function NetworkMap({
  points,
  height = 560,
  focus,
  onPick,
  picked,
  legend = true,
  cluster = true,
}: {
  points: MapPoint[];
  height?: number | string;
  focus?: { lat: number; lng: number; zoom?: number } | null;
  onPick?: (lat: number, lng: number) => void;
  picked?: { lat: number; lng: number } | null;
  legend?: boolean;
  cluster?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const layer = useRef<LayerGroup | null>(null);
  const pickLayer = useRef<LayerGroup | null>(null);
  const pickRef = useRef(onPick);
  pickRef.current = onPick;
  const fitted = useRef(false);
  const drawRef = useRef<(() => void) | null>(null);

  // Création de la carte (une seule fois).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const L = (await import("leaflet")).default;
      if (cancelled || !box.current || map.current) return;
      const m = L.map(box.current, { preferCanvas: true, zoomControl: true, attributionControl: true }).setView([7.6, -5.5], 7);
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(m);
      layer.current = L.layerGroup().addTo(m);
      pickLayer.current = L.layerGroup().addTo(m);
      m.on("click", (e) => pickRef.current?.(e.latlng.lat, e.latlng.lng));
      m.on("zoomend", () => drawRef.current?.());
      map.current = m;
      draw(L);
    })();
    return () => {
      cancelled = true;
      map.current?.remove();
      map.current = null;
      fitted.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function draw(Lmod?: typeof import("leaflet")) {
    const L = Lmod ?? (await import("leaflet")).default;
    const m = map.current;
    const g = layer.current;
    if (!m || !g) return;
    if (!fitted.current) {
      fitted.current = true;
      if (focus) m.setView([focus.lat, focus.lng], focus.zoom ?? 15, { animate: false });
      else if (points.length) m.fitBounds(L.latLngBounds(points.map((p) => [p.lat, p.lng] as [number, number])).pad(0.05), { maxZoom: 15, animate: false });
    }
    g.clearLayers();
    const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
    const zoom = m.getZoom();
    // Regroupement quand on dézoome : les points proches (grille de 56 px) forment une bulle avec leur nombre,
    // de la couleur de l'alerte la plus grave. Un clic sur la bulle zoome dessus.
    const cells = new Map<string, MapPoint[]>();
    if (cluster && zoom < 14) {
      for (const p of points) {
        const pt = m.project([p.lat, p.lng], zoom);
        const key = `${Math.floor(pt.x / 56)}:${Math.floor(pt.y / 56)}`;
        cells.set(key, [...(cells.get(key) ?? []), p]);
      }
    } else {
      points.forEach((p, i) => cells.set(String(i), [p]));
    }
    const singles: MapPoint[] = [];
    for (const group of cells.values()) {
      if (group.length < 4) {
        singles.push(...group);
        continue;
      }
      const worst = group.reduce<FacilityState>((w, p) => (ORDER.indexOf(p.state) > ORDER.indexOf(w) ? p.state : w), "normal");
      const alerts = group.filter((p) => p.state !== "normal" && p.state !== "retire").length;
      const lat = group.reduce((s, p) => s + p.lat, 0) / group.length;
      const lng = group.reduce((s, p) => s + p.lng, 0) / group.length;
      const size = Math.round(Math.min(54, 24 + Math.sqrt(group.length) * 2.2));
      const icon = L.divIcon({
        className: "",
        iconSize: [size, size],
        html:
          `<div style="position:relative;width:${size}px;height:${size}px;border-radius:50%;background:${STATE_COLOR[worst]};opacity:.92;border:3px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.3);display:flex;align-items:center;justify-content:center;color:#fff;font-weight:700;font-size:12px">${group.length}` +
          (alerts ? `<span style="position:absolute;top:-6px;right:-6px;min-width:18px;height:18px;border-radius:9px;background:#fff;color:${STATE_COLOR[worst]};border:2px solid ${STATE_COLOR[worst]};font-size:10px;line-height:14px;text-align:center;padding:0 2px">${alerts}</span>` : "") +
          `</div>`,
      });
      L.marker([lat, lng], { icon, title: `${group.length} établissements${alerts ? `, dont ${alerts} en alerte` : ""}`, zIndexOffset: ORDER.indexOf(worst) * 100 })
        .on("click", () => m.fitBounds(L.latLngBounds(group.map((p) => [p.lat, p.lng] as [number, number])).pad(0.2), { maxZoom: 16 }))
        .addTo(g);
    }
    const sorted = singles.sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state));
    for (const p of sorted) {
      const alert = p.state !== "normal" && p.state !== "retire";
      if (p.state === "grande") L.circleMarker([p.lat, p.lng], { radius: 13, color: STATE_COLOR.grande, weight: 2, opacity: 0.45, fill: false, interactive: false }).addTo(g);
      const marker = L.circleMarker([p.lat, p.lng], {
        radius: alert ? 8 : 5.5,
        color: "#ffffff",
        weight: alert ? 2 : 1.2,
        fillColor: STATE_COLOR[p.state],
        fillOpacity: 0.95,
      });
      marker.bindPopup(
        `<div style="font-family:inherit;min-width:180px"><a href="/reseau/${p.id}" style="font-weight:700;color:#14213d">${esc(p.name)}</a>` +
          `<div style="color:#5b6478;font-size:12px;margin-top:2px">${esc(p.subtitle)}</div>` +
          `<div style="margin-top:6px;font-size:12px;font-weight:600;color:${STATE_COLOR[p.state]}">● ${STATE_LABEL[p.state]}${p.alert ? ` · ${esc(p.alert)}` : ""}</div>` +
          (p.approximate ? `<div style="color:#8a6400;font-size:11px;margin-top:4px">Position approximative</div>` : "") +
          `<a href="/reseau/${p.id}" style="display:inline-block;margin-top:8px;font-size:12px;font-weight:600;color:#2a78d6">Ouvrir la fiche →</a></div>`,
      );
      marker.addTo(g);
    }
  }

  drawRef.current = () => void draw();
  useEffect(() => {
    fitted.current = false;
    draw();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [points, focus?.lat, focus?.lng]);

  // Marqueur de la position proposée (fiche).
  useEffect(() => {
    (async () => {
      const L = (await import("leaflet")).default;
      const g = pickLayer.current;
      if (!g) return;
      g.clearLayers();
      if (picked) L.circleMarker([picked.lat, picked.lng], { radius: 9, color: "#2a78d6", weight: 3, fillColor: "#ffffff", fillOpacity: 1 }).addTo(g);
    })();
  }, [picked?.lat, picked?.lng, picked]);

  return (
    <div className="relative isolate overflow-hidden rounded-xl border border-zinc-200" style={{ height }}>
      <div ref={box} className="h-full w-full bg-[#e9eef2]" style={{ cursor: onPick ? "crosshair" : undefined }} />
      {legend && (
        <div className="pointer-events-none absolute bottom-2 left-2 z-[500] flex max-w-[calc(100%-1rem)] flex-wrap gap-x-3 rounded-lg bg-white/95 px-2.5 py-1.5 text-[11px] leading-5 shadow md:bottom-3 md:left-3 md:block md:px-3 md:py-2 md:text-xs md:leading-6">
          <div className="hidden font-semibold md:block">Légende</div>
          {(["normal", "basse", "moyenne", "grande", "retire"] as FacilityState[]).map((s) => (
            <div key={s} className="flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-full ring-1 ring-black/10" style={{ background: STATE_COLOR[s] }} />
              {STATE_LABEL[s]}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
