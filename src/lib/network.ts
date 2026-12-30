// Module « Réseau médical » : établissements de santé partenaires et alertes (migration 0015).

export const FACILITY_TYPES = [
  { value: "hopital", label: "Hôpital public" },
  { value: "centre_sante", label: "Centre de santé / clinique" },
  { value: "pharmacie", label: "Pharmacie" },
  { value: "optique", label: "Optique" },
  { value: "dentiste", label: "Dentisterie" },
  { value: "laboratoire", label: "Laboratoire / radiologie" },
  { value: "cabinet", label: "Cabinet spécialisé" },
] as const;
export type FacilityType = (typeof FACILITY_TYPES)[number]["value"];

export const ALERT_TYPES = [
  { value: "non_fonctionnel", label: "Non fonctionnel" },
  { value: "incident", label: "Incident" },
  { value: "carte_refusee", label: "Carte refusée" },
  { value: "surfacturation", label: "Surfacturation" },
  { value: "rupture", label: "Rupture de médicaments" },
  { value: "fermeture", label: "Fermeture" },
  { value: "autre", label: "Autre" },
] as const;
export type AlertType = (typeof ALERT_TYPES)[number]["value"];

export const SEVERITIES = [
  { value: "grande", label: "Grande" },
  { value: "moyenne", label: "Moyenne" },
  { value: "basse", label: "Basse" },
] as const;
export type Severity = (typeof SEVERITIES)[number]["value"];

export const ALERT_SOURCES = ["Assuré (appel)", "Visite terrain", "Établissement", "Commercial", "Service client", "Autre"] as const;
export const RESOLUTION_CAUSES = ["Erreur de l'accueil", "Malentendu sur la convention", "Panne technique", "Problème de stock", "Problème de facturation", "Autre"] as const;

/** État affiché sur la carte : la plus grave des alertes ouvertes, « normal » sans alerte, « retiré » hors réseau. */
export type FacilityState = "normal" | Severity | "retire";

export const STATE_COLOR: Record<FacilityState, string> = {
  normal: "#1baf7a",
  basse: "#f0b429",
  moyenne: "#eb6834",
  grande: "#d93b3b",
  retire: "#9aa1ad",
};

export const STATE_LABEL: Record<FacilityState, string> = {
  normal: "Normal",
  basse: "Alerte basse",
  moyenne: "Alerte moyenne",
  grande: "Alerte grande",
  retire: "Retiré du réseau",
};

/** Classes Tailwind des pastilles de criticité. */
export const SEVERITY_BADGE: Record<Severity, string> = {
  grande: "bg-red-100 text-red-800",
  moyenne: "bg-orange-100 text-orange-800",
  basse: "bg-amber-100 text-amber-800",
};

const RANK: Record<Severity, number> = { basse: 1, moyenne: 2, grande: 3 };

export const typeLabel = (v: string | null | undefined) => FACILITY_TYPES.find((t) => t.value === v)?.label ?? v ?? "—";
export const alertTypeLabel = (v: string | null | undefined) => ALERT_TYPES.find((t) => t.value === v)?.label ?? v ?? "—";
export const severityLabel = (v: string | null | undefined) => SEVERITIES.find((t) => t.value === v)?.label ?? v ?? "—";

export const isFacilityType = (v: unknown): v is FacilityType => FACILITY_TYPES.some((t) => t.value === v);
export const isAlertType = (v: unknown): v is AlertType => ALERT_TYPES.some((t) => t.value === v);
export const isSeverity = (v: unknown): v is Severity => SEVERITIES.some((t) => t.value === v);

/** La plus grave des criticités (null si aucune). */
export function worstSeverity(list: (string | null | undefined)[]): Severity | null {
  let worst: Severity | null = null;
  for (const s of list) if (isSeverity(s) && (!worst || RANK[s] > RANK[worst])) worst = s;
  return worst;
}

export function facilityState(status: string, openSeverities: (string | null | undefined)[]): FacilityState {
  if (status === "retire") return "retire";
  return worstSeverity(openSeverities) ?? "normal";
}

/** Rôles qui gèrent le réseau : ajout, modification, suppression d'établissements et résolution des alertes. */
export const canManageNetwork = (role: string | null | undefined) => role === "admin" || role === "network_admin";

/** Lieu affiché : « Abidjan · Cocody » ou « Bouaké ». */
export const placeLabel = (f: { city: string; commune?: string | null }) => (f.commune ? `${f.city} · ${f.commune}` : f.city);

/**
 * Coordonnées tirées d'un lien Google Maps ou d'un texte « 5.3601, -3.9755 ».
 * Reconnaît « @lat,lng », « ?q=lat,lng », « ll=lat,lng », « !3dlat!4dlng » et les coordonnées seules.
 */
export function parseCoordinates(input: string | null | undefined): { lat: number; lng: number } | null {
  if (!input) return null;
  const s = decodeURIComponent(input.trim());
  const patterns = [/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/, /@(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/, /[?&](?:q|ll|query|destination)=(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/, /^(-?\d+(?:\.\d+)?)\s*[,; ]\s*(-?\d+(?:\.\d+)?)$/];
  for (const p of patterns) {
    const m = s.match(p);
    if (!m) continue;
    const lat = Number(m[1]);
    const lng = Number(m[2]);
    if (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return { lat, lng };
  }
  return null;
}

/** Durée lisible entre deux dates : « 3 h », « 2 j 5 h ». */
export function durationLabel(fromIso: string, toIso: string | Date = new Date()): string {
  const ms = new Date(toIso).getTime() - new Date(fromIso).getTime();
  const h = Math.max(0, Math.floor(ms / 3_600_000));
  if (h < 1) return "moins d'1 h";
  if (h < 24) return `${h} h`;
  const d = Math.floor(h / 24);
  return h % 24 ? `${d} j ${h % 24} h` : `${d} j`;
}

/** Délai moyen de résolution, en jours (une décimale), ou null. */
export function averageResolutionDays(alerts: { reported_at: string; resolved_at: string | null }[]): number | null {
  const done = alerts.filter((a) => a.resolved_at);
  if (!done.length) return null;
  const total = done.reduce((s, a) => s + (new Date(a.resolved_at!).getTime() - new Date(a.reported_at).getTime()), 0);
  return Math.round((total / done.length / 86_400_000) * 10) / 10;
}

export type Facility = {
  id: number;
  country_code: string;
  city: string;
  commune: string | null;
  name: string;
  facility_type: FacilityType;
  phone: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  position_precise: boolean;
  status: "actif" | "retire";
  notes: string | null;
  created_at: string;
  updated_at: string;
};

export type FacilityAlert = {
  id: number;
  facility_id: number;
  alert_type: AlertType;
  severity: Severity;
  description: string;
  source: string | null;
  status: "ouverte" | "resolue";
  reported_by: string | null;
  reported_at: string;
  resolved_by: string | null;
  resolved_at: string | null;
  back_to_normal_at: string | null;
  resolution_comment: string | null;
  resolution_cause: string | null;
};
