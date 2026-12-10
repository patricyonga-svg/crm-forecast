import { canChangeStage, CARDS_STATUS, LOCKED_STAGES, SALE_CHANNELS, STAGES, type Deal } from "@/lib/domain";
import { LEAD_SOURCES } from "@/lib/leads";
import { QuoteUpload } from "./QuoteUpload";

type Refs = {
  lines: { id: number; name: string }[];
  reps: { id: number; display_name: string; country_code: string | null; is_sdr?: boolean; active?: boolean }[];
};

/** Champs communs à la création et à la modification d'une affaire. */
export function DealFields({
  refs,
  deal,
  country,
  showStage = true,
  commentRequired = false,
  role,
}: {
  refs: Refs;
  deal?: Partial<Deal>;
  country?: string;
  showStage?: boolean;
  commentRequired?: boolean;
  /** Rôle de l'utilisateur : hors administrateur, une affaire en Won Pending / Won ne revient pas en arrière. */
  role?: string | null;
}) {
  const locked = !!deal?.stage && LOCKED_STAGES.includes(deal.stage) && role !== "admin";
  const reps = country ? refs.reps.filter((r) => !r.country_code || r.country_code === country) : refs.reps;
  // SDR proposés : les commerciaux SDR du pays, plus le SDR actuel de l'affaire s'il ne l'est plus.
  const sdrs = refs.reps.filter((r) => (r.is_sdr && r.active !== false && reps.includes(r)) || r.id === deal?.sdr_id);
  return (
    <div className="grid gap-3 md:grid-cols-2">
      <label className="space-y-1 text-sm md:col-span-2">
        <span className="text-zinc-600">Nom de l&apos;affaire *</span>
        <input name="name" defaultValue={deal?.name ?? ""} required className="input" placeholder="Ex. Assurance santé du personnel 2027" />
      </label>
      {showStage && (
        <label className="space-y-1 text-sm">
          <span className="text-zinc-600">Étape</span>
          <select name="stage" defaultValue={deal?.stage ?? "opportunite"} className="input">
            {STAGES.map((s) => (
              <option key={s.value} value={s.value} title={s.help} disabled={!canChangeStage(role, deal?.stage, s.value)}>
                {s.label} : {s.help}
              </option>
            ))}
          </select>
          {locked && <span className="text-xs text-zinc-500">🔒 Affaire facturée : seul un administrateur peut la ramener à une étape antérieure.</span>}
        </label>
      )}
      <label className="space-y-1 text-sm">
        <span className="text-zinc-600">Montant potentiel (XOF) *</span>
        <input name="quote_amount" type="number" min={0} step={1} defaultValue={deal?.quote_amount ?? 0} className="input" required />
      </label>
      <label className="space-y-1 text-sm">
        <span className="text-zinc-600">Date de closing prévue</span>
        <input name="expected_close_date" type="date" defaultValue={deal?.expected_close_date ?? ""} className="input" />
        {deal?.closing_raw && <span className="text-xs text-amber-700">Dans l&apos;ancien fichier : « {deal.closing_raw} »</span>}
      </label>
      <label className="space-y-1 text-sm">
        <span className="text-zinc-600">Nombre de bénéficiaires</span>
        <input name="beneficiaries" type="number" min={0} defaultValue={deal?.beneficiaries ?? ""} className="input" />
      </label>
      <label className="space-y-1 text-sm">
        <span className="text-zinc-600">Ligne de business</span>
        <select name="business_line_id" defaultValue={deal?.business_line_id ?? ""} className="input">
          <option value="">—</option>
          {refs.lines.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
      </label>
      <label className="space-y-1 text-sm">
        <span className="text-zinc-600">Porteur</span>
        <select name="sales_rep_id" defaultValue={deal?.sales_rep_id ?? ""} className="input">
          <option value="">—</option>
          {reps.map((r) => (
            <option key={r.id} value={r.id}>
              {r.display_name}
            </option>
          ))}
        </select>
      </label>
      <label className="space-y-1 text-sm">
        <span className="text-zinc-600">Type de vente</span>
        <select name="sale_channel" defaultValue={deal?.sale_channel ?? ""} className="input">
          <option value="">—</option>
          {SALE_CHANNELS.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
      </label>
      <label className="space-y-1 text-sm">
        <span className="text-zinc-600">Source du lead</span>
        <input name="lead_source" list="lead-sources" defaultValue={deal?.lead_source ?? ""} placeholder="Ex. Simulateur, landing page…" className="input" />
        <datalist id="lead-sources">
          {LEAD_SOURCES.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
      </label>
      <label className="space-y-1 text-sm">
        <span className="text-zinc-600">SDR</span>
        <select name="sdr_id" defaultValue={deal?.sdr_id ?? ""} className="input">
          <option value="">— (aucun : affaire apportée par le porteur)</option>
          {sdrs.map((r) => (
            <option key={r.id} value={r.id}>
              {r.display_name}
            </option>
          ))}
        </select>
      </label>
      <label className="space-y-1 text-sm">
        <span className="text-zinc-600">Prochaine action</span>
        <input name="next_action" defaultValue={deal?.next_action ?? ""} placeholder="Ex. relancer pour validation du devis" className="input" />
      </label>
      <label className="space-y-1 text-sm">
        <span className="text-zinc-600">Date de la prochaine action</span>
        <input name="next_action_date" type="date" defaultValue={deal?.next_action_date ?? ""} className="input" />
      </label>
      <label className="space-y-1 text-sm">
        <span className="text-zinc-600">Cartes</span>
        <select name="cards_status" defaultValue={deal?.cards_status ?? ""} className="input">
          <option value="">— (obligatoire pour passer en Won Pending)</option>
          {CARDS_STATUS.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
      </label>
      <label className="space-y-1 text-sm">
        <span className="text-zinc-600">Date prévisionnelle d&apos;encaissement</span>
        <input name="expected_payment_date" type="date" defaultValue={deal?.expected_payment_date ?? ""} className="input" />
        <span className="block text-xs text-zinc-500">Obligatoire pour passer en Won Pending.</span>
      </label>
      <div>
        <QuoteUpload dealId={deal?.id} current={{ path: deal?.quote_file_path ?? null, name: deal?.quote_file_name ?? null }} />
      </div>
      <div>
        <QuoteUpload
          field="invoice"
          dealId={deal?.id}
          current={{ path: deal?.invoice_file_path ?? null, name: deal?.invoice_file_name ?? null }}
          help="Facultative, mais requise pour une affaire en Won Pending (PDF, Word, Excel ou image, 20 Mo maximum)."
        />
      </div>
      <label className="space-y-1 text-sm md:col-span-2">
        <span className="text-zinc-600">Commentaire{commentRequired && " *"}</span>
        <textarea name="comment" defaultValue={deal?.comment ?? ""} required={commentRequired} rows={2} className="input" />
      </label>
    </div>
  );
}
