-- Rôle « Manager SDR » : droits d'un manager sur son pays (affectation des leads, objectifs,
-- toutes les affaires du pays) tout en restant compté comme SDR.
-- Les comparaisons passent par ::text : la nouvelle valeur d'enum n'est pas utilisable
-- en tant que telle dans la transaction qui la crée.
alter type user_role add value if not exists 'sdr_manager' after 'manager';

-- Droits « manager » : manager ou Manager SDR.
create or replace function is_manager() returns boolean
language sql stable set search_path = public as $$
  select coalesce(my_role()::text, '') in ('manager', 'sdr_manager')
$$;
revoke execute on function is_manager() from public, anon;
grant execute on function is_manager() to authenticated;

create or replace function can_edit_deal(d deals) returns boolean
language sql stable set search_path = public as $$
  select my_role()::text = 'admin'
      or (is_manager() and d.country_code = my_country())
      or (my_role()::text in ('commercial', 'sdr') and (d.sales_rep_id in (select my_rep_ids()) or d.sdr_id in (select my_rep_ids())))
$$;

drop policy if exists read_audit on audit_log;
create policy read_audit on audit_log for select
  using (my_role()::text in ('admin', 'direction') or is_manager());

drop policy if exists update_country on clients;
create policy update_country on clients for update
  using (my_role()::text = 'admin' or (my_role()::text in ('manager', 'sdr_manager', 'commercial', 'sdr') and country_code = my_country()))
  with check (my_role()::text = 'admin' or (my_role()::text in ('manager', 'sdr_manager', 'commercial', 'sdr') and country_code = my_country()));

drop policy if exists delete_contacts on contacts;
create policy delete_contacts on contacts for delete
  using (my_role()::text = 'admin' or created_by = auth.uid()
         or (is_manager() and exists (select 1 from clients c where c.id = client_id and c.country_code = my_country())));

drop policy if exists delete_admin on deals;
create policy delete_admin on deals for delete
  using (my_role()::text = 'admin' or (is_manager() and country_code = my_country()));

drop policy if exists write_objectives on objectives;
create policy write_objectives on objectives for all
  using (my_role()::text = 'admin' or (is_manager() and country_code = my_country()))
  with check (my_role()::text = 'admin' or (is_manager() and country_code = my_country()));

drop policy if exists write_rep_objectives on rep_objectives;
create policy write_rep_objectives on rep_objectives for all
  using (my_role()::text = 'admin' or (is_manager() and rep_country(sales_rep_id) = my_country()))
  with check (my_role()::text = 'admin' or (is_manager() and rep_country(sales_rep_id) = my_country()));

drop policy if exists write_sdr_objectives on sdr_objectives;
create policy write_sdr_objectives on sdr_objectives for all
  using (my_role()::text = 'admin' or (is_manager() and rep_country(sales_rep_id) = my_country()))
  with check (my_role()::text = 'admin' or (is_manager() and rep_country(sales_rep_id) = my_country()));

-- Marque Premium : aussi le Manager SDR.
create or replace function guard_client_premium() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if not new.is_premium then
      return new;
    end if;
  elsif new.is_premium is not distinct from old.is_premium then
    -- Marque inchangée : on garde la date et l'auteur d'origine.
    new.premium_since := old.premium_since;
    new.premium_by := old.premium_by;
    return new;
  end if;
  -- auth.uid() est vide pour les imports et la console SQL : autorisé.
  if auth.uid() is not null and coalesce(my_role()::text, '') not in ('admin', 'manager', 'sdr_manager') then
    raise exception 'Seuls les administrateurs et les managers peuvent marquer un client Premium.';
  end if;
  new.premium_since := case when new.is_premium then now() end;
  new.premium_by := case when new.is_premium then auth.uid() end;
  return new;
end $$;
