// Import quotidien des leads ProCare reçus la veille (heure de Paris) dans la boîte Gmail de Cerise.
// Appelée chaque nuit vers 0 h 30 par la tâche planifiée (vercel.json). ?du=AAAA-MM-JJ&au=AAAA-MM-JJ pour rattraper une période.
import { NextResponse } from "next/server";
import { importLeads } from "@/lib/lead-import";
import { yesterday } from "@/lib/leads";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const isDay = (v: string | null): v is string => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v);

export async function GET(request: Request) {
  if (request.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "non autorisé" }, { status: 401 });
  }
  const params = new URL(request.url).searchParams;
  const from = isDay(params.get("du")) ? params.get("du")! : yesterday();
  const to = isDay(params.get("au")) ? params.get("au")! : from;
  try {
    const result = await importLeads(from, to);
    return NextResponse.json({ ok: result.erreurs.length === 0, du: from, au: to, ...result }, { status: result.erreurs.length && !result.crees ? 500 : 200 });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e), du: from, au: to }, { status: 500 });
  }
}
