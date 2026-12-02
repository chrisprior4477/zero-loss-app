-- An acknowledgement may arrive after the guest has visited another room.
-- Keep the comparison inside the existing serialized membership transaction.
set local lock_timeout = '5s';
do $migration$
declare
  definition text := pg_get_functiondef('public.personal_demo_device(text,text,text,text)'::regprocedure);
  writer text := 'notice=jsonb_build_object(''kind'',';
  acknowledgement text := 'update demo_private.personal_demo_devices set notice=null where device_hash=p_device;';
begin
  if array_length(string_to_array(definition, writer), 1) <> 3
     or array_length(string_to_array(definition, acknowledgement), 1) <> 2 then
    raise exception 'Unexpected demo notice definition';
  end if;
  definition := replace(definition, writer, 'notice=jsonb_build_object(''id'',gen_random_uuid(),''kind'',');
  -- Older open pages still send an empty value. Updated pages return the
  -- exact notice, including for notices issued before this migration.
  definition := replace(definition, acknowledgement,
    'update demo_private.personal_demo_devices set notice=null where device_hash=p_device
      and (p_value='''' or notice=nullif(p_value,'''')::jsonb);');
  execute definition;
end
$migration$;
