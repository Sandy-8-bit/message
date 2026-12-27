-- Dedicated disposable PostgreSQL only. No outbound network. Roll back every fixture.
begin;
do $$
declare
 admin uuid:=gen_random_uuid();
 cid uuid:=gen_random_uuid();
 worker_id uuid:=gen_random_uuid();
 params jsonb;
 batch jsonb;
 first_job jsonb;
 early jsonb;
 chunk_data jsonb;
 item jsonb;
begin
 assert not has_function_privilege('anon','public.control(text,jsonb)','execute');
 assert not has_function_privilege('authenticated','public.control(text,jsonb)','execute');
 assert not has_table_privilege('authenticated','public.messages','select');
 assert not has_table_privilege('anon','public.templates','update');
 insert into auth.users(id) values(admin);
 perform control('sync','{"senders":[{"id":"111","phone":"910000000000","waba":"222","connected":true}],"templates":[{"sender":"111","meta":"333","provider":"444","name":"fixture","language":"en","category":"UTILITY","approval":"APPROVED","variables":0,"components":[{"type":"BODY","text":"Test"}],"hash":"abc"}]}');
 update templates set active=true,mappings='{}' where sender='111';
 update admin_config set sender='111';
 params:=jsonb_build_object('id',cid,'template',(select id from templates where sender='111'),'admin',admin,'hash','abc','total',5000,'mappings','{}'::jsonb);
 perform control('draft',params);
 assert control('lock',jsonb_build_object('token',worker_id,'hours',24))='true';
 assert control('lock',jsonb_build_object('token',gen_random_uuid(),'hours',24))='false';
 params:=params||jsonb_build_object('token',worker_id,'size',3,'lease',120);
 for i in 0..49 loop
 select jsonb_build_object('id',cid,'chunk',i,'rows',jsonb_agg(jsonb_build_object('phone','+9190000'||lpad(j::text,5,'0'),'name','Fixture','row_num',j,'rendered','Test','params','{}'::jsonb) order by j)) into chunk_data from generate_series(i*100+1,i*100+100) j;
 perform control('append',chunk_data);
 perform control('append',chunk_data);
 if i=0 then
 begin
 perform control('confirm',params);
 raise exception 'Confirmed an incomplete campaign';
 exception when raise_exception then
 assert sqlerrm like 'Incomplete%';
 end;
 end if;
 end loop;
 assert control('claim',params)='[]';
 perform control('confirm',params);
 perform control('confirm',params);
 assert (select count(*)=5000 from messages where status='queued');
 batch:=control('claim',params);
 assert jsonb_array_length(batch)=3;
 assert not exists(select from jsonb_array_elements(batch) x join jsonb_array_elements(control('claim',params)) y on x->>'id'=y->>'id');
 first_job:=batch->0;
 perform control('start',first_job||jsonb_build_object('worker',worker_id));
 early:='{"events":[{"key":"early","sender":"111","waba":"222","wamid":"wamid.one","phone":"+919000000001","status":"read"}]}';
 perform control('events',early);
 assert exists(select from events where attempt_id is null);
 perform control('result',first_job||'{"state":"accepted","wamid":"wamid.one","request":"a","max":3}'::jsonb);
 perform control('events',early);
 perform control('events','{"events":[{"key":"later","sender":"111","waba":"222","wamid":"wamid.one","phone":"+919000000001","status":"sent"},{"key":"conflict","sender":"111","waba":"222","wamid":"wamid.one","phone":"+919000000001","status":"failed"}]}');
 assert (select count(*)=3 from events);
 assert (select status='read' and sent_at is not null from messages where id=(first_job->>'id')::uuid);
 assert (select anomaly from events where fingerprint='conflict');
 item:=batch->1;
 perform control('start',item||jsonb_build_object('worker',worker_id));
 perform control('result',item||'{"state":"rejected","max":3,"delay":60}'::jsonb);
 assert control('claim',params)='[]';
 item:=batch->2;
 update admin_config set throttle=null;
 perform control('start',item||jsonb_build_object('worker',worker_id));
 update messages set lease=now()-interval '1 minute' where status='processing';
 perform control('unlock',params);
 assert control('lock',params||'{"hours":24}'::jsonb)='true';
 assert (select count(*)=1 from messages where status='unknown' and not retryable);
 assert (select count(*)=4998 from messages where status='queued');
 assert (select count(*)=3 from attempts);
 -- A report for the same phone but a different request may never attach to the previous attempt.
 perform control('events','{"events":[{"key":"unrelated","sender":"111","waba":"222","phone":"+919000000001","request":"another","status":"sent"}]}');
 assert exists(select from events where attempt_id is null and fingerprint='unrelated');
 begin
 perform control('events','{"events":[{"key":"alien","sender":"111","waba":"wrong","phone":"+919000000001","request":"x","status":"sent"}]}');
 assert false;
 exception when raise_exception then assert sqlerrm='Invalid sender'; end;
 -- Recheck suppression after confirmation, before creating a provider attempt.
 batch:=control('claim',params);
 item:=batch->0;
 insert into suppressions(phone,reason) select phone,'Test opt-out' from messages where id=(item->>'id')::uuid;
 assert control('start',item||jsonb_build_object('worker',worker_id))='null';
 assert (select status='skipped' and attempts=0 from messages where id=(item->>'id')::uuid);
 item:=batch->1;
 perform control('start',item||jsonb_build_object('worker',worker_id));
 perform control('result',item||'{"state":"rejected","max":1,"delay":60}'::jsonb);
 assert (select status='failed' and retryable from messages where id=(item->>'id')::uuid);
 perform control('retry',item||'{"attempt":1}'::jsonb);
 begin
 perform control('retry',item||'{"attempt":1}'::jsonb);
 assert false;
 exception when no_data_found then null; end;
 assert (select count(*)=1 from attempts where message_id=(item->>'id')::uuid);
 -- Authenticated delivery-report action and inbound suppression.
 perform control('events','{"optedOut":[{"sender":"111","waba":"222","phone":"+919000000001"}]}');
 assert exists(select from suppressions where phone='+919000000001');
 perform control('events','{"events":[{"key":"report","sender":"111","waba":"222","request":"a","phone":"+919000000001","status":"delivered"}]}');
 assert exists(select from events where fingerprint='report' and attempt_id is not null);
 assert (select status='read' and delivered_at is not null from messages where id=(first_job->>'id')::uuid);
 assert not has_function_privilege('anon','public.wake(text)','execute');
 assert not has_table_privilege('authenticated','public.media','select');
 assert not has_schema_privilege('authenticated','vault','usage');
 assert not has_schema_privilege('anon','net','usage');
 perform control('reports');
 assert (select counts->>'read'='1' from summary where id=cid);
end $$;
rollback;
