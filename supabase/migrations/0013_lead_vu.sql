-- Leads importés pas encore ouverts : vignette bleutée tant que personne n'a ouvert la fiche. Additif.
alter table lead_imports add column if not exists seen_at timestamptz;

-- Tout utilisateur connecté peut savoir quelles affaires sont des leads non ouverts (seulement les identifiants).
create or replace function unseen_lead_deals() returns setof uuid
language sql stable security definer set search_path = public as $$
  select deal_id from lead_imports where seen_at is null and deal_id is not null and auth.uid() is not null
$$;

-- Ouvrir la fiche marque le lead comme vu, quel que soit le commercial.
create or replace function mark_lead_seen(p_deal uuid) returns void
language sql security definer set search_path = public as $$
  update lead_imports set seen_at = now() where deal_id = p_deal and seen_at is null and auth.uid() is not null
$$;

revoke all on function unseen_lead_deals() from public, anon;
revoke all on function mark_lead_seen(uuid) from public, anon;
grant execute on function unseen_lead_deals() to authenticated;
grant execute on function mark_lead_seen(uuid) to authenticated;
