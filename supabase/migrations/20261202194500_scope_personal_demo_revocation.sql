-- Pin the owner's confirmation to the invitation in use when it was shown.
-- The fingerprint identifies the invitation without granting the ability to join.
set local lock_timeout = '5s';
do $migration$
declare
  definition text := pg_get_functiondef('public.personal_demo_device(text,text,text,text)'::regprocedure);
  revoke_clause text := 'elsif p_action=''revoke'' then';
  sharing_field text := '''sharing'',room.share_hash is not null,';
  fingerprint text := 'encode(sha256(convert_to(room.share_hash,''UTF8'')),''hex'')';
begin
  if array_length(string_to_array(definition, revoke_clause), 1) <> 2
     or array_length(string_to_array(definition, sharing_field), 1) <> 2 then
    raise exception 'Unexpected demo invitation definition';
  end if;
  definition := replace(definition, revoke_clause,
    'elsif p_action=''revoke'' and not device.guest and p_value<>'''' and p_value is distinct from ' ||
    fingerprint || ' then null; -- A newer invitation has already replaced this one.
 ' || revoke_clause);
  definition := replace(definition, sharing_field, sharing_field || '''sharingId'',' || fingerprint || ',');
  execute definition;
end
$migration$;
