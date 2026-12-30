"use client";

import { useActionState, useState } from "react";
import { SubmitButton } from "@/components/SubmitButton";
import { NetworkMap, type MapPoint } from "@/components/NetworkMap";
import { ALERT_SOURCES, ALERT_TYPES, FACILITY_TYPES, RESOLUTION_CAUSES, SEVERITIES, STATE_COLOR, type Facility } from "@/lib/network";
import { addAlertUpdate, createFacility, reportAlert, resolveAlert, setFacilityPosition, updateFacility, type NetworkFormState } from "./actions";

function Message({ state }: { state: NetworkFormState }) {
  if (state.error) return <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">{state.error}</p>;
  if (state.ok) return <p className="rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{state.ok}</p>;
  return null;
}

const label = "mb-1 block text-xs font-semibold text-zinc-600";

/** Fiche établissement : création (sans `facility`) ou modification. */
export function FacilityForm({ facility, countries, defaultCountry = "CI", cities }: { facility?: Facility; countries: { code: string; name: string }[]; defaultCountry?: string; cities: string[] }) {
  const [state, action] = useActionState(facility ? updateFacility : createFacility, {});
  return (
    <form action={action} className="space-y-3">
      {facility && <input type="hidden" name="id" value={facility.id} />}
      <div className="grid gap-3 md:grid-cols-2">
        <div className="md:col-span-2">
          <label className={label}>Nom *</label>
          <input name="name" required defaultValue={facility?.name} className="input" />
        </div>
        <div>
          <label className={label}>Type *</label>
          <select name="facility_type" required defaultValue={facility?.facility_type ?? ""} className="input">
            <option value="" disabled>
              Choisir…
            </option>
            {FACILITY_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={label}>Pays *</label>
          <select name="country_code" defaultValue={facility?.country_code ?? defaultCountry} className="input">
            {countries.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={label}>Ville *</label>
          <input name="city" required defaultValue={facility?.city} list="network-cities" className="input" placeholder="Abidjan, Bouaké…" />
          <datalist id="network-cities">
            {cities.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </div>
        <div>
          <label className={label}>Commune / quartier</label>
          <input name="commune" defaultValue={facility?.commune ?? ""} className="input" placeholder="Cocody, Yopougon…" />
        </div>
        <div>
          <label className={label}>Téléphone</label>
          <input name="phone" defaultValue={facility?.phone ?? ""} className="input" inputMode="tel" />
        </div>
        <div>
          <label className={label}>Situation géographique</label>
          <input name="address" defaultValue={facility?.address ?? ""} className="input" placeholder="Face à la pharmacie…, carrefour…" />
        </div>
        {!facility && (
          <div className="md:col-span-2">
            <label className={label}>Position (facultatif) : lien Google Maps ou « latitude, longitude »</label>
            <input name="position" className="input" placeholder="https://www.google.com/maps/…@5.3601,-3.9755… ou 5.3601, -3.9755" />
            <p className="mt-1 text-xs text-zinc-500">Sans position, l&apos;établissement est placé au centre de sa commune ; vous pourrez la préciser depuis la fiche.</p>
          </div>
        )}
        <div className="md:col-span-2">
          <label className={label}>Notes internes</label>
          <textarea name="notes" rows={2} defaultValue={facility?.notes ?? ""} className="input" />
        </div>
      </div>
      <Message state={state} />
      <SubmitButton>{facility ? "Enregistrer" : "Créer l'établissement"}</SubmitButton>
    </form>
  );
}

/** Préciser la position : clic sur la carte, lien Google Maps collé ou GPS du téléphone (« Je suis sur place »). */
export function PositionEditor({ facility, neighbours }: { facility: Facility; neighbours: MapPoint[] }) {
  const [state, action] = useActionState(setFacilityPosition, {});
  const [value, setValue] = useState("");
  const [picked, setPicked] = useState<{ lat: number; lng: number } | null>(null);
  const [gps, setGps] = useState<string | null>(null);
  const has = facility.latitude != null && facility.longitude != null;

  function useGps() {
    if (!navigator.geolocation) return setGps("Le GPS n'est pas disponible sur cet appareil.");
    setGps("Recherche de votre position…");
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setPicked({ lat: p.coords.latitude, lng: p.coords.longitude });
        setValue(`${p.coords.latitude.toFixed(6)}, ${p.coords.longitude.toFixed(6)}`);
        setGps(`Position trouvée (précision ±${Math.round(p.coords.accuracy)} m). Vérifiez puis enregistrez.`);
      },
      (e) => setGps(`Position indisponible : ${e.message}`),
      { enableHighAccuracy: true, timeout: 15000 },
    );
  }

  return (
    <div className="space-y-2">
      <NetworkMap
        points={neighbours}
        height={260}
        legend={false}
        cluster={false}
        focus={has ? { lat: facility.latitude!, lng: facility.longitude!, zoom: 16 } : null}
        picked={picked}
        onPick={(lat, lng) => {
          setPicked({ lat, lng });
          setValue(`${lat.toFixed(6)}, ${lng.toFixed(6)}`);
        }}
      />
      {!facility.position_precise && (
        <p className="rounded-md bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-800">Position approximative (centre de la commune) : à préciser.</p>
      )}
      <form action={action} className="space-y-2">
        <input type="hidden" name="id" value={facility.id} />
        <p className="text-xs text-zinc-500">Cliquez sur la carte à l&apos;endroit exact, collez un lien Google Maps, ou utilisez le GPS de votre téléphone sur place.</p>
        <div className="flex flex-wrap gap-2">
          <input name="position" value={value} onChange={(e) => setValue(e.target.value)} className="input flex-1" placeholder="Lien Google Maps ou 5.3601, -3.9755" />
          <button type="button" onClick={useGps} className="btn-secondary">
            📱 Je suis sur place
          </button>
        </div>
        {gps && <p className="text-xs text-zinc-600">{gps}</p>}
        <Message state={state} />
        <SubmitButton className="btn-secondary">Enregistrer la position</SubmitButton>
      </form>
    </div>
  );
}

function Chips({ name, options, defaultValue, colors }: { name: string; options: { value: string; label: string }[]; defaultValue?: string; colors?: Record<string, string> }) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((o) => (
        <label key={o.value} className="cursor-pointer">
          <input type="radio" name={name} value={o.value} defaultChecked={o.value === defaultValue} className="peer sr-only" required />
          <span
            className="inline-flex items-center gap-1.5 rounded-full border border-zinc-300 bg-white px-3 py-1.5 text-xs font-semibold peer-checked:border-brand-navy peer-checked:bg-brand-navy peer-checked:text-white peer-focus-visible:ring-2"
            style={colors?.[o.value] ? { borderColor: colors[o.value] } : undefined}
          >
            {colors?.[o.value] && <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: colors[o.value] }} />}
            {o.label}
          </span>
        </label>
      ))}
    </div>
  );
}

