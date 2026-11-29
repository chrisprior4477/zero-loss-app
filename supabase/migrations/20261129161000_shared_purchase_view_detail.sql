begin;
set local lock_timeout = '5s';
alter table demo_private.personal_demo_view drop constraint personal_demo_view_detail_check,
  add constraint personal_demo_view_detail_check check (
    length(detail) <= 150 or (
      surface = 'page' and destination like '/account/purchase-options/%'
      and left(detail, 4) = 'pc1:' and length(detail) <= 1048576
    )
  );
commit;
