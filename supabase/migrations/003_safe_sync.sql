-- Preserve existing function permissions and all other control operations.
do $patch$
declare
  original text := pg_get_functiondef('public.control(text,jsonb)'::regprocedure);
  revised text := original;
  item record;
begin
  for item in select * from (values
    ($stmt$update senders set connected=false;$stmt$, $stmt$update senders set connected=false where connected;$stmt$),
    ($stmt$update templates set approval='MISSING';$stmt$, $stmt$update templates set approval='MISSING' where approval <> 'MISSING';$stmt$),
    ($stmt$update admin_config set synced_at=now(),sync_error=null,sync_until=null;$stmt$, $stmt$update admin_config set synced_at=now(),sync_error=null,sync_until=null where singleton;$stmt$),
    ($stmt$update admin_config set throttle=greatest(throttle,now()+make_interval(secs=>(p->>'delay')::int));$stmt$, $stmt$update admin_config set throttle=greatest(throttle,now()+make_interval(secs=>(p->>'delay')::int)) where singleton;$stmt$)
  ) as fixes(before_sql,after_sql) loop
    if strpos(revised,item.before_sql)>0 then
      revised := replace(revised,item.before_sql,item.after_sql);
    elsif strpos(revised,item.after_sql)=0 then
      raise exception 'Unexpected control definition. Verify migration 001 before applying.';
    end if;
  end loop;
  if revised <> original then
    execute revised;
  end if;
end
$patch$;
