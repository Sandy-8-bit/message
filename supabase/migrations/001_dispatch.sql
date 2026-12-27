create extension if not exists pg_net;
create extension if not exists pg_cron;
create extension if not exists supabase_vault;

create table public.senders(
 id text primary key, waba text not null, phone text not null, connected boolean not null, synced_at timestamptz default now());
create table public.admin_config(
 singleton boolean primary key default true check(singleton), admin_id uuid references auth.users, sender text references public.senders,
 synced_at timestamptz, sync_error text, sync_until timestamptz, worker uuid, lease timestamptz, throttle timestamptz);
insert into public.admin_config(singleton) values(true);
create table public.templates(
 id uuid primary key default gen_random_uuid(), sender text not null references public.senders,
 meta text not null, provider text not null, name text not null, language text not null, category text not null,
 approval text not null, variables int not null, components jsonb not null, hash text not null,
 label text default '', active boolean default false, mappings jsonb, synced_at timestamptz default now(),
 unique(sender,meta,language));
create index template_state on public.templates(sender,approval,active);
create table public.suppressions(phone text primary key check(phone ~ '^\+91[6-9][0-9]{9}$'), reason text not null, created_at timestamptz default now());
create table public.campaigns(
 id uuid primary key, creator uuid not null references auth.users, template_id uuid not null references public.templates,
 snapshot jsonb not null, total int not null check(total between 1 and 5000),
 state text not null default 'draft' check(state in ('draft','queued','processing','paused','completed','completed_with_errors')),
 reason text,created_at timestamptz default now(),confirmed_at timestamptz,started_at timestamptz,finished_at timestamptz, refreshed_at timestamptz);
create index campaign_history on public.campaigns(created_at desc,state);
create table public.messages(
 id uuid primary key default gen_random_uuid(),campaign_id uuid references public.campaigns on delete cascade not null,
 phone text not null check(phone ~ '^\+91[6-9][0-9]{9}$'), name text not null, chunk int not null, row_num int not null,
 params jsonb not null, rendered text not null, status text not null default 'pending'
 check(status in ('pending','queued','processing','accepted','sent','delivered','read','failed','unknown','skipped')),
 attempts int not null default 0, due timestamptz default now(), token uuid, lease timestamptz,
 error text, retryable boolean default false, request_id text, wamid text, report_at timestamptz, reports int default 0,
 updated_at timestamptz default now(), accepted_at timestamptz,sent_at timestamptz,delivered_at timestamptz,read_at timestamptz,failed_at timestamptz,
 unique(campaign_id,phone),unique(campaign_id,row_num));
create index campaign_status on public.messages(campaign_id,status);
create index jobs on public.messages(status,due,lease) where status in ('queued','processing');
create index reports on public.messages(report_at) where report_at is not null;
create index recipient on public.messages(phone,updated_at);
create table public.attempts(
 id uuid primary key default gen_random_uuid(), message_id uuid not null references public.messages on delete cascade,
 num int not null, token uuid unique not null, sender text not null references public.senders, phone text not null,
 state text not null, request_id text, wamid text unique,error text, created_at timestamptz default now(),finished_at timestamptz,
 unique(message_id,num),unique(sender,request_id,phone));
create table public.events(
 fingerprint text primary key, sender text not null references public.senders, request_id text, wamid text, phone text not null,
 status text not null check(status in ('accepted','sent','delivered','read','failed')), provider_at timestamptz,received_at timestamptz default now(),
 attempt_id uuid references public.attempts on delete cascade, anomaly boolean default false,check(request_id is not null or wamid is not null));
