/** Nombre saisi au clavier, virgule ou point acceptés (« 2,5 » → 2.5) ; null si invalide ou négatif. */
export function parseTypedNumber(v: string | null | undefined): number | null {
  if (!v) return null;
  const n = Number(v.replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) && n >= 0 ? n : null;
}
