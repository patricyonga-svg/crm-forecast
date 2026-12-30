import Link from "next/link";
import { getReferences, getSession } from "@/lib/session";
import {
  alertTypeLabel,
  averageResolutionDays,
  canManageNetwork,
  durationLabel,
  FACILITY_TYPES,
  placeLabel,
  SEVERITIES,
  SEVERITY_BADGE,
  STATE_COLOR,
  STATE_LABEL,
  typeLabel,
  type FacilityAlert,
  type FacilityState,
} from "@/lib/network";
import { NetworkMap, type MapPoint } from "@/components/NetworkMap";
import { NetworkFilters } from "@/components/NetworkFilters";
import { applyFilters, loadNetwork, placeOptions, type NetworkFilters as Filters } from "./data";

export const dynamic = "force-dynamic";

type Search = Filters & { vue?: string; pays?: string };

const fmtDateTime = (iso: string) =>
  new Date(iso).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Abidjan" });

export default async function NetworkPage({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const { supabase, profile } = await getSession();
  const refs = await getReferences(supabase);
  const country = sp.pays || "CI";
  const vue = sp.vue === "liste" || sp.vue === "alertes" ? sp.vue : "carte";
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const [{ rows, openAlerts }, resolved, people] = await Promise.all([
    loadNetwork(supabase, country),
    supabase.from("facility_alerts").select("*").eq("status", "resolue").gte("resolved_at", since).order("resolved_at", { ascending: false }).returns<FacilityAlert[]>(),
    supabase.from("profiles").select("id, full_name"),
  ]);
  const names = new Map((people.data ?? []).map((p) => [p.id as string, p.full_name as string]));
  const byId = new Map(rows.map((r) => [r.id, r]));
  const recentResolved = (resolved.data ?? []).filter((a) => byId.has(a.facility_id));
  const filtered = applyFilters(rows, sp);
  const visibleIds = new Set(filtered.map((r) => r.id));
  const visibleAlerts = openAlerts.filter((a) => visibleIds.has(a.facility_id));
  const manage = canManageNetwork(profile?.role);
  const places = placeOptions(rows);
  const countryName = refs.countries.find((c) => c.code === country)?.name ?? country;

  const sevCount = (s: string) => openAlerts.filter((a) => a.severity === s).length;
  const avg = averageResolutionDays(recentResolved);
  const points: MapPoint[] = filtered
    .filter((r) => r.latitude != null && r.longitude != null)
    .map((r) => ({
      id: r.id,
      name: r.name,
      lat: r.latitude!,
      lng: r.longitude!,
      state: r.state,
      subtitle: `${typeLabel(r.facility_type)} · ${placeLabel(r)}${r.phone ? ` · ${r.phone}` : ""}`,
      alert: r.openAlerts[0] ? alertTypeLabel(r.openAlerts[0].alert_type) : null,
      approximate: !r.position_precise,
    }));
  const tab = (v: string) => {
    const p = new URLSearchParams(Object.entries(sp).filter(([k, val]) => k !== "vue" && typeof val === "string" && val) as [string, string][]);
    if (v !== "carte") p.set("vue", v);
    return `/reseau${p.toString() ? `?${p}` : ""}`;
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="eyebrow">Réseau médical</div>
          <h1 className="text-2xl font-bold">Suivi du réseau de soins</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <nav className="flex gap-1 rounded-lg bg-zinc-100 p-1 text-sm font-semibold">
            {[
              ["carte", "Carte"],
              ["liste", "Liste"],
              ["alertes", `Alertes${openAlerts.length ? ` (${openAlerts.length})` : ""}`],
            ].map(([v, label]) => (
              <Link key={v} href={tab(v)} className={`rounded-md px-3 py-1.5 ${vue === v ? "bg-white text-brand-navy shadow-sm" : "text-zinc-500 hover:text-brand-navy"}`}>
                {label}
              </Link>
            ))}
          </nav>
          {manage && (
            <Link href={`/reseau/nouveau?pays=${country}`} className="btn">
              + Ajouter un établissement
            </Link>
          )}
        </div>
      </div>

      <NetworkFilters
        filters={[
          { name: "pays", label: "Pays", options: refs.countries.map((c) => ({ value: c.code === "CI" ? "" : c.code, label: c.name })) },
          {
            name: "ville",
            label: "Ville / commune",
            options: [{ value: "", label: "Toutes" }],
            groups: places.map((p) => ({
              label: `${p.city} (${p.count})`,
              options: [{ value: p.city, label: p.communes.length ? `${p.city} : toutes les communes` : p.city }, ...p.communes.map((c) => ({ value: `${p.city}|${c}`, label: `${p.city} · ${c}` }))],
            })),
          },
          { name: "type", label: "Type", options: [{ value: "", label: "Tous" }, ...FACILITY_TYPES.map((t) => ({ value: t.value, label: t.label }))] },
          {
            name: "criticite",
            label: "État",
            options: [{ value: "", label: "Tous" }, ...(["grande", "moyenne", "basse", "normal", "retire"] as FacilityState[]).map((s) => ({ value: s, label: STATE_LABEL[s] }))],
          },
          { name: "statut", label: "Statut", options: [{ value: "", label: "Tous" }, { value: "actif", label: "Dans le réseau" }, { value: "retire", label: "Retirés" }] },
        ]}
      />

      <p className="text-sm text-zinc-600 md:hidden">
        {rows.filter((r) => r.status === "actif").length.toLocaleString("fr-FR")} établissements ·{" "}
        <b style={{ color: openAlerts.length ? STATE_COLOR.grande : STATE_COLOR.normal }}>{plural(openAlerts.length, "alerte ouverte", "alertes ouvertes")}</b>
        {!!openAlerts.length && ` (${plural(sevCount("grande"), "grande", "grandes")}, ${plural(sevCount("moyenne"), "moyenne", "moyennes")}, ${plural(sevCount("basse"), "basse", "basses")})`}
      </p>
      <div className="hidden grid-cols-6 gap-2 md:grid">
        <Kpi value={rows.filter((r) => r.status === "actif").length.toLocaleString("fr-FR")} label={`établissements · ${countryName}`} />
        <Kpi value={String(openAlerts.length)} label="alertes ouvertes" />
        {SEVERITIES.map((s) => (
          <Kpi key={s.value} value={String(sevCount(s.value))} label={`criticité ${s.label.toLowerCase()}`} color={STATE_COLOR[s.value]} />
        ))}
        <Kpi value={avg == null ? "—" : `${avg.toLocaleString("fr-FR")} j`} label="délai moyen de résolution (30 j)" />
      </div>

      {!rows.length && (
        <div className="card text-sm text-zinc-600">
          Aucun établissement pour {countryName} pour l&apos;instant.{manage ? " Utilisez « + Ajouter un établissement » pour commencer." : ""}
        </div>
      )}

      {vue === "carte" && !!rows.length && (
        <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
          <div>
            <NetworkMap points={points} height="min(65vh, 620px)" />
            <p className="mt-2 text-xs text-zinc-500">
              {points.length.toLocaleString("fr-FR")} établissements affichés. Un clic sur un point ouvre son résumé. Les positions marquées « approximatives » sont au centre de leur commune : on les
              précise depuis la fiche.
            </p>
          </div>
          <div>
            <div className="mb-2 flex items-center justify-between">
              <b>Alertes ouvertes</b>
              {!!visibleAlerts.length && (
                <Link href={tab("alertes")} className="text-xs font-semibold text-brand-blue">
                  Tout voir →
                </Link>
              )}
            </div>
            {!visibleAlerts.length && <p className="card text-sm text-zinc-500">Aucune alerte ouverte : tout le réseau affiché est au vert.</p>}
            <div className="space-y-2">
              {[...visibleAlerts]
                .sort((a, b) => sevRank(b.severity) - sevRank(a.severity))
                .slice(0, 8)
                .map((a) => {
                  const f = byId.get(a.facility_id)!;
                  return (
                    <Link key={a.id} href={`/reseau/${f.id}`} className="block rounded-lg border border-l-4 border-zinc-200 bg-white px-3 py-2 hover:bg-zinc-50" style={{ borderLeftColor: STATE_COLOR[a.severity] }}>
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-semibold">{f.name}</span>
                        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${SEVERITY_BADGE[a.severity]}`}>{SEVERITIES.find((s) => s.value === a.severity)?.label}</span>
                      </div>
                      <div className="text-xs text-zinc-500">
                        {alertTypeLabel(a.alert_type)} · {placeLabel(f)} · {fmtDateTime(a.reported_at)}
                      </div>
                    </Link>
                  );
                })}
            </div>
          </div>
        </div>
      )}

      {vue === "liste" && !!rows.length && (
        <div className="card overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead className="bg-zinc-50 text-left text-xs uppercase tracking-wide text-zinc-500">
              <tr>
                <th className="px-3 py-2">Établissement</th>
                <th className="px-3 py-2">Type</th>
                <th className="px-3 py-2">Ville / commune</th>
                <th className="px-3 py-2">Téléphone</th>
                <th className="hidden px-3 py-2 lg:table-cell">Situation</th>
                <th className="px-3 py-2">État</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((r) => (
                <tr key={r.id} className="border-t border-zinc-100 hover:bg-zinc-50">
                  <td className="px-3 py-2">
                    <Link href={`/reseau/${r.id}`} className="font-semibold hover:underline">
                      {r.name}
                    </Link>
                  </td>
                  <td className="px-3 py-2 text-zinc-600">{typeLabel(r.facility_type)}</td>
                  <td className="px-3 py-2 text-zinc-600">{placeLabel(r)}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-zinc-600">{r.phone ?? "—"}</td>
                  <td className="hidden max-w-80 truncate px-3 py-2 text-zinc-500 lg:table-cell" title={r.address ?? ""}>
                    {r.address}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold" style={{ color: STATE_COLOR[r.state] }}>
                      <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: STATE_COLOR[r.state] }} />
                      {STATE_LABEL[r.state]}
                      {r.openAlerts.length > 1 && ` (${r.openAlerts.length})`}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!filtered.length && <p className="p-4 text-sm text-zinc-500">Aucun établissement ne correspond aux filtres.</p>}
          <p className="border-t border-zinc-100 px-3 py-2 text-xs text-zinc-500">{filtered.length.toLocaleString("fr-FR")} établissements</p>
        </div>
      )}

      {vue === "alertes" && !!rows.length && (
        <div className="space-y-6">
          <AlertTable title={`Alertes ouvertes (${visibleAlerts.length})`} alerts={[...visibleAlerts].sort((a, b) => sevRank(b.severity) - sevRank(a.severity))} byId={byId} names={names} />
          <AlertTable title={`Résolues ces 30 derniers jours (${recentResolved.filter((a) => visibleIds.has(a.facility_id)).length})`} alerts={recentResolved.filter((a) => visibleIds.has(a.facility_id))} byId={byId} names={names} resolved />
        </div>
      )}
    </div>
  );
}

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

const sevRank = (s: string) => ({ grande: 3, moyenne: 2, basse: 1 })[s] ?? 0;

function Kpi({ value, label, color }: { value: string; label: string; color?: string }) {
  return (
    <div className="card py-3">
      <div className="text-2xl font-bold" style={color ? { color } : undefined}>
        {value}
      </div>
      <div className="flex items-center gap-1.5 text-xs text-zinc-500">
        {color && <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: color }} />}
        {label}
      </div>
    </div>
  );
}

function AlertTable({
  title,
  alerts,
  byId,
  names,
  resolved,
}: {
  title: string;
  alerts: FacilityAlert[];
  byId: Map<number, { id: number; name: string; city: string; commune: string | null }>;
  names: Map<string, string>;
  resolved?: boolean;
}) {
  return (
    <section>
      <h2 className="mb-2 font-bold">{title}</h2>
      <div className="card overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="bg-zinc-50 text-left text-xs uppercase tracking-wide text-zinc-500">
            <tr>
              <th className="px-3 py-2">Criticité</th>
              <th className="px-3 py-2">Établissement</th>
              <th className="px-3 py-2">Anomalie</th>
              <th className="px-3 py-2">Signalée</th>
              <th className="px-3 py-2">{resolved ? "Résolution" : "Ouverte depuis"}</th>
            </tr>
          </thead>
          <tbody>
            {alerts.map((a) => {
              const f = byId.get(a.facility_id)!;
              return (
                <tr key={a.id} className="border-t border-zinc-100 align-top">
                  <td className="px-3 py-2">
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${SEVERITY_BADGE[a.severity]}`}>{SEVERITIES.find((s) => s.value === a.severity)?.label}</span>
                  </td>
                  <td className="px-3 py-2">
                    <Link href={`/reseau/${f.id}`} className="font-semibold hover:underline">
                      {f.name}
                    </Link>
                    <div className="text-xs text-zinc-500">{placeLabel(f)}</div>
                  </td>
                  <td className="px-3 py-2">
                    <b>{alertTypeLabel(a.alert_type)}</b>
                    <div className="max-w-md text-xs text-zinc-600">{a.description}</div>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-xs text-zinc-600">
                    {fmtDateTime(a.reported_at)}
                    <div>{names.get(a.reported_by ?? "") ?? ""}</div>
                  </td>
                  <td className="px-3 py-2 text-xs text-zinc-600">
                    {resolved ? (
                      <>
                        <span className="font-semibold text-emerald-700">Résolue en {durationLabel(a.reported_at, a.resolved_at!)}</span>
                        <div className="max-w-xs">« {a.resolution_comment} »</div>
                        <div>{names.get(a.resolved_by ?? "") ?? ""}</div>
                      </>
                    ) : (
                      durationLabel(a.reported_at)
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!alerts.length && <p className="p-4 text-sm text-zinc-500">Aucune alerte.</p>}
      </div>
    </section>
  );
}
