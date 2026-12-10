// Import des leads ProCare : lit la boîte Gmail de Cerise (IMAP, mot de passe d'application déjà utilisé pour
// l'envoi : SMTP_USER / SMTP_PASSWORD, ou IMAP_USER / IMAP_PASSWORD si renseignés) et crée une affaire
// « À contacter » par email. Chaque email n'est importé qu'une fois (table lead_imports, clé = Message-ID).
import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { dayStart, htmlToText, isLeadSender, isPlaceholderCompany, leadDealName, LEAD_SENDER, localDay, LEADS_TZ, nextDay, parseLeadBody, parseLeadSubject } from "./leads";

export type ImportResult = {
  lus: number;
  crees: number;
  dejaImportes: number;
  ignores: number;
  /** Emails pas encore traités faute de temps (relancer l'import pour les reprendre). */
  restants: number;
  erreurs: string[];
  details: string[];
};

/** Temps de travail maximal d'un import : Vercel coupe la fonction au-delà de 60 s. */
const TIME_BUDGET_MS = 45_000;

const DEFAULT_COUNTRY = process.env.LEADS_DEFAULT_COUNTRY || "SN";

export function imapConfigured(): boolean {
  return Boolean((process.env.IMAP_USER || process.env.SMTP_USER) && (process.env.IMAP_PASSWORD || process.env.SMTP_PASSWORD));
}

export function adminClient(): SupabaseClient {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
}

