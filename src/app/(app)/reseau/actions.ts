"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { alertTypeLabel, canManageNetwork, isAlertType, isFacilityType, isSeverity, parseCoordinates, placeLabel, severityLabel } from "@/lib/network";
import { postSlack, slackEscape } from "@/lib/slack";

export type NetworkFormState = { error?: string; ok?: string };

function text(form: FormData, name: string): string | null {
  const v = String(form.get(name) ?? "").trim();
  return v === "" ? null : v;
}

async function session() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: profile } = await supabase.from("profiles").select("role, full_name").eq("id", user.id).single();
  return { supabase, user, role: profile?.role as string | undefined, name: (profile?.full_name as string | undefined) ?? user.email ?? "?" };
}

const MANAGE_ONLY = "Seuls les administrateurs et les Admin Réseau peuvent faire cette action.";

function refresh(id?: number | string) {
  revalidatePath("/reseau");
  if (id) revalidatePath(`/reseau/${id}`);
}

/** Champs de la fiche établissement communs à la création et à la modification. */
function facilityFields(form: FormData) {
  const type = text(form, "facility_type");
  if (!isFacilityType(type)) throw new Error("Choisissez le type d'établissement.");
  const name = text(form, "name");
  const city = text(form, "city");
  if (!name) throw new Error("Le nom est obligatoire.");
  if (!city) throw new Error("La ville est obligatoire.");
  return {
    country_code: text(form, "country_code") ?? "CI",
    city,
    commune: text(form, "commune"),
    name,
    facility_type: type,
    phone: text(form, "phone"),
    address: text(form, "address"),
    notes: text(form, "notes"),
  };
}

/** Position approximative d'une nouvelle fiche : centre des établissements de la même commune (ou ville). */
async function guessPosition(supabase: Awaited<ReturnType<typeof createClient>>, f: { country_code: string; city: string; commune: string | null }) {
  let q = supabase.from("medical_facilities").select("latitude, longitude").eq("country_code", f.country_code).ilike("city", f.city).not("latitude", "is", null).limit(500);
  if (f.commune) q = q.ilike("commune", f.commune);
  const { data } = await q;
  if (!data?.length) return { latitude: null, longitude: null };
  const avg = (k: "latitude" | "longitude") => data.reduce((s, r) => s + Number(r[k]), 0) / data.length;
  return { latitude: avg("latitude"), longitude: avg("longitude") };
}

