// Lecture des emails de leads envoyés par le fournisseur ProCare (boîte Gmail de Cerise).
// Objet attendu : « Nouveau lead — <Source du lead> — <Nom de l'entreprise> ».
// Ce fichier ne contient que l'analyse du texte (testée dans leads.test.ts) ; la lecture de la boîte est dans lead-import.ts.

/** Nom affiché de l'expéditeur des leads. */
export const LEAD_SENDER = "ProCare Votre Atout Talents";

/** Sources connues, telles qu'affichées dans Cerise (proposées dans la fiche, modifiables). */
export const LEAD_SOURCES = ["Simulateur", "checklist RH", "dossier santé direction", "landing page"] as const;

const plain = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

/** Source lue dans l'objet → source affichée dans Cerise. Une source inconnue est gardée telle quelle. */
export function leadSourceLabel(raw: string): string {
  const s = plain(raw);
  if (s.includes("simulateur")) return "Simulateur";
  if (s.includes("checklist")) return "checklist RH";
  if (s.includes("dossier sante")) return "dossier santé direction";
  if (s.includes("devis")) return "landing page";
  return raw.trim();
}

/** Nom de l'affaire créée pour un lead : « <Entreprise>_TRX ». */
export const leadDealName = (company: string) => `${company.trim()}_TRX`;

export function isLeadSender(from: { name?: string; address?: string } | undefined): boolean {
  return !!from?.name && plain(from.name).includes(plain(LEAD_SENDER));
}

