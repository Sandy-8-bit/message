alter table public.admin_config add column default_image text, add column gpay_no1 text, add column gpay_no2 text;
alter table public.media alter column expires_at drop not null;
