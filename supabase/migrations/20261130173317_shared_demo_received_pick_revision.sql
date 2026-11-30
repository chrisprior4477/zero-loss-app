-- Received picks are owned by recipient_id. A first share has no previous
-- notification-read row to update, but the recipient's shared screens still need a fresh read.
create function demo_private.mark_received_pick_changed()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  recipient uuid;
  revision text := pg_current_xact_id()::text;
begin
  if tg_op = 'DELETE' then recipient := old.recipient_id; else recipient := new.recipient_id; end if;
  update demo_private.personal_demos set activity_revision = revision
    where subject = recipient and activity_revision is distinct from revision;
  return null;
end $$;
revoke all on function demo_private.mark_received_pick_changed() from public, anon, authenticated, service_role;
create trigger personal_demo_received_pick_changed
  after insert or update or delete on public.received_product_shares
  for each row execute function demo_private.mark_received_pick_changed();
