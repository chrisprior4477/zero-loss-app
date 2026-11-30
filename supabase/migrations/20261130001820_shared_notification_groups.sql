begin;
set local lock_timeout = '5s';
alter table demo_private.personal_demo_view drop constraint personal_demo_view_detail_check,
  add constraint personal_demo_view_detail_check check (
    length(detail) <= 150 or
    (surface = 'retailers' and split_part(split_part(destination, '?', 1), '#', 1) = '/browse'
      and left(detail, 15) = 'retailers:list:' and length(detail) <= 262144) or
    (surface = 'page' and length(detail) <= 1048576 and (
      (split_part(split_part(destination, '?', 1), '#', 1) = '/account/notifications' and left(detail, 7) = 'groups:') or
      (destination like '/account/purchase-options/%' and left(detail, 4) = 'pc1:') or
      (split_part(split_part(destination, '?', 1), '#', 1) = '/account/wallet' and left(detail, 7) = 'ledger:')
    ))
  );
commit;
