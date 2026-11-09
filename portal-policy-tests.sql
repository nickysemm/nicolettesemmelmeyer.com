begin;
insert into public.portal_projects(id,title,client_name,client_email,deposit_invoice_url) values
 ('11111111-1111-4111-8111-111111111111','Access test A','Test A','portal-a@example.invalid','https://invoice.stripe.com/i/acct_fixture/test_deposit?s=em'),
 ('22222222-2222-4222-8222-222222222222','Access test B','Test B','portal-b@example.invalid','https://invoice.stripe.com/i/acct_fixture/test_other');
insert into storage.objects(bucket_id,name,metadata) values
 ('client-projects','11111111-1111-4111-8111-111111111111/uploads/test-a.txt','{"size":7}'::jsonb),
 ('client-projects','22222222-2222-4222-8222-222222222222/uploads/test-b.txt','{"size":7}'::jsonb);
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","email":"portal-a@example.invalid","role":"authenticated","is_anonymous":false}',true);
do $$ declare count_rows integer; begin
  if (select count(*) from public.portal_projects)<>1 then raise exception 'Client project isolation failed';end if;
  if (select count(*) from storage.objects where bucket_id='client-projects')<>1 then raise exception 'Client file isolation failed';end if;
  if (select public.portal_is_admin()) then raise exception 'Client gained studio role';end if;
  if (select deposit_invoice_url from public.portal_projects where id='11111111-1111-4111-8111-111111111111') is distinct from 'https://invoice.stripe.com/i/acct_fixture/test_deposit?s=em' then raise exception 'Client cannot see own invoice';end if;
  if exists(select 1 from public.portal_projects where id='22222222-2222-4222-8222-222222222222') then raise exception 'Other client invoice visible';end if;
  update public.portal_projects set deposit_invoice_url=null where id='11111111-1111-4111-8111-111111111111';
  get diagnostics count_rows=row_count;
  if count_rows<>0 then raise exception 'Client edited project';end if;
  begin
    insert into public.portal_projects(title,client_name,client_email) values ('Unauthorized','Test','portal-a@example.invalid');
    raise exception 'Client created project';
  exception when insufficient_privilege then null;end;
  begin
    insert into storage.objects(bucket_id,name) values ('client-projects','22222222-2222-4222-8222-222222222222/uploads/33333333-3333-4333-8333-333333333333--forged.txt');
    raise exception 'Client uploaded to another project';
  exception when insufficient_privilege then null;end;
  begin
    insert into storage.objects(bucket_id,name) values ('client-projects','11111111-1111-4111-8111-111111111111/final/33333333-3333-4333-8333-333333333333--forged.txt');
    raise exception 'Client forged a final deliverable';
  exception when insufficient_privilege then null;end;
  begin
    insert into storage.objects(bucket_id,name) values ('client-projects','11111111-1111-4111-8111-111111111111/uploads/33333333-3333-4333-8333-333333333333--forged.exe');
    raise exception 'Client uploaded an unsupported extension';
  exception when insufficient_privilege then null;end;
  insert into storage.objects(bucket_id,name) values ('client-projects','11111111-1111-4111-8111-111111111111/uploads/33333333-3333-4333-8333-333333333333--allowed.TXT');
end $$;
select set_config('request.jwt.claims','{"sub":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb","email":"portal-b@example.invalid","role":"authenticated"}',true);
do $$ begin
  if (select count(*) from public.portal_projects)<>1 then raise exception 'Second client isolation failed';end if;
  if (select count(*) from storage.objects where bucket_id='client-projects')<>1 then raise exception 'Second client files leaked';end if;
end $$;
select set_config('request.jwt.claims','{"sub":"cccccccc-cccc-4ccc-8ccc-cccccccccccc","email":"hello@nicolettesemmelmeyer.com","role":"authenticated"}',true);
do $$ begin
  if not (select public.portal_is_admin()) then raise exception 'Studio role failed';end if;
  if (select count(*) from public.portal_projects where id in ('11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222'))<>2 then raise exception 'Studio cannot see projects';end if;
  update public.portal_projects set balance_invoice_url='https://invoice.stripe.com/i/acct_fixture/test_balance' where id='11111111-1111-4111-8111-111111111111';
  begin
    update public.portal_projects set balance_invoice_url='https://invoice.stripe.com.example.invalid/i/acct_fixture/forged' where id='11111111-1111-4111-8111-111111111111';
    raise exception 'Forged invoice host accepted';
  exception when check_violation then null;end;
  update public.portal_projects set status='archived' where id='11111111-1111-4111-8111-111111111111';
  begin
    insert into storage.objects(bucket_id,name) values ('client-projects','11111111-1111-4111-8111-111111111111/final/44444444-4444-4444-8444-444444444444--archive.txt');
    raise exception 'Studio uploaded into an archived project';
  exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claims','{"sub":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","email":"portal-a@example.invalid","role":"authenticated"}',true);
do $$ begin
  if exists(select 1 from public.portal_projects) then raise exception 'Archived project still visible';end if;
  if exists(select 1 from storage.objects where bucket_id='client-projects') then raise exception 'Archived project files still visible';end if;
end $$;
reset role;
rollback;
select 'PASS: isolated invoices and files, rejected forged invoice URL and uploads, verified studio access and archive revocation. Test data rolled back.' as result;
