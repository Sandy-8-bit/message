-- Keep GPay-backed mappings in sync while preserving campaign snapshots.
create or replace function public.refresh_gpay_mappings(mappings jsonb, no1 text, no2 text)
returns jsonb language sql immutable set search_path = public, pg_temp as $$
  select case when mappings is null then null else coalesce(
    (select jsonb_object_agg(key, case value->>'source'
      when 'gpay_no1' then jsonb_set(value, '{value}', to_jsonb(coalesce(no1, '')))
      when 'gpay_no2' then jsonb_set(value, '{value}', to_jsonb(coalesce(no2, '')))
      else value end)
     from jsonb_each(mappings)), '{}'::jsonb) end;
$$;

create or replace function public.apply_template_gpay_defaults()
returns trigger language plpgsql set search_path = public, pg_temp as $$
declare cfg public.admin_config;
begin
  select * into cfg from public.admin_config where singleton;
  new.mappings := public.refresh_gpay_mappings(new.mappings, cfg.gpay_no1, cfg.gpay_no2);
  return new;
end;
$$;
create trigger template_gpay_defaults before insert or update of mappings on public.templates
for each row execute function public.apply_template_gpay_defaults();

create or replace function public.propagate_gpay_defaults()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if new.gpay_no1 is distinct from old.gpay_no1 or new.gpay_no2 is distinct from old.gpay_no2 then
    update public.templates set mappings = public.refresh_gpay_mappings(mappings, new.gpay_no1, new.gpay_no2)
    where mappings is not null and mappings::text ~ '"source"[[:space:]]*:[[:space:]]*"gpay_no[12]"';
  end if;
  return new;
end;
$$;
create trigger config_gpay_defaults after update of gpay_no1, gpay_no2 on public.admin_config
for each row execute function public.propagate_gpay_defaults();

update public.templates t set mappings = public.refresh_gpay_mappings(t.mappings, c.gpay_no1, c.gpay_no2)
from public.admin_config c where c.singleton and t.mappings is not null;