/** Découpe l'objet ; null si ce n'est pas un email de lead. */
export function parseLeadSubject(subject: string): { source: string; sourceRaw: string; company: string; country_code: string | null } | null {
  const s = subject.replace(/^\s*((re|tr|fwd?)\s*:\s*)+/i, "").replace(/["«»“”]/g, "").trim();
  if (!/^nouveau lead\b/i.test(s)) return null;
  // Séparateurs : tiret cadratin ou demi-cadratin, ou trait d'union entouré d'espaces. Le nom de l'entreprise
  // peut lui-même contenir un tiret : tout ce qui suit le 2e séparateur est le nom.
  const parts = s.split(/\s*[—–]\s*|\s+-\s+/);
  if (parts.length < 3) return null;
  const sourceRaw = parts[1].trim();
  const company = parts.slice(2).join(" - ").trim();
  if (!sourceRaw || !company) return null;
  // ProCare ajoute le pays après le nom : « Groupe Totiax (Côte d'Ivoire) ».
  const m = company.match(/^(.*?)\s*\(([^()]+)\)$/);
  const country = m ? countryCode(m[2]) : null;
  return { source: leadSourceLabel(sourceRaw), sourceRaw, company: country ? m![1].trim() : company, country_code: country };
}

/** Nom d'entreprise vide ou générique (« — », « Entreprise ») : le prospect n'a pas donné de nom. */
export const isPlaceholderCompany = (name: string | null | undefined) => !name || /^[-—–.\s]*$/.test(name) || /^(entreprise|societe|n\/?a|aucune?)$/.test(plain(name));

export type LeadDetails = {
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  phone: string | null;
  job_title: string | null;
  sector: string | null;
  headcount: number | null;
  country_code: string | null;
  company: string | null;
  /** Budget annuel indiqué par le simulateur (XOF), repris comme montant potentiel. */
  annual_budget: number | null;
  beneficiaries: number | null;
};

// Libellés reconnus dans le corps de l'email (« Libellé : valeur » ou « Libellé <tab> valeur »).
const LABELS: [keyof LeadDetails | "full_name", RegExp][] = [
  ["first_name", /^pr[eé]nom$/],
  ["last_name", /^(nom de famille)$/],
  ["full_name", /^(nom|nom complet|nom et prenom|prenom et nom|nom prenom|contact|nom du contact|name|full name|interlocuteur)$/],
  ["email", /^(e-?mail|adresse e-?mail|mail|courriel|email professionnel)$/],
  ["phone", /^(telephone|tel|tél|mobile|portable|whatsapp|numero|numero de telephone|phone)$/],
  ["job_title", /^(fonction|poste|titre|role)$/],
  ["company", /^(entreprise|societe|organisation|structure|raison sociale|nom de l'entreprise|company)$/],
  ["sector", /^(secteur|secteur d'activite|activite|domaine)$/],
  ["headcount", /^(effectif|effectifs|nombre de salaries|nombre d'employes|taille|taille de l'entreprise|collaborateurs)$/],
  ["country_code", /^(pays|country)$/],
  ["annual_budget", /^(budget annuel|budget)$/],
  ["beneficiaries", /^(beneficiaires|nombre de beneficiaires)$/],
];

const COUNTRIES: [string, RegExp][] = [
  ["SN", /senegal|dakar/],
  ["CI", /cote d.?ivoire|ivoir|abidjan/],
  ["CM", /cameroun|douala|yaounde/],
];

export function countryCode(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const s = plain(raw);
  return COUNTRIES.find(([, re]) => re.test(s))?.[0] ?? null;
}

/** Lit les champs « Libellé : valeur » du corps de l'email. Les champs absents restent vides. */
export function parseLeadBody(text: string): LeadDetails {
  const out: LeadDetails = { first_name: null, last_name: null, email: null, phone: null, job_title: null, sector: null, headcount: null, country_code: null, company: null, annual_budget: null, beneficiaries: null };
  let fullName: string | null = null;
  // « Détail : VIP : 20 salarié(s) | Pays : Sénégal » : chaque morceau séparé par « | » est lu à part.
  const lines = text.replace(/\r/g, "").split(/\n|\s\|\s/).map((l) => l.replace(/^[\s*•\-–>]+/, "").replace(/\*\*/g, "").trim());
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^([^:\t]{2,40}?)\s*(?::|\t+)\s*(.*)$/);
    if (!m) continue;
    const label = plain(m[1]).replace(/\s*\*$/, "");
    // Valeur sur la ligne suivante quand le libellé est seul (« Nom : » puis « Diop »).
    let value = m[2].trim() || (lines[i + 1] && !/[:\t]/.test(lines[i + 1]) ? lines[i + 1] : "");
    value = value.replace(/<mailto:[^>]*>|\s*\[[^\]]*\]$/g, "").trim();
    if (!value) continue;
    const field = LABELS.find(([, re]) => re.test(label))?.[0];
    if (!field) continue;
    if (field === "full_name") fullName ??= value;
    else if (field === "headcount") out.headcount ??= headcount(value);
    else if (field === "annual_budget") out.annual_budget ??= amount(value);
    else if (field === "beneficiaries") out.beneficiaries ??= headcount(value);
    else if (field === "country_code") out.country_code ??= countryCode(value);
    else if (field === "email") out.email ??= value.match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/)?.[0]?.toLowerCase() ?? null;
    else out[field] ??= value.slice(0, 200);
  }
  if (fullName && !out.last_name) {
    const words = fullName.split(/\s+/);
    if (out.first_name || words.length === 1) out.last_name = fullName;
    else {
      out.first_name = words[0];
      out.last_name = words.slice(1).join(" ");
    }
  }
  // Repli : première adresse email du texte qui n'est pas celle du fournisseur ni de Cerise.
  out.email ??=
    text
      .match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g)
      ?.map((e) => e.toLowerCase())
      .find((e) => !/procare|cerise\.susu|noreply|no-reply/.test(e)) ?? null;
  return out;
}

/** « 25 560 000 FCFA » → 25560000. */
function amount(v: string): number | null {
  const n = v.match(/\d[\d\s  .]*/)?.[0].replace(/[\s  .]/g, "");
  return n ? Number(n) : null;
}

function headcount(v: string): number | null {
  // « 50 à 100 » → 50 (borne basse) ; « 1 200 » → 1200.
  const n = v.replace(/(\d)[\s  .](?=\d{3}\b)/g, "$1").match(/\d+/);
  return n ? Number(n[0]) : null;
}

/** Fuseau de référence pour « la veille » : heure de Paris (celle de l'équipe qui suit les leads). */
export const LEADS_TZ = "Europe/Paris";

/** Date AAAA-MM-JJ d'un instant, à l'heure de Paris. */
export function localDay(d: Date): string {
  return d.toLocaleDateString("sv-SE", { timeZone: LEADS_TZ });
}

/** Minuit (heure de Paris) du jour donné, en instant UTC. */
export function dayStart(date: string): Date {
  const utcMidnight = new Date(`${date}T00:00:00Z`);
  // Décalage de Paris ce jour-là (1 h l'hiver, 2 h l'été).
  const parisHour = Number(utcMidnight.toLocaleString("en-GB", { timeZone: LEADS_TZ, hour: "2-digit", hourCycle: "h23" }));
  return new Date(utcMidnight.getTime() - parisHour * 3_600_000);
}

/** Le jour suivant (AAAA-MM-JJ). */
export function nextDay(date: string): string {
  return new Date(new Date(`${date}T12:00:00Z`).getTime() + 86_400_000).toISOString().slice(0, 10);
}

/** La veille du moment donné, à l'heure de Paris. */
export function yesterday(now = new Date()): string {
  const today = localDay(now);
  return new Date(new Date(`${today}T12:00:00Z`).getTime() - 86_400_000).toISOString().slice(0, 10);
}

/** Texte de l'email à partir de son HTML : une ligne par paragraphe, cellule ou retour à la ligne, sans mise en page. */
export function htmlToText(html: string): string {
  return html
    .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|td|th|li|h[1-6]|table|section)>/gi, "\n")
    .replace(/<hr[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;|&rsquo;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/[ \t ]+/g, " ")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .join("\n");
}
