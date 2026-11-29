begin;
set local lock_timeout='5s';
alter table demo_private.personal_demo_view add column detail text check(length(detail)<=150);
alter table demo_private.personal_demo_view drop constraint personal_demo_view_surface_check,
  add constraint personal_demo_view_surface_check check(surface in ('page','menu','categories','retailers','filters','info','updates','cards'));
CREATE OR REPLACE FUNCTION public.personal_demo_device(p_device text, p_action text, p_value text DEFAULT ''::text, p_bucket text DEFAULT ''::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare device demo_private.personal_demo_devices; room demo_private.personal_demos;
  target uuid; return_demo uuid; new_subject uuid; target_code text; request_uuid uuid; pending uuid;
  last_balance bigint; value jsonb:='{}'; attempts integer; guest_count integer;
begin
 if auth.role() is distinct from 'service_role' or p_device !~ '^[0-9a-f]{64}$' or p_device is null or
   not exists(select 1 from demo_private.funding_config where singleton and preview_provisioning_enabled
     and environment='development-test' and preview_issuer='https://ocgdfnvvjvutevgqzzgj.supabase.co/auth/v1') then
   raise exception 'Demo unavailable' using errcode='42501';
 end if;
 -- Serialize membership transitions (including accept vs. revoke). Polls take
 -- a shared lock and never hold it across Auth or network requests.
 if p_action in ('state','session','inspect') then
   perform pg_advisory_xact_lock_shared(74126935);
 else perform pg_advisory_xact_lock(74126935); end if;
 select * into device from demo_private.personal_demo_devices where device_hash=p_device;
 if not found then
   if p_action <> 'start' then return jsonb_build_object('missing',true); end if;
   if p_bucket is null or p_bucket !~ '^[0-9a-f]{64}$' then raise exception 'Invalid start' using errcode='22023'; end if;
   delete from demo_private.personal_demo_starts where since<now()-interval '1 hour';
   insert into demo_private.personal_demo_starts values (p_bucket,1,now())
     on conflict(bucket) do update set starts=demo_private.personal_demo_starts.starts+1 returning starts into attempts;
   if attempts>80 then raise exception 'Too many new devices. Try again later.' using errcode='P0001'; end if;
   insert into demo_private.personal_demos default values returning subject into new_subject;
   perform demo_private.personal_demo_code(new_subject);
   insert into demo_private.personal_demo_devices(device_hash,home,active) values (p_device,new_subject,new_subject) returning * into device;
 end if;
 select * into strict room from demo_private.personal_demos where subject=device.active;
 if room.code is null then
   if p_action<>'start' then return jsonb_build_object('missing',true); end if;
   room.code:=demo_private.personal_demo_code(room.subject);
 end if;
 if p_action='session' then return jsonb_build_object('subject',room.subject); end if;
 if p_action='share' then
   if device.guest or p_value !~ '^[0-9a-f]{64}$' then raise exception 'Sharing unavailable' using errcode='42501'; end if;
   -- The server derives a stable share token from this random generation.
   update demo_private.personal_demos set share_hash=coalesce(share_hash,p_value) where subject=room.subject returning * into room;
 elsif p_action in ('inspect','join') then
   select subject,code into target,target_code from demo_private.personal_demos where share_hash=p_value;
   if target is null then raise exception 'This sharing link has ended.' using errcode='P0001'; end if;
   value:=jsonb_build_object('sharedCode',target_code);
   if p_action='join' and target<>device.active then
     return_demo:=coalesce(device.before_guest,case when device.guest then device.home else device.active end);
     update demo_private.personal_demo_devices
       set active=target,guest=(target<>return_demo and target<>home),
           before_guest=case when target<>return_demo and target<>home then return_demo end,
           notice=null,requested=null,request_id=null
       where device_hash=p_device;
   end if;
 elsif p_action='leave' then
   if device.guest then
     return_demo:=coalesce(device.before_guest,device.home);
     perform demo_private.personal_demo_code(return_demo);
     update demo_private.personal_demo_devices
       set active=return_demo,guest=false,before_guest=null,requested=null,request_id=null,notice=null
       where device_hash=p_device;
   end if;
 elsif p_action='home' then
   if device.guest or device.active=device.home then raise exception 'This device is not paired to another wallet.' using errcode='P0001'; end if;
   perform demo_private.personal_demo_code(device.home);
   update demo_private.personal_demo_devices set active=home, requested=null, request_id=null, notice=null where device_hash=p_device;
 elsif p_action='revoke' then
   if device.guest then raise exception 'Only the demo owner can end sharing.' using errcode='42501'; end if;
   last_balance:=demo_private.personal_demo_balance(room.subject);
   update demo_private.personal_demos set share_hash=null where subject=room.subject;
   for target in select distinct coalesce(before_guest,home) from demo_private.personal_demo_devices where active=room.subject and guest loop
     perform demo_private.personal_demo_code(target);
   end loop;
   update demo_private.personal_demo_devices set active=coalesce(before_guest,home),guest=false,before_guest=null,requested=null,request_id=null,
     notice=jsonb_build_object('kind','ended','code',room.code,'balance',last_balance)
     where active=room.subject and guest;
 elsif p_action='request' then
   if device.guest or p_value !~ '^[0-9]{4}$' then raise exception 'Enter the four digits from your phone.' using errcode='P0001'; end if;
   if device.last_request>now()-interval '20 seconds' then raise exception 'Wait a moment before trying another code.' using errcode='P0001'; end if;
   select subject into target from demo_private.personal_demos where code=p_value;
   if target=device.active then raise exception 'This device already uses that demo.' using errcode='P0001'; end if;
   -- Unknown codes receive the same expiring waiting state as known codes.
   update demo_private.personal_demo_devices set requested=target,request_id=gen_random_uuid(),last_request=now(),notice=null where device_hash=p_device;
 elsif p_action in ('allow','deny') then
   if device.guest then raise exception 'Owner approval required.' using errcode='42501'; end if;
   select request_id into request_uuid from demo_private.personal_demo_devices where requested=room.subject and request_id::text=p_value
    and last_request>now()-interval '2 minutes';
   if request_uuid is null then raise exception 'This request expired.' using errcode='P0001'; end if;
   update demo_private.personal_demo_devices set active=case when p_action='allow' then room.subject else active end,
     guest=false,before_guest=null,request_id=null,requested=null,notice=jsonb_build_object('kind',case when p_action='allow' then 'connected' else 'declined' end)
     where request_id=request_uuid;
 elsif p_action='cancel' then
   update demo_private.personal_demo_devices set requested=null,request_id=null where device_hash=p_device;
 elsif p_action='ack' then
   update demo_private.personal_demo_devices set notice=null where device_hash=p_device;
 elsif p_action not in ('state','start','session') then raise exception 'Unknown demo action' using errcode='22023';
 end if;
 select * into strict device from demo_private.personal_demo_devices where device_hash=p_device;
 select * into strict room from demo_private.personal_demos where subject=device.active;
 if room.last_seen<now()-interval '1 day' then update demo_private.personal_demos set last_seen=now() where subject=room.subject; end if;
 if not device.guest then
  select request_id into pending from demo_private.personal_demo_devices where requested=room.subject and last_request>now()-interval '2 minutes'
   order by last_request limit 1;
 end if;
 select count(*) into guest_count from demo_private.personal_demo_devices where active=room.subject and guest;
 return value || jsonb_build_object('subject',room.subject,'code',room.code,'guest',device.guest,'guests',guest_count,
   'sharing',room.share_hash is not null,'generation',case when p_action='share' then room.share_hash end,
   'paired',exists(select 1 from demo_private.personal_demo_devices where active=room.subject and not guest and device_hash<>p_device),
   'canReturnHome',not device.guest and device.home<>device.active,
   'waitingId',case when device.last_request>now()-interval '2 minutes' then device.request_id end,
   'waiting',device.request_id is not null and device.last_request>now()-interval '2 minutes','pending',pending,
   'notice',device.notice,'balance',demo_private.personal_demo_balance(room.subject),
   'revision',(select max(l.created_at) from public.ledger_entries l where l.customer_id=room.subject and l.wallet_scope='demo'));
end $function$;
CREATE OR REPLACE FUNCTION public.personal_demo_live_device(p_device text, p_action text, p_value text DEFAULT ''::text, p_bucket text DEFAULT ''::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare snapshot jsonb; id uuid; shared boolean; message jsonb; presentation jsonb;
begin
  snapshot:=public.personal_demo_device(p_device,case when p_action='present' then 'state' else p_action end,p_value,p_bucket);
  if snapshot ? 'missing' then return snapshot; end if;
  id:=(snapshot->>'subject')::uuid;
  shared:=(snapshot->>'guest')::boolean or (snapshot->>'paired')::boolean or (snapshot->>'sharing')::boolean;
  if p_action='revoke' and not shared then
    delete from demo_private.personal_demo_view where subject=id;
  end if;
  if p_action='present' then
    message:=p_value::jsonb;
    if not shared or message->>'code' is distinct from snapshot->>'code' then
      raise exception 'This shared demo has ended.' using errcode='P0001';
    end if;
    if not coalesce(length(message->>'url') between 1 and 600 and left(message->>'url',1)='/'
      and left(message->>'url',2)<>'//' and (message->>'mark' ~ '^[a-z0-9]{0,20}$')
      and (message->>'x')::int between 0 and 1000 and (message->>'y')::int between 0 and 1000,false) then
      raise exception 'Invalid shared view' using errcode='22023';
    end if;
    insert into demo_private.personal_demo_view(subject,sender,source,surface,destination,mark,x,y,detail)
      values(id,p_device,(message->>'source')::uuid,message->>'surface',message->>'url',message->>'mark',(message->>'x')::int,(message->>'y')::int,message->>'detail')
      on conflict(subject) do update set sequence=demo_private.personal_demo_view.sequence+1,sender=excluded.sender,
        source=excluded.source,surface=excluded.surface,destination=excluded.destination,mark=excluded.mark,x=excluded.x,y=excluded.y,detail=excluded.detail,updated_at=clock_timestamp()
      where not (message ? 'baseSeq') or demo_private.personal_demo_view.sequence <= (message->>'baseSeq')::bigint
        or demo_private.personal_demo_view.source=excluded.source
        or demo_private.personal_demo_view.updated_at < now()-interval '20 minutes'
        or not exists(select 1 from demo_private.personal_demo_devices member where member.device_hash=demo_private.personal_demo_view.sender and member.active=id);
  end if;
  if shared then
    select jsonb_build_object('seq',v.sequence,'source',v.source,'surface',v.surface,'url',v.destination,'detail',v.detail,
      'mark',case when v.updated_at>clock_timestamp()-interval '5 seconds' then v.mark else '' end,
      'x',v.x,'y',v.y) into presentation from demo_private.personal_demo_view v
      join demo_private.personal_demo_devices d on d.device_hash=v.sender and d.active=v.subject
      where v.subject=id and v.updated_at>now()-interval '20 minutes';
  end if;
  return snapshot || jsonb_build_object('activityRevision',
    (select activity_revision from demo_private.personal_demos where subject=id),'view',presentation);
end $function$;
commit;
