-- Module « Réseau médical » : établissements de santé partenaires, alertes (anomalies) et leur suivi.
-- Tout utilisateur connecté voit le réseau et peut signaler une anomalie ; seuls les administrateurs
-- et le nouveau rôle « Admin Réseau » (network_admin) gèrent les établissements et résolvent les alertes.
-- Prévu pour plusieurs pays (country_code) : la Côte d'Ivoire est chargée en premier.
alter type user_role add value if not exists 'network_admin';

-- Comparaison par ::text : la nouvelle valeur d'enum n'est pas utilisable dans la transaction qui la crée.
create or replace function can_manage_network() returns boolean
language sql stable set search_path = public as $$
  select coalesce(my_role()::text, '') in ('admin', 'network_admin')
$$;
revoke execute on function can_manage_network() from public, anon;
grant execute on function can_manage_network() to authenticated;

create table if not exists medical_facilities (
  id bigint generated always as identity primary key,
  country_code text not null references countries(code) default 'CI',
  city text not null,                -- ville (« Abidjan », « Bouaké »…)
  commune text,                      -- commune ou quartier dans la ville (Abidjan : « Cocody »…)
  name text not null,
  facility_type text not null check (facility_type in ('hopital', 'centre_sante', 'pharmacie', 'optique', 'dentiste', 'laboratoire', 'cabinet')),
  phone text,
  address text,                      -- situation géographique en clair
  latitude double precision check (latitude between -90 and 90),
  longitude double precision check (longitude between -180 and 180),
  position_precise boolean not null default false,  -- faux = placé approximativement (centre de commune)
  status text not null default 'actif' check (status in ('actif', 'retire')),
  notes text,
  created_at timestamptz not null default now(),
  created_by uuid references profiles(id) default auth.uid(),
  updated_at timestamptz not null default now()
);
create index if not exists medical_facilities_country_city on medical_facilities (country_code, city);

create table if not exists facility_alerts (
  id bigint generated always as identity primary key,
  facility_id bigint not null references medical_facilities(id) on delete cascade,
  alert_type text not null check (alert_type in ('non_fonctionnel', 'incident', 'carte_refusee', 'surfacturation', 'rupture', 'fermeture', 'autre')),
  severity text not null check (severity in ('grande', 'moyenne', 'basse')),
  description text not null check (length(trim(description)) > 0),
  source text,
  status text not null default 'ouverte' check (status in ('ouverte', 'resolue')),
  reported_by uuid references profiles(id) default auth.uid(),
  reported_at timestamptz not null default now(),
  resolved_by uuid references profiles(id),
  resolved_at timestamptz,
  back_to_normal_at timestamptz,
  resolution_comment text,
  resolution_cause text,
  constraint resolved_needs_comment check (status = 'ouverte' or length(trim(coalesce(resolution_comment, ''))) > 0)
);
create index if not exists facility_alerts_open on facility_alerts (facility_id) where status = 'ouverte';

create table if not exists facility_alert_updates (
  id bigint generated always as identity primary key,
  alert_id bigint not null references facility_alerts(id) on delete cascade,
  author uuid references profiles(id) default auth.uid(),
  comment text not null check (length(trim(comment)) > 0),
  created_at timestamptz not null default now()
);

-- Horodatage, auteur de la résolution et garde-fous côté base.
create or replace function facility_touch() returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists medical_facilities_touch on medical_facilities;
create trigger medical_facilities_touch before update on medical_facilities for each row execute function facility_touch();

create or replace function facility_alert_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.status = 'resolue' and old.status = 'ouverte' then
    new.resolved_at := now();
    new.resolved_by := auth.uid();
    new.back_to_normal_at := coalesce(new.back_to_normal_at, now());
  elsif new.status = 'ouverte' and old.status = 'resolue' then
    -- Réouverture : on efface la résolution.
    new.resolved_at := null;
    new.resolved_by := null;
    new.back_to_normal_at := null;
    new.resolution_comment := null;
    new.resolution_cause := null;
  end if;
  return new;
end $$;
drop trigger if exists facility_alerts_guard on facility_alerts;
create trigger facility_alerts_guard before update on facility_alerts for each row execute function facility_alert_guard();

alter table medical_facilities enable row level security;
alter table facility_alerts enable row level security;
alter table facility_alert_updates enable row level security;

drop policy if exists read_all on medical_facilities;
create policy read_all on medical_facilities for select to authenticated using (true);
drop policy if exists manage_network on medical_facilities;
create policy manage_network on medical_facilities for all to authenticated
  using (can_manage_network()) with check (can_manage_network());

drop policy if exists read_all on facility_alerts;
create policy read_all on facility_alerts for select to authenticated using (true);
drop policy if exists report_alert on facility_alerts;
create policy report_alert on facility_alerts for insert to authenticated
  with check (status = 'ouverte' and reported_by = auth.uid());
drop policy if exists resolve_alert on facility_alerts;
create policy resolve_alert on facility_alerts for update to authenticated
  using (can_manage_network()) with check (can_manage_network());
drop policy if exists delete_alert on facility_alerts;
create policy delete_alert on facility_alerts for delete to authenticated using (can_manage_network());

drop policy if exists read_all on facility_alert_updates;
create policy read_all on facility_alert_updates for select to authenticated using (true);
drop policy if exists add_update on facility_alert_updates;
create policy add_update on facility_alert_updates for insert to authenticated with check (author = auth.uid());
drop policy if exists delete_update on facility_alert_updates;
create policy delete_update on facility_alert_updates for delete to authenticated using (can_manage_network() or author = auth.uid());