/** Signaler une anomalie : ouvert à tous les utilisateurs. */
export function ReportAlertForm({ facilityId }: { facilityId: number }) {
  const [state, action] = useActionState(reportAlert, {});
  const [key, setKey] = useState(0);
  return (
    <form
      key={key}
      action={action}
      className="space-y-3"
    >
      <input type="hidden" name="facility_id" value={facilityId} />
      <div>
        <span className={label}>Type d&apos;anomalie *</span>
        <Chips name="alert_type" options={ALERT_TYPES.map((t) => ({ value: t.value, label: t.label }))} />
      </div>
      <div>
        <span className={label}>Criticité *</span>
        <Chips name="severity" options={SEVERITIES.map((s) => ({ value: s.value, label: s.label }))} colors={STATE_COLOR} />
      </div>
      <div>
        <label className={label}>Description *</label>
        <textarea name="description" required rows={3} className="input" placeholder="Ce qui se passe, depuis quand, combien d'assurés concernés…" />
      </div>
      <div>
        <label className={label}>Source</label>
        <select name="source" className="input" defaultValue="">
          <option value="">—</option>
          {ALERT_SOURCES.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </div>
      <Message state={state} />
      <div className="flex gap-2">
        <SubmitButton className="btn-orange">Enregistrer l&apos;alerte</SubmitButton>
        {state.ok && (
          <button type="button" className="btn-secondary" onClick={() => setKey((k) => k + 1)}>
            Nouveau signalement
          </button>
        )}
      </div>
    </form>
  );
}

export function AlertUpdateForm({ alertId, facilityId }: { alertId: number; facilityId: number }) {
  const [state, action] = useActionState(addAlertUpdate, {});
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="alert_id" value={alertId} />
      <input type="hidden" name="facility_id" value={facilityId} />
      <div className="flex gap-2">
        <input name="comment" required className="input flex-1" placeholder="Ajouter un suivi (appel, visite, relance…)" />
        <SubmitButton className="btn-secondary" pendingLabel="…">
          Ajouter
        </SubmitButton>
      </div>
      <Message state={state} />
    </form>
  );
}

/** Résolution : commentaire obligatoire, date du retour à la normale, cause. Réservé Admin / Admin Réseau. */
export function ResolveAlertForm({ alertId, facilityId, lastOpen }: { alertId: number; facilityId: number; lastOpen: boolean }) {
  const [state, action] = useActionState(resolveAlert, {});
  const [open, setOpen] = useState(false);
  const now = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className="btn-green">
        ✓ Marquer comme résolu
      </button>
    );
  return (
    <form action={action} className="space-y-3 rounded-lg border border-emerald-200 bg-emerald-50/50 p-3">
      <input type="hidden" name="alert_id" value={alertId} />
      <input type="hidden" name="facility_id" value={facilityId} />
      <div>
        <label className={label}>Commentaire de résolution *</label>
        <textarea name="resolution_comment" required rows={3} className="input" placeholder="Ce qui a été fait et constaté pour le retour à la normale." />
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <div>
          <label className={label}>Retour à la normale le</label>
          <input type="datetime-local" name="back_to_normal_at" defaultValue={now} className="input" />
        </div>
        <div>
          <label className={label}>Cause</label>
          <select name="resolution_cause" className="input" defaultValue="">
            <option value="">—</option>
            {RESOLUTION_CAUSES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </div>
      </div>
      <p className="text-xs text-zinc-600">{lastOpen ? "C'est la dernière alerte ouverte : le point redeviendra vert sur la carte." : "D'autres alertes restent ouvertes : la couleur suivra la plus grave d'entre elles."}</p>
      <Message state={state} />
      <div className="flex gap-2">
        <SubmitButton className="btn-green">✓ Résoudre et revenir à la normale</SubmitButton>
        <button type="button" onClick={() => setOpen(false)} className="btn-secondary">
          Annuler
        </button>
      </div>
    </form>
  );
}
