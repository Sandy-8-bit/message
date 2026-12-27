create or replace function public.campaign_action(cid uuid, action text) returns boolean
language plpgsql security definer set search_path=public,pg_temp as $$
declare c campaigns;
begin
 select * into strict c from campaigns where id=cid for update;
 if action='pause' then
   if c.state not in ('queued','processing') then raise exception 'Campaign is not running'; end if;
   update campaigns set state='paused',reason='Paused by administrator' where id=cid;
 elsif action='stop' then
   if c.state<>'paused' then raise exception 'Pause the campaign before stopping'; end if;
   update messages set status='skipped',error='Stopped by administrator',updated_at=now() where campaign_id=cid and status='queued';
   if exists(select from messages where campaign_id=cid and status='processing') then raise exception 'Wait for in-flight messages, then stop again'; end if;
   update campaigns set state='completed_with_errors',reason='Stopped by administrator',finished_at=now() where id=cid;
 elsif action='delete' then
   if c.state not in ('completed','completed_with_errors') or exists(select from messages where campaign_id=cid and status in ('queued','processing','pending')) then raise exception 'Stop or complete the campaign before deleting'; end if;
   delete from campaigns where id=cid;
 else raise exception 'Unknown campaign action'; end if;
 return true;
end $$;
revoke all on function public.campaign_action(uuid,text) from public,anon,authenticated;
grant execute on function public.campaign_action(uuid,text) to service_role;
