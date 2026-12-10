import Link from "next/link";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { ActionForm } from "@/components/ActionForm";
import { LEAD_SENDER, LEAD_SOURCES, LEADS_TZ, yesterday } from "@/lib/leads";
import { imapConfigured } from "@/lib/lead-import";
import { importLeadsNow } from "../actions";

type Row = { id: number; received_at: string; subject: string | null; lead_source: string | null; deal_id: string | null };

export const maxDuration = 60;

export default async function LeadsSettingsPage() {
  const { supabase, profile } = await getSession();
  if (profile?.role !== "admin") redirect("/affaires");
  const { data } = await supabase.from("lead_imports").select("id, received_at, subject, lead_source, deal_id").order("received_at", { ascending: false }).limit(30).returns<Row[]>();
  const day = yesterday();

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <p className="eyebrow">Paramétrage</p>
        <h1 className="text-2xl font-extrabold">Leads ProCare</h1>
        <p className="text-sm text-zinc-600">
          Chaque nuit vers 0 h 30 (heure de Paris), Cerise lit les emails « Nouveau lead — … » envoyés par « {LEAD_SENDER} » la veille sur sa boîte Gmail et crée
          une affaire « À contacter » par email, avec l&apos;entreprise, le contact, le budget annuel en montant potentiel et le texte de l&apos;email en commentaire. Un
          même email n&apos;est jamais importé deux fois.
        </p>
        <p className="mt-2 text-sm text-zinc-600">Sources reconnues : {LEAD_SOURCES.join(", ")}. Une source inconnue est reprise telle qu&apos;écrite dans l&apos;objet.</p>
      </div>

      {!imapConfigured() && (
        <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">La boîte Gmail n&apos;est pas configurée (SMTP_USER et SMTP_PASSWORD dans Vercel).</p>
      )}

      <ActionForm action={importLeadsNow} submitLabel="Importer maintenant" pendingLabel="Lecture de la boîte Gmail…" className="card space-y-3">
        <p className="font-semibold">Importer une période à la main</p>
        <p className="text-sm text-zinc-600">Utile pour rattraper des jours passés. Les emails déjà importés sont ignorés.</p>
        <div className="flex flex-wrap gap-3">
          <label className="space-y-1 text-sm">
            <span className="text-zinc-600">Du</span>
            <input type="date" name="du" defaultValue={day} className="input" required />
          </label>
          <label className="space-y-1 text-sm">
            <span className="text-zinc-600">Au</span>
            <input type="date" name="au" defaultValue={day} className="input" required />
          </label>
        </div>
      </ActionForm>

      <div className="card space-y-2">
        <h2 className="font-semibold">Derniers emails importés</h2>
        {data?.length ? (
          <ul className="divide-y text-sm">
            {data.map((r) => (
              <li key={r.id} className="flex flex-wrap items-baseline justify-between gap-2 py-2">
                <span>
                  {r.deal_id ? (
                    <Link href={`/affaires/${r.deal_id}`} className="font-medium underline">
                      {r.subject}
                    </Link>
                  ) : (
                    r.subject
                  )}
                </span>
                <span className="text-zinc-500">
                  {new Date(r.received_at).toLocaleString("fr-FR", { timeZone: LEADS_TZ, dateStyle: "short", timeStyle: "short" })}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-zinc-500">Aucun email importé pour l&apos;instant.</p>
        )}
      </div>
    </div>
  );
}
