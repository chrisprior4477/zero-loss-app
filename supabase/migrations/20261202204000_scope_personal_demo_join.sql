-- A delayed tap on one text must not undo a newer room choice in another tab.
-- Check the membership seen by the visitor under the existing membership lock.
set local lock_timeout = '5s';
do $migration$
declare
  definition text := pg_get_functiondef('public.personal_demo_device(text,text,text,text)'::regprocedure);
  lookup text := 'where share_hash=p_value;';
  join_clause text := 'if p_action=''join'' and target<>device.active then';
begin
  if array_length(string_to_array(definition, lookup), 1) <> 2
     or array_length(string_to_array(definition, join_clause), 1) <> 2 then
    raise exception 'Unexpected personal demo invitation lookup';
  end if;
  definition := replace(definition, lookup,
    'where share_hash=case when p_action=''join'' then split_part(p_value,''|'',1) else p_value end;');
  definition := replace(definition, join_clause, $guard$
   if p_action='join' and target<>device.active and strpos(p_value,'|')>0
      and split_part(p_value,'|',2) is distinct from (room.code || ':' || device.membership_version::text) then
     value:=value || jsonb_build_object('membershipChanged',true);
   elsif p_action='join' and target<>device.active then$guard$);
  execute definition;
end
$migration$;