export async function createFacility(_: NetworkFormState, form: FormData): Promise<NetworkFormState> {
  const { supabase, role } = await session();
  if (!canManageNetwork(role)) return { error: MANAGE_ONLY };
  let id: number;
  try {
    const fields = facilityFields(form);
    const coords = parseCoordinates(text(form, "position"));
    const position = coords ? { latitude: coords.lat, longitude: coords.lng, position_precise: true } : { ...(await guessPosition(supabase, fields)), position_precise: false };
    const { data, error } = await supabase.from("medical_facilities").insert({ ...fields, ...position }).select("id").single();
    if (error) return { error: error.message };
    id = data.id;
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  refresh();
  redirect(`/reseau/${id}`);
}

export async function updateFacility(_: NetworkFormState, form: FormData): Promise<NetworkFormState> {
  const { supabase, role } = await session();
  if (!canManageNetwork(role)) return { error: MANAGE_ONLY };
  const id = Number(form.get("id"));
  try {
    const { error } = await supabase.from("medical_facilities").update(facilityFields(form)).eq("id", id);
    if (error) return { error: error.message };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  refresh(id);
  return { ok: "Fiche enregistrée." };
}

/** Nouvelle position : clic sur la carte, lien Google Maps collé ou GPS du téléphone. */
export async function setFacilityPosition(_: NetworkFormState, form: FormData): Promise<NetworkFormState> {
  const { supabase, role } = await session();
  if (!canManageNetwork(role)) return { error: MANAGE_ONLY };
  const id = Number(form.get("id"));
  const coords = parseCoordinates(text(form, "position"));
  if (!coords) return { error: "Position non reconnue. Collez un lien Google Maps qui contient « @latitude,longitude », ou des coordonnées comme « 5.3601, -3.9755 »." };
  const { error } = await supabase.from("medical_facilities").update({ latitude: coords.lat, longitude: coords.lng, position_precise: true }).eq("id", id);
  if (error) return { error: error.message };
  refresh(id);
  return { ok: "Position enregistrée." };
}

export async function setFacilityStatus(form: FormData) {
  const { supabase, role } = await session();
  if (!canManageNetwork(role)) throw new Error(MANAGE_ONLY);
  const id = Number(form.get("id"));
  const status = form.get("status") === "retire" ? "retire" : "actif";
  const { error } = await supabase.from("medical_facilities").update({ status }).eq("id", id);
  if (error) throw new Error(error.message);
  refresh(id);
}

export async function deleteFacility(form: FormData) {
  const { supabase, role } = await session();
  if (!canManageNetwork(role)) throw new Error(MANAGE_ONLY);
  const id = Number(form.get("id"));
  if (form.get("confirm") !== "SUPPRIMER") throw new Error("Tapez SUPPRIMER pour confirmer.");
  const { error } = await supabase.from("medical_facilities").delete().eq("id", id);
  if (error) throw new Error(error.message);
  refresh();
  redirect("/reseau?vue=liste");
}

// Alertes ----------------------------------------------------------------------------------

/** Lien absolu vers une fiche, pour les messages Slack. */
async function facilityLink(id: number) {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto") ?? "https";
  return host ? `${proto}://${host}/reseau/${id}` : `/reseau/${id}`;
}

/** Tout utilisateur connecté peut signaler une anomalie. Une alerte « grande » est annoncée sur Slack si un canal est réglé. */
export async function reportAlert(_: NetworkFormState, form: FormData): Promise<NetworkFormState> {
  const { supabase, user, name } = await session();
  const facilityId = Number(form.get("facility_id"));
  const alertType = text(form, "alert_type");
  const severity = text(form, "severity");
  const description = text(form, "description");
  if (!isAlertType(alertType)) return { error: "Choisissez le type d'anomalie." };
  if (!isSeverity(severity)) return { error: "Choisissez la criticité." };
  if (!description) return { error: "Décrivez l'anomalie." };
  const { error } = await supabase
    .from("facility_alerts")
    .insert({ facility_id: facilityId, alert_type: alertType, severity, description, source: text(form, "source"), reported_by: user.id });
  if (error) return { error: error.message };

  let slackNote = "";
  const channel = process.env.SLACK_NETWORK_CHANNEL?.trim();
  if (severity === "grande" && channel) {
    const { data: f } = await supabase.from("medical_facilities").select("name, city, commune, phone").eq("id", facilityId).single();
    if (f) {
      const r = await postSlack(
        channel.startsWith("#") || /^[CG][A-Z0-9]{6,}$/.test(channel) ? channel : `#${channel}`,
        [
          `:rotating_light: *Alerte grande sur le réseau médical* : *${slackEscape(f.name)}* (${slackEscape(placeLabel(f))})`,
          `• ${alertTypeLabel(alertType)} : ${slackEscape(description)}`,
          f.phone && `• Téléphone : ${slackEscape(f.phone)}`,
          `• Signalé par ${slackEscape(name)}`,
          `<${await facilityLink(facilityId)}|Ouvrir la fiche dans Cerise>`,
        ]
          .filter(Boolean)
          .join("\n"),
      );
      slackNote = r.status === "envoye" ? " Message Slack envoyé." : r.status === "erreur" ? ` (Slack : ${r.detail})` : "";
    }
  }
  refresh(facilityId);
  return { ok: `Alerte « ${severityLabel(severity)} » enregistrée.${slackNote}` };
}

export async function addAlertUpdate(_: NetworkFormState, form: FormData): Promise<NetworkFormState> {
  const { supabase, user } = await session();
  const alertId = Number(form.get("alert_id"));
  const comment = text(form, "comment");
  if (!comment) return { error: "Écrivez un commentaire." };
  const { error } = await supabase.from("facility_alert_updates").insert({ alert_id: alertId, comment, author: user.id });
  if (error) return { error: error.message };
  refresh(Number(form.get("facility_id")));
  return { ok: "Suivi ajouté." };
}

/** Résolution : commentaire obligatoire ; le point redevient vert s'il n'y a plus d'alerte ouverte. */
export async function resolveAlert(_: NetworkFormState, form: FormData): Promise<NetworkFormState> {
  const { supabase, role } = await session();
  if (!canManageNetwork(role)) return { error: MANAGE_ONLY };
  const alertId = Number(form.get("alert_id"));
  const comment = text(form, "resolution_comment");
  if (!comment) return { error: "Le commentaire de résolution est obligatoire." };
  const back = text(form, "back_to_normal_at");
  const { data, error } = await supabase
    .from("facility_alerts")
    .update({ status: "resolue", resolution_comment: comment, resolution_cause: text(form, "resolution_cause"), back_to_normal_at: back ? new Date(back).toISOString() : null })
    .eq("id", alertId)
    .eq("status", "ouverte")
    .select("id");
  if (error) return { error: error.message };
  if (!data?.length) return { error: "Cette alerte est déjà résolue ou vous n'avez pas les droits." };
  refresh(Number(form.get("facility_id")));
  return { ok: "Alerte résolue : retour à la normale." };
}

export async function reopenAlert(form: FormData) {
  const { supabase, role } = await session();
  if (!canManageNetwork(role)) throw new Error(MANAGE_ONLY);
  const { error } = await supabase.from("facility_alerts").update({ status: "ouverte" }).eq("id", Number(form.get("alert_id")));
  if (error) throw new Error(error.message);
  refresh(Number(form.get("facility_id")));
}
