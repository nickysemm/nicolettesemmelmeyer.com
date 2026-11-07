create schema if not exists portal_private;
revoke all on schema portal_private from public, anon;
grant usage on schema portal_private to authenticated;

create table portal_private.administrators (
  email text primary key check (email = lower(email))
);
alter table portal_private.administrators enable row level security;
revoke all on portal_private.administrators from public, anon, authenticated;
insert into portal_private.administrators(email) values ('hello@nicolettesemmelmeyer.com');

create function portal_private.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and exists (
    select 1 from portal_private.administrators
    where email = lower(auth.jwt()->>'email')
  );
$$;
revoke all on function portal_private.is_admin() from public, anon;
grant execute on function portal_private.is_admin() to authenticated;

create function public.portal_is_admin() returns boolean
language sql stable security invoker set search_path = '' as $$
  select portal_private.is_admin();
$$;
revoke all on function public.portal_is_admin() from public, anon;
grant execute on function public.portal_is_admin() to authenticated;

create table public.portal_projects (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 120),
  client_name text not null check (char_length(client_name) between 1 and 120),
  client_email text not null check (client_email = lower(client_email) and char_length(client_email) between 3 and 254 and position('@' in client_email)>1),
  status text not null default 'active' check (status in ('active','archived')),
  created_at timestamptz not null default now()
);
create index portal_projects_client_access on public.portal_projects(client_email, status);
alter table public.portal_projects enable row level security;
revoke all on public.portal_projects from public, anon, authenticated;
grant select, insert, update on public.portal_projects to authenticated;
grant all on public.portal_projects to service_role;
create policy "Project members read active projects" on public.portal_projects
  for select to authenticated using (
    (select portal_private.is_admin()) or
    ((select auth.uid()) is not null and status='active'
      and client_email=lower((select auth.jwt()->>'email'))
      and coalesce((select auth.jwt()->>'is_anonymous'),'false')='false')
  );
create policy "Only studio administrators create projects" on public.portal_projects
  for insert to authenticated with check ((select portal_private.is_admin()));
create policy "Only studio administrators edit projects" on public.portal_projects
  for update to authenticated using ((select portal_private.is_admin()))
  with check ((select portal_private.is_admin()));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('client-projects','client-projects',false,52428800,
  array['image/jpeg','image/png','image/webp','image/gif','image/heic','image/heif','image/tiff','application/pdf','text/plain','text/csv','application/zip','application/x-zip-compressed','application/postscript','application/illustrator','application/vnd.adobe.illustrator','image/vnd.adobe.photoshop','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','application/vnd.openxmlformats-officedocument.presentationml.presentation','application/msword','application/vnd.ms-excel','application/vnd.ms-powerpoint','application/octet-stream']);

create policy "Project members download their files" on storage.objects
  for select to authenticated using (
    bucket_id='client-projects' and exists (
      select 1 from public.portal_projects p where p.id::text=(storage.foldername(name))[1]
    )
  );
create policy "Members upload only into their project" on storage.objects
  for insert to authenticated with check (
    bucket_id='client-projects'
    and array_length(storage.foldername(name),1)=2
    and (storage.foldername(name))[2] in ('uploads','review','final')
    and ((storage.foldername(name))[2]='uploads' or (select portal_private.is_admin()))
    and exists (select 1 from public.portal_projects p where p.id::text=(storage.foldername(name))[1])
  );
create policy "Only studio administrators remove project files" on storage.objects
  for delete to authenticated using (bucket_id='client-projects' and (select portal_private.is_admin()));
