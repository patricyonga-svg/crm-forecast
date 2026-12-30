import Link from "next/link";
import { redirect } from "next/navigation";
import { getReferences, getSession } from "@/lib/session";
import { canManageNetwork } from "@/lib/network";
import { FacilityForm } from "../forms";

export default async function NewFacilityPage({ searchParams }: { searchParams: Promise<{ pays?: string }> }) {
  const { pays } = await searchParams;
  const { supabase, profile } = await getSession();
  if (!canManageNetwork(profile?.role)) redirect("/reseau");
  const refs = await getReferences(supabase);
  const country = pays || "CI";
  const { data } = await supabase.from("medical_facilities").select("city").eq("country_code", country).limit(1000);
  const cities = [...new Set((data ?? []).map((c) => c.city as string))].sort((a, b) => a.localeCompare(b, "fr"));
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="text-xs text-zinc-500">
        <Link href="/reseau" className="hover:underline">
          Réseau médical
        </Link>{" "}
        › Nouvel établissement
      </div>
      <h1 className="text-2xl font-bold">Ajouter un établissement</h1>
      <div className="card">
        <FacilityForm countries={refs.countries} defaultCountry={country} cities={cities} />
      </div>
    </div>
  );
}
