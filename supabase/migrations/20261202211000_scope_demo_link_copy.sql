-- A text copied before End sharing cannot reopen sharing after that decision.
-- Multiple copies of a current invitation still return the same usable link.
set local lock_timeout = '5s';
alter table demo_private.personal_demos add column sharing_epoch bigint not null default 0;

create function demo_private.advance_demo_sharing_epoch()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.sharing_epoch := old.sharing_epoch + 1;
  return new;
end;
$$;
revoke all on function demo_private.advance_demo_sharing_epoch() from public, anon, authenticated;
create trigger advance_demo_sharing_epoch before update of share_hash on demo_private.personal_demos
  for each row when (old.share_hash is not null and new.share_hash is distinct from old.share_hash)
  execute function demo_private.advance_demo_sharing_epoch();

do $migration$
declare
  definition text := pg_get_functiondef('public.personal_demo_device(text,text,text,text)'::regprocedure);
  share_clause text := 'if p_action=''share'' then';
  result_field text := '''sharing'',room.share_hash is not null,';
  scope text := '(room.code || '':'' || device.membership_version::text || '':'' || room.sharing_epoch::text)';
begin
  if array_length(string_to_array(definition, share_clause), 1) <> 2
     or array_length(string_to_array(definition, result_field), 1) <> 2 then
    raise exception 'Unexpected demo link copy definition';
  end if;
  definition := replace(definition, share_clause,
    'if p_action=''share'' and strpos(p_value,''|'')>0 then
       if split_part(p_value,''|'',2) is distinct from ' || scope || ' then
         raise exception ''Sharing changed. Check your demo before copying another link.'' using errcode=''P0001'';
       end if;
       p_value:=split_part(p_value,''|'',1);
     elsif p_action=''forward'' and strpos(p_value,'':'')>0 then
       if p_value is distinct from ' || scope || ' then
         raise exception ''This sharing link has ended.'' using errcode=''P0001'';
       end if;
       p_value:=room.code;
     end if;
 ' || share_clause);
  definition := replace(definition, result_field, result_field || '''sharingScope'',' || scope || ',');
  execute definition;
end
$migration$;
