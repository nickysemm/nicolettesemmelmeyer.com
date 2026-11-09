-- Apply after portal-schema.sql. Keep this source outside the published directory.
alter table public.portal_projects
  add column deposit_invoice_url text,
  add column balance_invoice_url text,
  add constraint portal_deposit_stripe_invoice check (
    deposit_invoice_url is null or (
      char_length(deposit_invoice_url) <= 2048 and deposit_invoice_url ~
        '^https://(invoice[.]stripe[.]com/i/|pay[.]stripe[.]com/invoice/)[A-Za-z0-9_-]+/[A-Za-z0-9_-]+([?][-A-Za-z0-9._~%=&+]*)?$'
    )
  ),
  add constraint portal_balance_stripe_invoice check (
    balance_invoice_url is null or (
      char_length(balance_invoice_url) <= 2048 and balance_invoice_url ~
        '^https://(invoice[.]stripe[.]com/i/|pay[.]stripe[.]com/invoice/)[A-Za-z0-9_-]+/[A-Za-z0-9_-]+([?][-A-Za-z0-9._~%=&+]*)?$'
    )
  ),
  add constraint portal_distinct_invoice_links check (deposit_invoice_url <> balance_invoice_url);

-- The existing SELECT and UPDATE policies protect the added invoice columns.
-- Tighten only new storage writes; older filenames remain readable.
alter policy "Members upload only into their project" on storage.objects
  with check (
    bucket_id = 'client-projects'
    and array_length(storage.foldername(name),1) = 2
    and (storage.foldername(name))[2] in ('uploads','review','final')
    and char_length(storage.filename(name)) <= 158
    and storage.filename(name) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}--[-A-Za-z0-9._ ]{0,117}[.](jpe?g|png|webp|gif|heic|heif|tiff?|pdf|txt|csv|zip|ai|eps|psd|docx?|xlsx?|pptx?)$'
    and ((storage.foldername(name))[2] = 'uploads' or (select portal_private.is_admin()))
    and exists (
      select 1 from public.portal_projects p
      where p.id::text = (storage.foldername(name))[1] and p.status = 'active'
    )
  );
