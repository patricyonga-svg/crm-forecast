import type { createClient } from "@/lib/supabase/server";
import { facilityState, type Facility, type FacilityAlert, type FacilityState } from "@/lib/network";

type Supabase = Awaited<ReturnType<typeof createClient>>;

export type FacilityRow = Facility & { state: FacilityState; openAlerts: FacilityAlert[] };

/** Tous les établissements (par pages de 1 000, limite de Supabase) avec leurs alertes ouvertes et leur état. */
export async function loadNetwork(supabase: Supabase, country?: string | null) {
  const facilities: Facility[] = [];
  for (let from = 0; ; from += 1000) {
    let q = supabase.from("medical_facilities").select("*").order("city").order("commune").order("name").range(from, from + 999);
    if (country) q = q.eq("country_code", country);
    const { data, error } = await q.returns<Facility[]>();
    if (error) throw new Error(error.message);
    facilities.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  const { data: open } = await supabase.from("facility_alerts").select("*").eq("status", "ouverte").order("reported_at", { ascending: false }).returns<FacilityAlert[]>();
  const byFacility = new Map<number, FacilityAlert[]>();
  for (const a of open ?? []) byFacility.set(a.facility_id, [...(byFacility.get(a.facility_id) ?? []), a]);
  const rows: FacilityRow[] = facilities.map((f) => {
    const openAlerts = byFacility.get(f.id) ?? [];
    return { ...f, openAlerts, state: facilityState(f.status, openAlerts.map((a) => a.severity)) };
  });
  return { rows, openAlerts: (open ?? []).filter((a) => rows.some((r) => r.id === a.facility_id)) };
}

export type NetworkFilters = { ville?: string; type?: string; criticite?: string; alertes?: string; q?: string; statut?: string };

const norm = (s: string | null | undefined) =>
  (s ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

export function applyFilters(rows: FacilityRow[], f: NetworkFilters) {
  const q = norm(f.q).trim();
  return rows.filter((r) => {
    if (f.ville) {
      const [city, commune] = f.ville.split("|");
      if (r.city !== city || (commune && r.commune !== commune)) return false;
    }
    if (f.type && r.facility_type !== f.type) return false;
    if (f.criticite && r.state !== f.criticite) return false;
    if (f.alertes === "1" && !r.openAlerts.length) return false;
    if (f.statut && r.status !== f.statut) return false;
    if (q && !norm(`${r.name} ${r.city} ${r.commune ?? ""} ${r.address ?? ""} ${r.phone ?? ""}`).includes(q)) return false;
    return true;
  });
}

/** Options du filtre « Ville / commune » : villes, et communes d'Abidjan (ou de toute ville qui en a). */
export function placeOptions(rows: FacilityRow[]) {
  const cities = new Map<string, Set<string>>();
  for (const r of rows) {
    if (!cities.has(r.city)) cities.set(r.city, new Set());
    if (r.commune) cities.get(r.city)!.add(r.commune);
  }
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(r.city, (counts.get(r.city) ?? 0) + 1);
  return [...cities.entries()]
    .sort((a, b) => (counts.get(b[0])! - counts.get(a[0])!) || a[0].localeCompare(b[0], "fr"))
    .map(([city, communes]) => ({ city, count: counts.get(city)!, communes: [...communes].sort((a, b) => a.localeCompare(b, "fr")) }));
}
