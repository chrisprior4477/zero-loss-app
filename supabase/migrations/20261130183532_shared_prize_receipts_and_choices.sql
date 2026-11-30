create or replace function demo_private.save_product_share_back(p_token uuid, p_share_back boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_link public.product_share_links%rowtype;
  v_context jsonb;
begin
  if v_user is null or p_share_back is null then
    raise exception 'Sign in and choose whether to share back' using errcode = '42501';
  end if;
  select * into v_link from public.product_share_links where token = p_token;
  if not found then raise exception 'Shared link unavailable' using errcode = '42501'; end if;
  if v_link.demo_self and v_link.owner_id = v_user then
    update public.received_product_shares
       set demo_share_back = p_share_back
     where token = p_token and recipient_id = v_user
       and demo_share_back is distinct from p_share_back;
    v_context := demo_private.product_share_context(p_token, v_link.offering_slug);
    if v_context is null then raise exception 'Shared link unavailable' using errcode = '42501'; end if;
    return v_context;
  end if;
  if v_link.demo_self or v_link.owner_id = v_user then
    raise exception 'Shared link unavailable' using errcode = '42501';
  end if;
  perform 1 from public.customers where id in (v_user, v_link.owner_id) order by id for update;
  v_context := demo_private.product_share_context(p_token, v_link.offering_slug);
  if v_context is null then raise exception 'Shared link unavailable' using errcode = '42501'; end if;
  insert into public.crew_receiving_preferences(owner_id, recipient_id, scope_key, receiving, share_back)
  values(v_link.owner_id, v_user, v_link.scope_key, coalesce((v_context->>'receiving')::boolean, false), p_share_back)
  on conflict(owner_id, recipient_id, scope_key)
  do update set share_back = excluded.share_back, updated_at = now();
  return demo_private.product_share_context(p_token, v_link.offering_slug);
end;
$$;

create or replace function demo_private.set_saved_product_share_state(p_id uuid, p_state text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_row public.received_product_shares%rowtype;
  v_changed boolean;
begin
  if v_user is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if p_state is null or p_state not in ('viewed', 'declined', 'restore') then
    raise exception 'Invalid share state' using errcode = '22023';
  end if;
  select * into v_row from public.received_product_shares
   where id = p_id and recipient_id = v_user for update;
  if not found then raise exception 'Shared item unavailable' using errcode = '42501'; end if;
  v_changed := v_row.viewed_at is null
            or (p_state = 'declined' and v_row.declined_at is null)
            or (p_state = 'restore' and v_row.declined_at is not null);
  if v_changed then
    update public.received_product_shares
       set viewed_at = coalesce(viewed_at, now()),
           declined_at = case p_state when 'declined' then coalesce(declined_at, now())
                                      when 'restore' then null else declined_at end
     where id = p_id and recipient_id = v_user returning * into v_row;
  end if;
  return jsonb_build_object('id', v_row.id, 'viewedAt', v_row.viewed_at, 'savedAt', v_row.saved_at,
                            'declinedAt', v_row.declined_at, 'changed', v_changed);
end;
$$;

create or replace function demo_private.send_demo_product_share(p_request_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_token uuid;
  v_share uuid;
  v_slug text;
  v_activity jsonb;
  v_personal_demo boolean;
begin
  if v_user is null or p_request_id is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;
  if not coalesce((select preview_entries_enabled and preview_issuer = auth.jwt()->>'iss'
    from demo_private.funding_config where singleton), false)
    or not exists (select 1 from public.wallet_accounts
      where customer_id = v_user and scope = 'demo' and closed_at is null) then
    raise exception 'Demo sharing is unavailable' using errcode = '42501';
  end if;
  perform 1 from public.customers where id = v_user for update;

  -- Replay the saved receipt before choosing another prize, even if its pool
  -- closed since the first response. The UI independently checks availability.
  select s.id into v_share
  from public.received_product_shares s
  join public.product_share_links l on l.token = s.token
  where s.recipient_id = v_user and l.owner_id = v_user
    and l.demo_self and s.demo_request_id = p_request_id;
  if v_share is not null then return v_share; end if;

  v_activity := public.get_account_activity();
  select a->>'slug' into v_slug
  from jsonb_array_elements(public.get_preview_offering_availability()) a
  where (a->>'remaining')::bigint > 0
    and not exists (select 1 from jsonb_array_elements(v_activity) item
      where item->>'slug' = a->>'slug' and item->>'status' in ('prize', 'completion', 'completed'))
  order by (a->>'slug' = 'walmart-100-gift-card') desc,
    (a->>'slug' like '%-gift-card') desc, a->>'slug'
  limit 1;
  if v_slug is null then
    raise exception 'No open demo prize is available to share right now.' using errcode = 'P0001';
  end if;

  -- Entry writers lock the offering too. Recheck after the lock so a concurrent
  -- final entry cannot turn a newly-created demo share into a closed-pool link.
  perform 1 from demo_private.preview_entry_offerings where slug = v_slug for update;
  if not exists (select 1 from jsonb_array_elements(public.get_preview_offering_availability()) a
    where a->>'slug' = v_slug and (a->>'remaining')::bigint > 0) then
    raise exception 'That demo prize just closed. Please try again.' using errcode = 'P0001';
  end if;

  insert into public.product_share_links(owner_id, offering_slug, scope_key, demo_self)
    values (v_user, v_slug, 'demo-self', true)
    on conflict (owner_id, offering_slug, scope_key) do update set demo_self = true
    returning token into v_token;
  select exists (select 1 from demo_private.personal_demos where subject = v_user) into v_personal_demo;
  insert into public.received_product_shares(token, recipient_id, demo_request_id)
    values (v_token, v_user, p_request_id)
    on conflict (token, recipient_id) do update set created_at = clock_timestamp(),
      demo_receiving = case when v_personal_demo then received_product_shares.demo_receiving else true end,
      demo_share_back = case when v_personal_demo then received_product_shares.demo_share_back else false end,
      demo_request_id = p_request_id
    returning id into v_share;
  delete from public.customer_notification_reads
    where customer_id = v_user and notification_id = 'shared-' || v_share::text;
  return v_share;
end;
$$;
