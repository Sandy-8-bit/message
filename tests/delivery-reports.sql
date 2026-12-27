begin;
do $$
declare admin uuid:=gen_random_uuid(); cid uuid:=gen_random_uuid(); tid uuid; mid uuid; jobs jsonb;
begin
 insert into auth.users(id) values(admin);
 insert into senders(id,waba,phone,connected) values('1','2','919000000000',true);
 insert into templates(sender,meta,provider,name,language,category,approval,variables,components,hash) values('1','2','3','fixture','en','UTILITY','APPROVED',0,'[]','hash') returning id into tid;
 insert into campaigns(id,creator,template_id,snapshot,total,state) values(cid,admin,tid,'{"sender":"1"}',1,'completed');
 insert into messages(campaign_id,phone,name,chunk,row_num,params,rendered,status,request_id,report_at) values(cid,'+919000000000','Example',0,1,'{}','test','delivered','request1',now()-interval '1 minute') returning id into mid;
 jobs := control('reports');
 assert jsonb_array_length(jobs)=1;
 assert jobs->0->>'request'='request1';
 update messages set report_at=null where id=mid;
 perform control('refresh', jsonb_build_object('id',cid));
 assert (select report_at is not null from messages where id=mid);
end $$;
rollback;
