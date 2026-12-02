-- A late cancellation from one tab must leave another tab's newer request open.
set local lock_timeout = '5s';
do $migration$
declare
  definition text := pg_get_functiondef('public.personal_demo_device(text,text,text,text)'::regprocedure);
  previous text := 'update demo_private.personal_demo_devices set requested=null,request_id=null where device_hash=p_device;';
begin
  if array_length(string_to_array(definition, previous), 1) <> 2 then
    raise exception 'Unexpected demo pairing cancellation definition';
  end if;
  execute replace(definition, previous,
    'update demo_private.personal_demo_devices set requested=null,request_id=null where device_hash=p_device
      and (p_value='''' or request_id::text=p_value);');
end
$migration$;
