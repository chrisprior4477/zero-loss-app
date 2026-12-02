-- A guest may join another wallet, or rejoin the same one, while an earlier
-- departure is in transit. Track actual membership changes on this device.
set local lock_timeout = '5s';
alter table demo_private.personal_demo_devices
  add column membership_version bigint not null default 0;

create function demo_private.advance_personal_demo_membership()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.membership_version := old.membership_version + 1;
  return new;
end;
$$;
revoke all on function demo_private.advance_personal_demo_membership() from public, anon, authenticated;
create trigger advance_personal_demo_membership
  before update of active, guest on demo_private.personal_demo_devices
  for each row when (old.active is distinct from new.active or old.guest is distinct from new.guest)
  execute function demo_private.advance_personal_demo_membership();

do $migration$
declare
  definition text := pg_get_functiondef('public.personal_demo_device(text,text,text,text)'::regprocedure);
  leave_clause text := 'elsif p_action=''leave'' then';
  result_field text := '''code'',room.code,''guest'',device.guest,';
  membership text := '(room.code || '':'' || device.membership_version::text)';
begin
  if array_length(string_to_array(definition, leave_clause), 1) <> 2
     or array_length(string_to_array(definition, result_field), 1) <> 2 then
    raise exception 'Unexpected demo membership definition';
  end if;
  definition := replace(definition, leave_clause,
    'elsif p_action in (''leave'',''home'') and p_value<>'''' and p_value is distinct from ' ||
      membership || ' then value:=jsonb_build_object(''membershipChanged'',true);
 ' || leave_clause);
  definition := replace(definition, result_field, result_field || '''membershipId'',' || membership || ',');
  execute definition;
end
$migration$;
