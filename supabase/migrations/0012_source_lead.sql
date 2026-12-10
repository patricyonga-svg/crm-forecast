-- Source du lead (ProCare : Simulateur, checklist RH, dossier santé direction, landing page…)
-- et journal des emails de leads déjà importés depuis la boîte Gmail de Cerise. Additif.

alter table deals add column if not exists lead_source text;

create or replace view deal_amounts with (security_invoker = true) as
select
  d.id, d.client_id, d.country_code, d.business_line_id, d.sales_rep_id, d.beneficiaries, d.quote_amount, d.stage,
  d.expected_close_date, d.closing_raw, d.next_action, d.next_action_date, d.sheet_row, d.created_at, d.updated_at, d.updated_by,
  case when d.stage in ('forecast', 'won_pending', 'won') then d.quote_amount else 0 end as forecast_amount,
  case when d.stage in ('won_pending', 'won') then d.quote_amount else 0 end as invoiced_amount,
  case
    when d.stage = 'won' then d.quote_amount
    else coalesce((select sum(p.amount) from payments p where p.deal_id = d.id), 0)
  end as collected_amount,
  case when d.expected_close_date is not null
    then 'T' || extract(quarter from d.expected_close_date) || ' ' || extract(year from d.expected_close_date)
  end as quarter_label,
  d.name,
  d.comment,
  d.cards_status,
  d.sdr_id,
  d.quote_file_path,
  d.quote_file_name,
  d.expected_payment_date,
  d.qualified_at,
  d.sale_channel,
  d.invoice_file_path,
  d.invoice_file_name,
  d.lead_source
from deals d;

-- Un email (Message-ID) n'est importé qu'une fois, même si l'import est relancé.
create table if not exists lead_imports (
  id bigint generated always as identity primary key,
  message_id text not null unique,
  received_at timestamptz not null,
  subject text,
  lead_source text,
  deal_id uuid references deals(id) on delete set null,
  imported_at timestamptz not null default now()
);

-- Lu et écrit seulement par l'import (clé de service) ; les administrateurs peuvent le consulter.
alter table lead_imports enable row level security;
drop policy if exists lead_imports_admin_read on lead_imports;
create policy lead_imports_admin_read on lead_imports for select using (my_role()::text = 'admin');
