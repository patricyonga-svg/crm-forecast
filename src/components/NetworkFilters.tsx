"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, useTransition } from "react";

type Option = { value: string; label: string };
export type NetworkFilterDef = {
  name: string;
  label: string;
  options: Option[];
  groups?: { label: string; options: Option[] }[];
};

/** Filtres du réseau médical : listes déroulantes et recherche, appliquées tout de suite via l'URL. */
export function NetworkFilters({ filters }: { filters: NetworkFilterDef[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, start] = useTransition();
  const [q, setQ] = useState(params.get("q") ?? "");
  const [shown, setShown] = useState(false);
  const activeCount = [...filters.map((f) => f.name), "alertes", "q"].filter(
    (n) => n !== "pays" && params.get(n),
  ).length;
  useEffect(() => setQ(params.get("q") ?? ""), [params]);

  function set(name: string, value: string) {
    const p = new URLSearchParams(params.toString());
    if (value) p.set(name, value);
    else p.delete(name);
    start(() => router.push(`${pathname}?${p.toString()}`, { scroll: false }));
  }

  return (
    <div>
      <button
        type="button"
        onClick={() => setShown((v) => !v)}
        className="btn-secondary w-full md:hidden"
      >
        {shown
          ? "Masquer les filtres"
          : `Filtres et recherche${activeCount ? ` (${activeCount})` : ""}`}
      </button>
      <div
        className={`${shown ? "mt-2 flex" : "hidden"} flex-wrap items-center gap-2 md:flex ${pending ? "opacity-60" : ""}`}
      >
        {filters.map((f) => (
          <label
            key={f.name}
            className="flex items-center gap-1.5 rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-sm"
          >
            <span className="text-zinc-500">{f.label}</span>
            <select
              value={params.get(f.name) ?? ""}
              onChange={(e) => set(f.name, e.target.value)}
              className="max-w-48 bg-transparent font-semibold focus:outline-none"
            >
              {f.options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
              {f.groups?.map((g) => (
                <optgroup key={g.label} label={g.label}>
                  {g.options.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
        ))}
        <label className="flex items-center gap-1.5 rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-sm">
          <input
            type="checkbox"
            checked={params.get("alertes") === "1"}
            onChange={(e) => set("alertes", e.target.checked ? "1" : "")}
          />
          En alerte seulement
        </label>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            set("q", q.trim());
          }}
          className="min-w-56 flex-1"
        >
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onBlur={() =>
              q.trim() !== (params.get("q") ?? "") && set("q", q.trim())
            }
            placeholder="Rechercher un établissement, un quartier, un numéro…"
            className="input"
          />
        </form>
      </div>
    </div>
  );
}
