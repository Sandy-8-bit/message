insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('headers','headers',false,10485760,array['application/pdf','image/png','image/jpeg']);
create table public.media(path text primary key,created_at timestamptz default now(),expires_at timestamptz default now()+interval '7 days');
alter table public.media enable row level security;
revoke all on public.media from public,anon,authenticated;
grant all on public.media to service_role;
