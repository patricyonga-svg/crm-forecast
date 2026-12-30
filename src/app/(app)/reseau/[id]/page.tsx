import Link from "next/link";
import { notFound } from "next/navigation";
import { getReferences, getSession } from "@/lib/session";
import {
  alertTypeLabel,
  averageResolutionDays,
  canManageNetwork,
  durationLabel,
  facilityState,
  placeLabel,
  severityLabel,
  SEVERITY_BADGE,
  STATE_COLOR,
  STATE_LABEL,
  typeLabel,
  type Facility,
  type FacilityAlert,
} from "@/lib/network";
import type { MapPoint } from "@/components/NetworkMap";
import { AlertUpdateForm, FacilityForm, PositionEditor, ReportAlertForm, ResolveAlertForm } from "../forms";
import { deleteFacility, reopenAlert, setFacilityStatus } from "../actions";

export const dynamic = "force-dynamic";

type Update = { id: number; alert_id: number; author: string | null; comment: string; created_at: string };

const fmt = (iso: string) => new Date(iso).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Abidjan" });

export default async function FacilityPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ modifier?: string }> }) {
  const { id } = await params;
  const { modifier } = await searchParams;
  const { supabase, profile } = await getSession();
  const { data: f } = await supabase.from("medical_facilities").select("*").eq("id", Number(id)).maybeSingle<Facility>();
  if (!f) notFound();
  const [alertsRes, people, refs, neighboursRes, citiesRes] = await Promise.all([
    supabase.from("facility_alerts").select("*").eq("facility_id", f.id).order("reported_at", { ascending: false }).returns<FacilityAlert[]>(),
    supabase.from("profiles").select("id, full_name"),
    getReferences(supabase),
    f.latitude != null
      ? supabase
          .from("medical_facilities")
          .select("id, name, latitude, longitude, status, facility_type")
          .gte("latitude", f.latitude - 0.02)
          .lte("latitude", f.latitude + 0.02)
          .gte("longitude", f.longitude! - 0.02)
          .lte("longitude", f.longitude! + 0.02)
          .limit(300)
      : Promise.resolve({ data: [] as { id: number; name: string; latitude: number; longitude: number; status: string; facility_type: string }[] }),
    supabase.from("medical_facilities").select("city").eq("country_code", f.country_code).limit(1000),
  ]);
  const alerts = alertsRes.data ?? [];
  const open = alerts.filter((a) => a.status === "ouverte");
  const closed = alerts.filter((a) => a.status === "resolue");
  const { data: updates } = open.length
    ? await supabase.from("facility_alert_updates").select("*").in("alert_id", open.map((a) => a.id)).order("created_at").returns<Update[]>()
    : { data: [] as Update[] };
  const names = new Map((people.data ?? []).map((p) => [p.id as string, p.full_name as string]));
  const who = (uid: string | null) => (uid ? (names.get(uid) ?? "?") : "Import");
  const state = facilityState(f.status, open.map((a) => a.severity));
  const manage = canManageNetwork(profile?.role);
  const countryName = refs.countries.find((c) => c.code === f.country_code)?.name ?? f.country_code;
  const yearAgo = Date.now() - 365 * 86_400_000;
  const lastYear = alerts.filter((a) => new Date(a.reported_at).getTime() >= yearAgo);
  const avg = averageResolutionDays(closed);
  const neighbours: MapPoint[] = (neighboursRes.data ?? []).map((n) => ({
    id: n.id,
    name: n.name,
    lat: n.latitude,
    lng: n.longitude,
    state: n.id === f.id ? state : n.status === "retire" ? "retire" : "normal",
    subtitle: typeLabel(n.facility_type),
  }));
  const cities = [...new Set((citiesRes.data ?? []).map((c) => c.city as string))].sort((a, b) => a.localeCompare(b, "fr"));

  return (
    <div className="space-y-4">
      <div className="text-xs text-zinc-500">
        <Link href="/reseau" className="hover:underline">
          Réseau médical
        </Link>{" "}
        › {countryName} › {placeLabel(f)}
      </div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{f.name}</h1>
          <div className="mt-1 flex flex-wrap gap-2 text-xs font-semibold">
            <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5" style={{ background: `${STATE_COLOR[state]}22`, color: STATE_COLOR[state] }}>
              ● {STATE_LABEL[state]}
              {open.length > 1 && ` · ${open.length} alertes ouvertes`}
            </span>
            <span className="rounded-full bg-zinc-100 px-2.5 py-0.5 text-zinc-600">{typeLabel(f.facility_type)}</span>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {f.phone && (
            <a href={`tel:${f.phone.replace(/\s/g, "")}`} className="btn-secondary">
              📞 Appeler
            </a>
          )}
          {manage && (
            <Link href={modifier ? `/reseau/${f.id}` : `/reseau/${f.id}?modifier=1`} className="btn-secondary">
              {modifier ? "Fermer la modification" : "Modifier"}
            </Link>
          )}
          <a href="#signaler" className="btn-orange">
            ⚠ Signaler une anomalie
          </a>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <section className="card space-y-4">
          <div className="eyebrow">Informations</div>
          {modifier && manage ? (
            <FacilityForm facility={f} countries={refs.countries} cities={cities} />
          ) : (
            <dl className="grid grid-cols-[130px_1fr] gap-x-3 gap-y-2 text-sm">
              <dt className="text-zinc-500">Pays</dt>
              <dd>{countryName}</dd>
              <dt className="text-zinc-500">Ville / commune</dt>
              <dd>{placeLabel(f)}</dd>
              <dt className="text-zinc-500">Type</dt>
              <dd>{typeLabel(f.facility_type)}</dd>
              <dt className="text-zinc-500">Téléphone</dt>
              <dd>{f.phone ?? "—"}</dd>
              <dt className="text-zinc-500">Situation</dt>
              <dd>{f.address ?? "—"}</dd>
              {f.notes && (
                <>
                  <dt className="text-zinc-500">Notes</dt>
                  <dd className="whitespace-pre-line">{f.notes}</dd>
                </>
              )}
              <dt className="text-zinc-500">Statut</dt>
              <dd>{f.status === "retire" ? "Retiré du réseau" : "Dans le réseau"}</dd>
            </dl>
          )}
          {manage ? (
            <PositionEditor facility={f} neighbours={neighbours} />
          ) : (
            !f.position_precise && <p className="rounded-md bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-800">Position approximative (centre de la commune).</p>
          )}
          {manage && (
            <div className="space-y-2 border-t border-zinc-100 pt-3">
              <form action={setFacilityStatus}>
                <input type="hidden" name="id" value={f.id} />
                <input type="hidden" name="status" value={f.status === "retire" ? "actif" : "retire"} />
                <button className="btn-secondary w-full">{f.status === "retire" ? "Remettre dans le réseau" : "Retirer du réseau (garde l'historique)"}</button>
              </form>
              <details className="text-sm">
                <summary className="cursor-pointer text-xs font-semibold text-red-700">Supprimer définitivement…</summary>
                <form action={deleteFacility} className="mt-2 space-y-2">
                  <input type="hidden" name="id" value={f.id} />
                  <p className="text-xs text-zinc-600">La fiche et tout son historique d&apos;alertes seront effacés. Préférez « Retirer du réseau » pour garder l&apos;historique. Tapez SUPPRIMER pour confirmer.</p>
                  <input name="confirm" className="input" placeholder="SUPPRIMER" />
                  <button className="btn bg-red-700 hover:bg-red-800">Supprimer</button>
                </form>
              </details>
            </div>
          )}
        </section>

        <section className="card space-y-4">
          <div className="eyebrow">{open.length ? `Alertes en cours (${open.length})` : "Alertes en cours"}</div>
          {!open.length && <p className="text-sm text-emerald-700">Aucune alerte ouverte : établissement au vert.</p>}
          {open.map((a) => (
            <div key={a.id} className="space-y-3 rounded-lg border border-l-4 border-zinc-200 p-3" style={{ borderLeftColor: STATE_COLOR[a.severity] }}>
              <div className="flex items-start justify-between gap-2">
                <b>{alertTypeLabel(a.alert_type)}</b>
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${SEVERITY_BADGE[a.severity]}`}>{severityLabel(a.severity)}</span>
              </div>
              <p className="whitespace-pre-line text-sm">{a.description}</p>
              <p className="text-xs text-zinc-500">
                Signalée par {who(a.reported_by)} le {fmt(a.reported_at)}
                {a.source && ` · ${a.source}`} · ouverte depuis {durationLabel(a.reported_at)}
              </p>
              {(updates ?? []).some((u) => u.alert_id === a.id) && (
                <ol className="space-y-2 border-l-2 border-zinc-200 pl-3 text-sm">
                  {(updates ?? [])
                    .filter((u) => u.alert_id === a.id)
                    .map((u) => (
                      <li key={u.id}>
                        <span className="text-xs font-semibold text-zinc-500">
                          {fmt(u.created_at)} · {who(u.author)}
                        </span>
                        <div className="whitespace-pre-line">{u.comment}</div>
                      </li>
                    ))}
                </ol>
              )}
              <AlertUpdateForm alertId={a.id} facilityId={f.id} />
              {manage ? (
                <ResolveAlertForm alertId={a.id} facilityId={f.id} lastOpen={open.length === 1} />
              ) : (
                <p className="text-xs text-zinc-500">🔒 La résolution est réservée aux profils Administrateur et Admin Réseau.</p>
              )}
            </div>
          ))}
          <div id="signaler" className="scroll-mt-4 border-t border-zinc-100 pt-4">
            <div className="eyebrow mb-3">Signaler une anomalie</div>
            <ReportAlertForm facilityId={f.id} />
          </div>
        </section>

        <section className="card space-y-3">
          <div className="eyebrow">Historique des alertes</div>
          <div className="flex gap-6">
            <div>
              <div className="text-xl font-bold">{lastYear.length}</div>
              <div className="text-xs text-zinc-500">alertes en 12 mois</div>
            </div>
            <div>
              <div className="text-xl font-bold">{avg == null ? "—" : `${avg.toLocaleString("fr-FR")} j`}</div>
              <div className="text-xs text-zinc-500">délai moyen de résolution</div>
            </div>
          </div>
          {!closed.length && <p className="text-sm text-zinc-500">Aucune alerte résolue pour l&apos;instant.</p>}
          {closed.map((a) => (
            <div key={a.id} className="rounded-lg border border-l-4 border-zinc-200 p-3 text-sm" style={{ borderLeftColor: STATE_COLOR.normal }}>
              <div className="flex items-start justify-between gap-2">
                <b>{alertTypeLabel(a.alert_type)}</b>
                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800">Résolue</span>
              </div>
              <p className="text-xs text-zinc-600">{a.description}</p>
              <p className="mt-1 text-xs text-zinc-500">
                {severityLabel(a.severity)} · {fmt(a.reported_at)} → {fmt(a.back_to_normal_at ?? a.resolved_at!)} ({durationLabel(a.reported_at, a.resolved_at!)}) · {who(a.resolved_by)}
              </p>
              <p className="mt-1 text-xs">
                « {a.resolution_comment} »{a.resolution_cause && <span className="text-zinc-500"> · {a.resolution_cause}</span>}
              </p>
              {manage && (
                <form action={reopenAlert} className="mt-1">
                  <input type="hidden" name="alert_id" value={a.id} />
                  <input type="hidden" name="facility_id" value={f.id} />
                  <button className="text-xs font-semibold text-brand-blue hover:underline">Rouvrir</button>
                </form>
              )}
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}
