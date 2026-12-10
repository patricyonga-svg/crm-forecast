import { test } from "node:test";
import assert from "node:assert/strict";
import { dayStart, htmlToText, isLeadSender, isPlaceholderCompany, leadDealName, leadSourceLabel, parseLeadBody, parseLeadSubject, yesterday } from "./leads";

test("objet : source et entreprise", () => {
  assert.deepEqual(parseLeadSubject("Nouveau lead — Simulateur de budget — Exemple SARL"), { source: "Simulateur", sourceRaw: "Simulateur de budget", company: "Exemple SARL", country_code: null });
  assert.deepEqual(parseLeadSubject("Nouveau lead — Demande de devis — Groupe Test (Côte d'Ivoire)")?.company, "Groupe Test");
  assert.equal(parseLeadSubject("Nouveau lead — Demande de devis — Groupe Test (Côte d'Ivoire)")?.country_code, "CI");
  assert.equal(parseLeadSubject("Nouveau lead — Demande de devis — S.A ( Sigle long) (Sénégal)")?.company, "S.A ( Sigle long)");
  assert.equal(parseLeadSubject("Nouveau lead — Checklist RH — ACME SA")?.source, "checklist RH");
  assert.equal(parseLeadSubject("Nouveau lead – Dossier santé direction – Société X")?.source, "dossier santé direction");
  assert.equal(parseLeadSubject('"Nouveau lead" - Demande de devis - Alpha - Beta')?.company, "Alpha - Beta");
  assert.equal(parseLeadSubject("Nouveau lead — Demande de devis — Alpha")?.source, "landing page");
  assert.equal(parseLeadSubject("Nouveau lead — Webinaire — Alpha")?.source, "Webinaire");
  assert.equal(parseLeadSubject("Facture de décembre"), null);
  assert.equal(parseLeadSubject("Nouveau lead — Simulateur"), null);
});

test("source : accents et majuscules ignorés", () => {
  assert.equal(leadSourceLabel("DOSSIER SANTE DIRECTION"), "dossier santé direction");
});

test("expéditeur", () => {
  assert.ok(isLeadSender({ name: "ProCare Votre Atout Talents", address: "noreply@notify.procarebysusu.com" }));
  assert.ok(!isLeadSender({ name: "Quelqu'un", address: "x@y.com" }));
});

test("corps de l'email du simulateur", () => {
  const body = `Nouvelle simulation de budget
Un prospect vient d'utiliser le simulateur du site ProCare by Susu.

Nom : Moussa

Entreprise : Exemple SARL

Email : prospect@exemple.sn <mailto:prospect@exemple.sn>

Téléphone : 770000000

Budget annuel : 25 560 000 FCFA

Budget mensuel : 2 130 000 FCFA

Bénéficiaires : 40

Détail : VIP : 20 salarié(s), 1 ayant(s) droit/salarié | Pays : Sénégal

ProCare by Susu — notification interne`;
  const d = parseLeadBody(body);
  assert.equal(d.last_name, "Moussa");
  assert.equal(d.first_name, null);
  assert.equal(d.company, "Exemple SARL");
  assert.equal(d.email, "prospect@exemple.sn");
  assert.equal(d.phone, "770000000");
  assert.equal(d.annual_budget, 25_560_000);
  assert.equal(d.beneficiaries, 40);
  assert.equal(d.country_code, "SN");
});

test("nom complet et pays", () => {
  const d = parseLeadBody("Nom : Awa Ndiaye\nFonction : DRH\nPays : Côte d'Ivoire\nEffectif : 1 200 salariés");
  assert.equal(d.first_name, "Awa");
  assert.equal(d.last_name, "Ndiaye");
  assert.equal(d.job_title, "DRH");
  assert.equal(d.country_code, "CI");
  assert.equal(d.headcount, 1200);
});

test("veille à l'heure de Paris", () => {
  // 0 h 30 à Paris le 11/12 = 23 h 30 UTC le 10/12 : la veille est le 10/12.
  assert.equal(yesterday(new Date("2026-12-10T23:30:00Z")), "2026-12-10");
  assert.equal(dayStart("2026-12-10").toISOString(), "2026-12-09T23:00:00.000Z");
  assert.equal(dayStart("2026-07-10").toISOString(), "2026-07-09T22:00:00.000Z");
});

test("email HTML : une ligne par champ", () => {
  const html = `<h2>Nouvelle simulation</h2><table><tr><td><strong>Nom :</strong> Moussa</td></tr><tr><td><strong>Email :</strong> <a href="mailto:a@b.sn">a@b.sn</a></td></tr><tr><td><b>Budget annuel :</b> 25&nbsp;560&nbsp;000 FCFA</td></tr></table>`;
  const d = parseLeadBody(htmlToText(html));
  assert.equal(d.last_name, "Moussa");
  assert.equal(d.email, "a@b.sn");
  assert.equal(d.annual_budget, 25_560_000);
});

test("nom d'entreprise générique", () => {
  assert.ok(isPlaceholderCompany("—"));
  assert.ok(isPlaceholderCompany("Entreprise"));
  assert.ok(!isPlaceholderCompany("Groupe Test"));
  assert.equal(leadDealName("Groupe Test"), "Groupe Test_TRX");
});
