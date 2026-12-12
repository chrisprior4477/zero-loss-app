-- Standalone rollback-only membership checks for the personal-demo RPC.
begin;
create extension if not exists pgtap;
select plan(1);
-- A fresh database starts with the preview disabled. Enable only this transaction.
update demo_private.funding_config set preview_provisioning_enabled=true,
  preview_issuer='https://ocgdfnvvjvutevgqzzgj.supabase.co/auth/v1'
where singleton;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
do $test$
declare
 owner_device text:=encode(sha256(gen_random_uuid()::text::bytea),'hex');
 friend_device text:=encode(sha256(gen_random_uuid()::text::bytea),'hex');
 desktop_device text:=encode(sha256(gen_random_uuid()::text::bytea),'hex');
 link text:=encode(sha256(gen_random_uuid()::text::bytea),'hex');
 a jsonb; b jsonb; c jsonb; pending text; first_notice jsonb; second_notice jsonb; first_visit text; home_membership text; host_scope text; guest_scope text;
begin
 assert not has_function_privilege('anon','public.personal_demo_device(text,text,text,text)','EXECUTE');
 assert not has_function_privilege('authenticated','public.personal_demo_device(text,text,text,text)','EXECUTE');
 a:=public.personal_demo_device(owner_device,'start','',owner_device);
 b:=public.personal_demo_device(friend_device,'start','',friend_device);
 c:=public.personal_demo_device(desktop_device,'start','',desktop_device);
 assert a->>'code'<>b->>'code' and a->>'subject'<>c->>'subject';
 assert public.personal_demo_device(owner_device,'start','',owner_device)->>'subject'=a->>'subject';
 a:=public.personal_demo_device(owner_device,'share',link);
 assert a->>'sharingId' is not null and a->>'sharingId'<>link;
 assert public.personal_demo_device(friend_device,'inspect',link)->>'sharedCode'=a->>'code';
 assert public.personal_demo_device(friend_device,'join',link)->>'subject'=a->>'subject';
 first_visit:=public.personal_demo_device(friend_device,'state')->>'membershipId';
 home_membership:=c->>'membershipId';
 begin perform public.personal_demo_device(friend_device,'revoke'); raise exception 'Guest became an owner';
 exception when insufficient_privilege then null; end;
 perform public.personal_demo_device(desktop_device,'request',a->>'code');
 pending:=public.personal_demo_device(owner_device,'state')->>'pending';
 assert pending is not null;
 begin perform public.personal_demo_device(friend_device,'allow',pending); raise exception 'Guest approved a new owner';
 exception when insufficient_privilege then null; end;
 perform public.personal_demo_device(owner_device,'allow',pending);
 assert public.personal_demo_device(desktop_device,'session')->>'subject'=a->>'subject';
 perform public.personal_demo_device(owner_device,'revoke');
 assert public.personal_demo_device(friend_device,'session')->>'subject'=b->>'subject';
 assert public.personal_demo_device(friend_device,'state')->'notice'->>'kind'='ended';
 assert public.personal_demo_device(desktop_device,'session')->>'subject'=a->>'subject';
 first_notice:=public.personal_demo_device(friend_device,'state')->'notice';
 assert first_notice->>'id' is not null;
 link:=encode(sha256(gen_random_uuid()::text::bytea),'hex');
 c:=public.personal_demo_device(owner_device,'share',link);
 assert c->>'sharingId'<>a->>'sharingId';
 perform public.personal_demo_device(friend_device,'join',link);
 assert public.personal_demo_device(friend_device,'leave',first_visit)->>'membershipChanged'='true';
 assert public.personal_demo_device(friend_device,'state')->>'guest'='true';
 assert public.personal_demo_device(owner_device,'revoke',a->>'sharingId')->>'sharing'='true';
 assert public.personal_demo_device(friend_device,'state')->>'guest'='true';
 assert public.personal_demo_device(owner_device,'revoke',c->>'sharingId')->>'sharing'='false';
 second_notice:=public.personal_demo_device(friend_device,'state')->'notice';
 assert first_notice->>'id'<>second_notice->>'id';
 assert public.personal_demo_device(friend_device,'ack',first_notice::text)->'notice'=second_notice;
 assert public.personal_demo_device(friend_device,'ack',second_notice::text)->'notice'='null'::jsonb;
 update demo_private.personal_demo_devices set notice=second_notice-'id' where device_hash=friend_device;
 assert public.personal_demo_device(friend_device,'ack',(second_notice-'id')::text)->'notice'='null'::jsonb;
 assert public.personal_demo_device(desktop_device,'ack')->'notice'='null'::jsonb;
 -- Model a cancellation still in transit from a previous, completed request.
 pending:=gen_random_uuid()::text;
 c:=public.personal_demo_device(friend_device,'request',a->>'code');
 assert c->>'waitingId'<>pending;
 assert public.personal_demo_device(friend_device,'cancel',pending)->>'waitingId'=c->>'waitingId';
 assert public.personal_demo_device(owner_device,'state')->>'pending'=c->>'waitingId';
 assert public.personal_demo_device(friend_device,'cancel',c->>'waitingId')->>'waiting'='false';
 c:=public.personal_demo_device(desktop_device,'state');
 assert public.personal_demo_device(desktop_device,'home',home_membership)->>'membershipChanged'='true';
 assert public.personal_demo_device(desktop_device,'state')->>'subject'=a->>'subject';
 assert public.personal_demo_device(desktop_device,'home',c->>'membershipId')->>'subject'<>a->>'subject';
 -- Two texts opened by one browser. Only a fresh choice can replace the newer visit.
 c:=public.personal_demo_device(desktop_device,'share',encode(sha256(gen_random_uuid()::text::bytea),'hex'));
 b:=public.personal_demo_device(friend_device,'state');
 link:=encode(sha256(gen_random_uuid()::text::bytea),'hex');
 a:=public.personal_demo_device(owner_device,'share',link);
 first_visit:=b->>'membershipId';
 b:=public.personal_demo_device(friend_device,'join',(c->>'generation') || '|' || first_visit);
 assert b->>'code'=c->>'code';
 b:=public.personal_demo_device(friend_device,'join',link || '|' || first_visit);
 assert b->>'membershipChanged'='true' and b->>'code'=c->>'code' and b->>'sharedCode'=a->>'code';
 b:=public.personal_demo_device(friend_device,'join',link || '|' || (b->>'membershipId'));
 assert b->>'code'=a->>'code' and b->>'guest'='true';
 host_scope:=a->>'sharingScope';
 guest_scope:=b->>'sharingScope';
 assert public.personal_demo_device(friend_device,'forward',guest_scope)->>'generation'=link;
 assert public.personal_demo_device(owner_device,'share',link || '|' || host_scope)->>'generation'=link;
 perform public.personal_demo_device(owner_device,'revoke',a->>'sharingId');
 begin
   perform public.personal_demo_device(owner_device,'share',link || '|' || host_scope);
   raise exception 'Older copy restarted sharing' using errcode='XX000';
 exception when raise_exception then assert sqlerrm like 'Sharing changed.%'; end;
 assert public.personal_demo_device(owner_device,'state')->>'sharing'='false';
 -- A later, intentional copy in this room still works. It starts a fresh link.
 a:=public.personal_demo_device(owner_device,'state');
 c:=public.personal_demo_device(owner_device,'share',encode(sha256(gen_random_uuid()::text::bytea),'hex') || '|' || (a->>'sharingScope'));
 b:=public.personal_demo_device(friend_device,'join',c->>'generation');
 begin
   perform public.personal_demo_device(friend_device,'forward',guest_scope);
   raise exception 'Older guest copy returned the renewed link' using errcode='XX000';
 exception when raise_exception then assert sqlerrm='This sharing link has ended.'; end;
 assert public.personal_demo_device(friend_device,'forward',b->>'sharingScope')->>'generation'=c->>'generation';
 begin
   perform public.personal_demo_device(friend_device,'join',link);
   raise exception 'Old link still works' using errcode='XX000';
 exception when raise_exception then null; end;
end $test$;
reset role;
select ok(current_setting('plpgsql.check_asserts')::boolean, 'Demo device membership and revocation completed with assertions enabled');
select * from finish();
rollback;