create index pending_events on public.events(sender,phone) where attempt_id is null;
create index timeline on public.events(attempt_id);
create table public.limits(key text primary key, hits integer,expires timestamptz);
do $$ declare t text; begin
 foreach t in array array['admin_config','senders','templates','campaigns','messages','attempts','events','suppressions','limits'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public, anon, authenticated',t);
 execute format('grant all on public.%I to service_role',t);
 end loop;
end $$;

create function public.wake(job text) returns void language plpgsql security definer set search_path='' as $$
declare base text; secret text;
begin
 select decrypted_secret into base from vault.decrypted_secrets where name='app_url';
 select decrypted_secret into secret from vault.decrypted_secrets where name='worker_secret';
 if base like 'https://%' and length(secret)>=32 and job in ('worker','sync') then
 perform net.http_post(url:=base||'/api/internal/'||job,headers:=jsonb_build_object('Authorization','Bearer '||secret),body:='{}'::jsonb,timeout_milliseconds:=55000);
 end if;
end $$;

create function public.finish(cid uuid) returns void language plpgsql set search_path=public,pg_temp as $$
begin
 update campaigns set state=case when exists(select from messages where campaign_id=cid and status in ('failed','unknown','skipped'))
 then 'completed_with_errors' else 'completed' end,finished_at=coalesce(finished_at,now()),reason=null
 where id=cid and state<>'draft' and not exists(select from messages where campaign_id=cid and status in ('queued','processing','pending'));
end $$;

create function public.match_events() returns void language plpgsql set search_path=public,pg_temp as $$
declare e record; m messages; stamp timestamptz; conflict boolean;
begin
 for e in select v.*,a.id aid,a.num,a.message_id from events v join attempts a on a.sender=v.sender and a.phone=v.phone
 and ((v.wamid is not null and a.wamid=v.wamid) or (v.request_id is not null and a.request_id=v.request_id))
 and (v.wamid is null or a.wamid is null or v.wamid=a.wamid)
 and (v.request_id is null or a.request_id is null or v.request_id=a.request_id)
 where v.attempt_id is null order by v.received_at limit 500 for update of v skip locked loop
 select * into m from messages where id=e.message_id for update;
 stamp:=coalesce(e.provider_at,e.received_at);
 conflict:=m.attempts<>e.num or (e.status='failed' and m.status in ('read','delivered')) or (m.status='failed' and e.status in ('sent','accepted'));
 update events set attempt_id=e.aid,anomaly=conflict where fingerprint=e.fingerprint;
 if conflict then continue; end if;
 update messages set
 status=case when e.status='failed' or m.status='unknown' or array_position(array['accepted','sent','delivered','read'],e.status)>coalesce(array_position(array['accepted','sent','delivered','read'],m.status),0) then e.status else m.status end,
 accepted_at=case when e.status='accepted' then coalesce(accepted_at,stamp) else accepted_at end,
 sent_at=case when e.status='sent' then coalesce(sent_at,stamp) else sent_at end,
 delivered_at=case when e.status='delivered' then coalesce(delivered_at,stamp) else delivered_at end,
 read_at=case when e.status='read' then coalesce(read_at,stamp) else read_at end,
 failed_at=case when e.status='failed' then coalesce(failed_at,stamp) else failed_at end,
 error=case when e.status='failed' then 'Delivery failed' when e.status in ('read','delivered') or m.status='unknown' then null else error end,
 updated_at=now() where id=m.id;
 perform finish(m.campaign_id);
 end loop;
end $$;

create function public.control(op text,p jsonb default '{}') returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
 cid uuid:=(p->>'id')::uuid; k uuid:=(p->>'token')::uuid; c campaigns; t templates; m messages; cfg admin_config;
 v jsonb; result jsonb; st text:=p->>'state'; n int; eligible boolean;
begin
 if op='limit' then
 insert into limits values(p->>'key',1,now()+make_interval(secs=>(p->>'seconds')::int))
 on conflict(key) do update set hits=case when limits.expires<=now() then 1 else limits.hits+1 end,
 expires=case when limits.expires<=now() then excluded.expires else limits.expires end returning hits into n;
 return to_jsonb(n<=(p->>'max')::int);
 elsif op='sync' then
 update senders set connected=false where connected;
 insert into senders(id,waba,phone,connected) select id,waba,phone,connected from jsonb_to_recordset(p->'senders') s(id text,waba text,phone text,connected bool)
 on conflict(id) do update set phone=excluded.phone,connected=excluded.connected,waba=excluded.waba,synced_at=now();
 update templates set approval='MISSING' where approval <> 'MISSING';
 insert into templates(sender,meta,provider,name,language,category,approval,variables,components,hash)
 select * from jsonb_to_recordset(p->'templates') x(sender text,meta text,provider text,name text,language text,category text,approval text,variables int,components jsonb,hash text)
 on conflict(sender,meta,language) do update set provider=excluded.provider,name=excluded.name,category=excluded.category,approval=excluded.approval,
 variables=excluded.variables,components=excluded.components,synced_at=now(),hash=excluded.hash,
 active=templates.active and templates.hash=excluded.hash,mappings=case when templates.hash=excluded.hash then templates.mappings end;
 update admin_config set synced_at=now(),sync_error=null,sync_until=null where singleton;
 elsif op='draft' then
 select * into t from templates where id=(p->>'template')::uuid and active and approval='APPROVED' and hash=p->>'hash'
 and sender=(select sender from admin_config) and exists(select from senders where id=templates.sender and connected) for share;
 if not found or t.mappings is null or t.mappings<>p->'mappings' then raise exception 'Template changed or unavailable'; end if;
 insert into campaigns(id,creator,template_id,snapshot,total) values(cid,(p->>'admin')::uuid,t.id,to_jsonb(t),(p->>'total')::int) on conflict do nothing;
 if not exists(select from campaigns where id=cid and template_id=t.id and total=(p->>'total')::int and snapshot-'synced_at'=to_jsonb(t)-'synced_at') then raise exception 'Submission changed'; end if;
 elsif op in ('append','confirm','resume','refresh') then
 select * into strict c from campaigns where id=cid for update;
 if op='append' then
 if c.state<>'draft' or jsonb_array_length(p->'rows') not between 1 and 200 then raise exception 'Invalid draft'; end if;
 n:=(p->>'chunk')::int;
 if exists(select from messages where campaign_id=cid and chunk=n) then
 if (select jsonb_agg(jsonb_build_object('phone',phone,'name',name,'params',params,'rendered',rendered,'row_num',row_num) order by row_num) from messages where campaign_id=cid and chunk=n)<>p->'rows' then raise exception 'Chunk differs'; end if;
 return 'true'; end if;
 insert into messages(campaign_id,chunk,phone,name,row_num,params,rendered) select cid,n,phone,name,row_num,params,rendered from jsonb_to_recordset(p->'rows') r(phone text,name text,row_num int,params jsonb,rendered text);
 if (select count(*) from messages where campaign_id=cid)>c.total then raise exception 'Too many rows'; end if;
 elsif op='refresh' then
 if c.state='draft' or c.refreshed_at>now()-interval '1 minute' then raise exception 'Wait a minute before refreshing'; end if;
 update campaigns set refreshed_at=now() where id=cid;
 update messages set report_at=now() where campaign_id=cid and status in ('accepted','sent','unknown') and request_id is not null;
 perform wake('worker');
 else
 if op='confirm' and c.state<>'draft' then return 'true'; end if;
 if not exists(select from admin_config where sender=c.snapshot->>'sender') then raise exception 'Restore the selected sender'; end if;
 if op='resume' and c.state<>'paused' then raise exception 'Campaign is not paused'; end if;
 if not exists(select from templates t1 join senders s on s.id=t1.sender where t1.id=c.template_id and t1.active and s.connected and t1.approval='APPROVED' and t1.hash=c.snapshot->>'hash' and t1.mappings=c.snapshot->'mappings' for share) then raise exception 'Review template and connection'; end if;
 if op='confirm' then
 if exists(select from admin_config where synced_at is null or synced_at<now()-interval '30 minutes') then raise exception 'Run a fresh sync before confirming'; end if;
 if c.total<>(p->>'total')::int or (select count(*) from messages where campaign_id=cid)<>c.total or exists(select from messages join suppressions using(phone) where campaign_id=cid) then raise exception 'Incomplete or suppressed selection'; end if;
 update messages set status='queued' where campaign_id=cid;
 end if;
 update campaigns set confirmed_at=coalesce(confirmed_at,now()),state='queued',reason=null where id=cid;
 perform wake('worker');
 end if;
 elsif op='retry' then
 update messages set status='queued',retryable=false,due=now(),error=null,failed_at=null,updated_at=now()
 where id=cid and status='failed' and retryable and attempts=(p->>'attempt')::int and not exists(select from suppressions where phone=messages.phone)
 returning * into strict m;
 update campaigns set state='queued',finished_at=null where id=m.campaign_id and state<>'paused';
 perform wake('worker');
 elsif op='lock' then
 update admin_config set worker=k,lease=now()+interval '75 seconds' where lease is null or lease<now();
 if not found then return 'false'; end if;
 update messages set status='queued',token=null where status='processing' and lease<now() and not exists(select from attempts where token=messages.token);
 for m in update messages set status='unknown',error='Expired in flight',updated_at=now() where status='processing' and lease<now() returning * loop
 update attempts set state='unknown',finished_at=now() where token=m.token;
 perform finish(m.campaign_id);
 end loop;
 perform match_events();
 delete from campaigns where state='draft' and created_at<now()-make_interval(hours=>(p->>'hours')::int);
 delete from limits where expires<now();
 
 delete from events where attempt_id is null and received_at<now()-interval '7 days';
 elsif op='unlock' then
 update admin_config set lease=null,worker=null where worker=k;
 elsif op='claim' then
 select * into strict cfg from admin_config where worker=k and lease>now() for update;
 if cfg.throttle>now() then return '[]'; end if;
 with batch as (select j.id from messages j join campaigns b on b.id=j.campaign_id where j.status='queued' and j.due<=now() and b.state in ('queued','processing')
 order by j.due,j.row_num limit (p->>'size')::int for update of j skip locked),
 taken as (update messages set token=gen_random_uuid(),lease=now()+make_interval(secs=>(p->>'lease')::int),status='processing' from batch where messages.id=batch.id returning messages.id,token,campaign_id)
 select coalesce(jsonb_agg(to_jsonb(taken)),'[]') into result from taken;
 return result;
 elsif op='start' then
 select * into strict cfg from admin_config where worker=(p->>'worker')::uuid and lease>now() for share;
 select * into strict m from messages where id=cid and token=k and lease>now() and status='processing' for update;
 if exists(select from attempts where token=k) then raise exception 'Attempt already started'; end if;
 select * into strict c from campaigns where id=m.campaign_id for update;
 select * into strict t from templates where id=c.template_id for share;
 if c.state='paused' or cfg.sender is distinct from t.sender or cfg.throttle>now() or cfg.synced_at<now()-interval '30 minutes' or not t.active or t.approval<>'APPROVED' or t.hash<>c.snapshot->>'hash' or not exists(select from senders where id=t.sender and connected) then
 update messages set status='queued',token=null where id=cid;
 if c.state<>'paused' and (cfg.throttle is null or cfg.throttle<=now()) then update campaigns set state='paused',reason='Check sender, approval and template version' where id=c.id; end if;
 return 'null'; end if;
 if exists(select from suppressions where phone=m.phone) then
 update messages set status='skipped',error='Suppressed',updated_at=now() where id=cid;
 perform finish(c.id); return 'null'; end if;
 update campaigns set state='processing',started_at=coalesce(started_at,now()) where id=c.id;
 update messages set attempts=attempts+1,updated_at=now(),error=null where id=cid;
 insert into attempts(message_id,num,token,sender,phone,state) values(cid,m.attempts+1,k,t.sender,m.phone,'processing');
 return jsonb_build_object('template',c.snapshot,'phone',m.phone,'params',m.params,'num',m.attempts+1);
 elsif op='result' then
 select * into strict m from messages where id=cid and token=k and status in ('processing','unknown') for update;
 select * into strict c from campaigns where id=m.campaign_id for update;
 update attempts set state=st,request_id=p->>'request',wamid=p->>'wamid',error=p->>'error',finished_at=now() where token=k and state in ('processing','unknown');
 if not found then raise exception 'Stale token'; end if;
 eligible:=st='rejected' and m.attempts<(p->>'max')::int;
 -- Monotonic attempt identity survives manual retries.
 if st='accepted' and p->>'request' is null and p->>'wamid' is null then raise exception 'Incomplete acceptance'; end if;
 update messages set status=case when eligible then 'queued' when st in ('rejected','blocked') then 'failed' else st end,
 retryable=st in ('rejected','blocked') and not eligible,request_id=p->>'request',wamid=p->>'wamid',error=p->>'error',lease=null,
 due=now()+make_interval(secs=>coalesce((p->>'delay')::int,0)),updated_at=now(),
 accepted_at=case when st='accepted' then now() end,failed_at=case when st in ('failed','rejected','blocked') and not eligible then now() end,
 report_at=case when p->>'request' is not null and st in ('accepted','unknown') then now()+interval '2 minutes' end where id=cid;
 if p->>'pause' is not null then update campaigns set state='paused',reason=p->>'pause' where id=c.id; end if;
 if p->>'delay' is not null then update admin_config set throttle=greatest(throttle,now()+make_interval(secs=>(p->>'delay')::int)) where singleton; end if;
 perform match_events();
 perform finish(c.id);
 elsif op='events' then
 for v in select value from jsonb_array_elements(p->'optedOut') loop
 if not exists(select from senders where id=v->>'sender' and waba=v->>'waba') then raise exception 'Invalid sender'; end if;
 insert into suppressions(phone,reason) values(v->>'phone','Inbound WhatsApp opt-out') on conflict do nothing;
 end loop;
 for v in select value from jsonb_array_elements(p->'events') loop
 if not exists(select from senders where id=v->>'sender' and waba=v->>'waba') then raise exception 'Invalid sender'; end if;
 insert into events(fingerprint,sender,request_id,wamid,phone,status,provider_at)
 values(v->>'key',v->>'sender',v->>'request',v->>'wamid',v->>'phone',v->>'status',(v->>'time')::timestamptz) on conflict do nothing;
 end loop;
 perform match_events();
 elsif op='reports' then
 with batch as (select id from messages where status in ('accepted','sent','unknown') and report_at<=now() and updated_at>now()-interval '7 days' order by report_at limit 10 for update skip locked),
 taken as(update messages set reports=reports+1,report_at=now()+make_interval(mins=>least(360,2^least(reports+2,9)::int)::int)
 from batch where messages.id=batch.id returning messages.*)
 select coalesce(jsonb_agg(jsonb_build_object('request',j.request_id,'phone',j.phone,'sender',b.snapshot->>'sender','wamid',j.wamid)),'[]')
 into result from taken j join campaigns b on b.id=j.campaign_id;
 return result;
 else raise exception 'Unknown action'; end if;
 return 'true';
end $$;
create view public.summary with(security_invoker=true) as
select c.id,c.state,c.total,c.created_at,c.confirmed_at,c.started_at,c.finished_at,c.reason,c.snapshot->>'name' as template,c.snapshot->>'sender' as sender,
 (select jsonb_object_agg(status,n) from (select status,count(*) n from public.messages where campaign_id=c.id group by status) a) counts
from public.campaigns c where c.state<>'draft';
revoke all on public.summary from public,anon,authenticated;
grant select on public.summary to service_role;
revoke execute on function public.control(text,jsonb),public.finish(uuid),public.match_events(),public.wake(text) from public,anon,authenticated;
grant execute on function public.control(text,jsonb),public.finish(uuid),public.match_events(),public.wake(text) to service_role;
revoke usage on schema net,vault,cron from public,anon,authenticated;
create index campaign_queue on public.messages(campaign_id,due,row_num) where status='queued';
create index campaign_updated on public.messages(campaign_id,updated_at,id);
create index suppression_history on public.suppressions(created_at desc);
select cron.schedule('message-worker','* * * * *',$$select public.wake('worker')$$);
select cron.schedule('message-sync','*/15 * * * *',$$select public.wake('sync')$$);