/** Importe les leads reçus entre le début du jour `from` et la fin du jour `to` (AAAA-MM-JJ, inclus). */
export async function importLeads(from: string, to: string, supabase = adminClient()): Promise<ImportResult> {
  const startedAt = Date.now();
  const result: ImportResult = { lus: 0, crees: 0, dejaImportes: 0, ignores: 0, restants: 0, erreurs: [], details: [] };
  if (!imapConfigured()) {
    result.erreurs.push("Boîte Gmail non configurée (SMTP_USER / SMTP_PASSWORD manquants dans Vercel).");
    return result;
  }
  const start = dayStart(from);
  const end = dayStart(nextDay(to));
  const client = new ImapFlow({
    host: process.env.IMAP_HOST || "imap.gmail.com",
    port: Number(process.env.IMAP_PORT || 993),
    secure: true,
    auth: { user: (process.env.IMAP_USER || process.env.SMTP_USER)!, pass: (process.env.IMAP_PASSWORD || process.env.SMTP_PASSWORD)!.replace(/\s/g, "") },
    logger: false,
  });
  const pending: (Omit<Lead, "body"> & { raw: Buffer })[] = [];
  await client.connect();
  try {
    // Tous les messages de Gmail (y compris archivés), en lecture seule : rien n'est marqué comme lu ni déplacé.
    const boxes = await client.list();
    const all = boxes.find((b) => b.specialUse === "\\All")?.path ?? "INBOX";
    const lock = await client.getMailboxLock(all, { readOnly: true });
    try {
      const isGmail = (client.capabilities.get("X-GM-EXT-1") ?? false) !== false;
      const uids = (await client.search(
        isGmail
          ? { gmraw: `from:"${LEAD_SENDER}" subject:"Nouveau lead" after:${Math.floor(start.getTime() / 1000)} before:${Math.floor(end.getTime() / 1000)}` }
          : { since: start, before: end, subject: "Nouveau lead" },
        { uid: true },
      )) || [];
      // On télécharge d'abord les emails (rapide), puis on crée les affaires une fois la boîte refermée.
      for await (const msg of client.fetch(uids, { uid: true, envelope: true, internalDate: true, source: true }, { uid: true })) {
        result.lus++;
        const received = msg.internalDate ? new Date(msg.internalDate) : null;
        const subject = msg.envelope?.subject ?? "";
        const lead = parseLeadSubject(subject);
        if ((received && (received < start || received >= end)) || !lead || !isLeadSender(msg.envelope?.from?.[0]) || !msg.source) {
          result.ignores++;
          continue;
        }
        pending.push({ messageId: msg.envelope?.messageId || `uid-${msg.uid}-${received?.toISOString()}`, subject, receivedAt: received ?? new Date(), source: lead.source, company: lead.company, country_code: lead.country_code, raw: msg.source });
      }
    } finally {
      lock.release();
    }
  } finally {
    await client.logout().catch(() => {});
  }

  pending.sort((x, y) => x.receivedAt.getTime() - y.receivedAt.getTime());
  for (const [i, p] of pending.entries()) {
    if (Date.now() - startedAt > TIME_BUDGET_MS) {
      result.restants = pending.length - i;
      break;
    }
    try {
      const parsed = await simpleParser(p.raw);
      // Le HTML est découpé par nous (une ligne par champ) ; le texte brut sert de repli.
      const body = (parsed.html ? htmlToText(parsed.html) : parsed.text || "").trim();
      const status = await createLead(supabase, { ...p, body });
      if (status === "deja") result.dejaImportes++;
      else {
        result.crees++;
        result.details.push(status.name);
      }
    } catch (e) {
      result.erreurs.push(`${p.subject} : ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return result;
}

type Lead = { messageId: string; subject: string; receivedAt: Date; source: string; company: string; country_code: string | null; body: string };

async function createLead(supabase: SupabaseClient, lead: Lead): Promise<{ name: string } | "deja"> {
  // On réserve d'abord l'email dans le journal : un 2e import du même email (relance, double clic) s'arrête là.
  const { data: claim, error: claimError } = await supabase
    .from("lead_imports")
    .insert({ message_id: lead.messageId, received_at: lead.receivedAt.toISOString(), subject: lead.subject.slice(0, 300), lead_source: lead.source })
    .select("id")
    .single();
  if (claimError?.code === "23505") {
    // Réservation restée sans affaire (import coupé en cours de route) depuis plus de 5 minutes : on la reprend.
    const { data: stale } = await supabase
      .from("lead_imports")
      .delete()
      .eq("message_id", lead.messageId)
      .is("deal_id", null)
      .lt("imported_at", new Date(Date.now() - 5 * 60_000).toISOString())
      .select("id");
    return stale?.length ? createLead(supabase, lead) : "deja";
  }
  if (claimError) throw new Error(`journal : ${claimError.message}`);
  try {
    const deal = await insertLead(supabase, lead);
    await supabase.from("lead_imports").update({ deal_id: deal.id }).eq("id", claim.id);
    return { name: deal.name };
  } catch (e) {
    // Échec : l'email sera retenté au prochain import.
    await supabase.from("lead_imports").delete().eq("id", claim.id);
    throw e;
  }
}

async function insertLead(supabase: SupabaseClient, lead: Lead): Promise<{ id: string; name: string }> {
  const info = parseLeadBody(lead.body);
  const country = info.country_code ?? lead.country_code ?? DEFAULT_COUNTRY;
  // Nom de l'entreprise : champ « Entreprise » de l'email, sinon celui de l'objet. Sans nom (« — »), l'entreprise
  // prend le nom du contact et n'est jamais rapprochée d'une autre : deux prospects différents ne sont pas mélangés.
  const named = [info.company, lead.company].find((n) => !isPlaceholderCompany(n));
  const contactLabel = [info.first_name, info.last_name].filter(Boolean).join(" ") || info.email;
  const companyName = named ?? contactLabel ?? "Entreprise à compléter";

  // Entreprise : reprise si elle existe déjà dans le pays (même nom, sans tenir compte des majuscules), sinon créée.
  const { data: existing } = !named ? { data: null } : await supabase.from("clients").select("id, sector, headcount, primary_contact_id").eq("country_code", country).ilike("name", companyName.replace(/[%_\\]/g, "\\$&")).limit(1);
  let client = existing?.[0] as { id: string; sector: string | null; headcount: number | null; primary_contact_id: string | null } | undefined;
  if (!client) {
    const { data, error } = await supabase
      .from("clients")
      .insert({ name: companyName, country_code: country, sector: info.sector, headcount: info.headcount })
      .select("id, sector, headcount, primary_contact_id")
      .single();
    if (error) throw new Error(`entreprise : ${error.message}`);
    client = data;
  } else if ((!client.sector && info.sector) || (client.headcount == null && info.headcount != null)) {
    await supabase
      .from("clients")
      .update({ sector: client.sector ?? info.sector, headcount: client.headcount ?? info.headcount })
      .eq("id", client.id);
  }

  const today = localDay(lead.receivedAt);
  const { data: deal, error: dealError } = await supabase
    .from("deals")
    .insert({
      client_id: client!.id,
      country_code: country,
      stage: "a_contacter",
      name: leadDealName(companyName),
      lead_source: lead.source,
      quote_amount: info.annual_budget ?? 0,
      beneficiaries: info.beneficiaries,
      next_action: "Contacter le lead",
      next_action_date: today,
      comment: `Lead ProCare reçu le ${lead.receivedAt.toLocaleString("fr-FR", { timeZone: LEADS_TZ, dateStyle: "short", timeStyle: "short" })} (${lead.subject}).\n\n${lead.body}`.slice(0, 4000),
    })
    .select("id")
    .single();
  if (dealError) throw new Error(`affaire : ${dealError.message}`);

  // Contact : repris s'il existe déjà dans l'entreprise avec le même email, sinon créé.
  if (info.last_name || info.email || info.phone) {
    let contactId: string | null = null;
    if (info.email) {
      const { data } = await supabase.from("contacts").select("id").eq("client_id", client!.id).ilike("email", info.email).limit(1);
      contactId = data?.[0]?.id ?? null;
    }
    if (!contactId) {
      const { data, error } = await supabase
        .from("contacts")
        .insert({
          client_id: client!.id,
          last_name: info.last_name ?? info.email ?? "À compléter",
          first_name: info.first_name,
          email: info.email,
          phone: info.phone,
          job_title: info.job_title,
          comment: "Contact reçu par ProCare",
        })
        .select("id")
        .single();
      if (error) throw new Error(`contact : ${error.message}`);
      contactId = data.id;
    }
    await supabase.from("deal_contacts").upsert({ deal_id: deal.id, contact_id: contactId });
    if (!client!.primary_contact_id) await supabase.from("clients").update({ primary_contact_id: contactId }).eq("id", client!.id);
  }

  return { id: deal.id as string, name: leadDealName(companyName) };
}
