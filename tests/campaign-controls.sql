begin;
do $$
declare admin uuid:=gen_random_uuid(); cid uuid:=gen_random_uuid(); tid uuid; mid uuid;
begin
 insert into auth.users(id) values(admin);
 insert into senders(id,waba,phone,connected) values('1','2','919000000000',true);
 insert into templates(sender,meta,provider,name,language,category,approval,variables,components,hash) values('1','2','3','fixture','en','UTILITY','APPROVED',0,'[]','hash') returning id into tid;
 insert into campaigns(id,creator,template_id,snapshot,total,state) values(cid,admin,tid,'{}',1,'queued');
 insert into messages(campaign_id,phone,name,chunk,row_num,params,rendered,status) values(cid,'+919000000000','Example',0,1,'{}','test','queued') returning id into mid;
 perform campaign_action(cid,'pause');
 assert (select state='paused' from campaigns where id=cid);
 update messages set status='processing' where id=mid;
 begin
   perform campaign_action(cid,'stop');
   raise exception 'In-flight stop was allowed';
 exception when raise_exception then
   if sqlerrm <> 'Wait for in-flight messages, then stop again' then raise; end if;
 end;
 update messages set status='queued' where id=mid;
 perform campaign_action(cid,'stop');
 assert (select status='skipped' from messages where id=mid);
 assert (select state='completed_with_errors' from campaigns where id=cid);
 perform campaign_action(cid,'delete');
 assert not exists(select from campaigns where id=cid);
 assert not exists(select from messages where id=mid);
 assert not has_function_privilege('anon','public.campaign_action(uuid,text)','execute');
end $$;
rollback;
