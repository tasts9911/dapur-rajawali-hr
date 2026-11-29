-- Dapur Rajawali HR — database, user management, security rules, file storage
-- Safe to run once on a NEW, empty Supabase project.

------------------------------------------------------------------
-- 1. Members (user management)
------------------------------------------------------------------
create table if not exists public.members (
  id             uuid primary key references auth.users(id) on delete cascade,
  email          text not null,
  name           text,
  avatar         text,
  phone          text,
  requested_role text check (requested_role in ('staff','head','admin')),
  role           text not null default 'staff' check (role in ('staff','head','admin','super')),
  status         text not null default 'pending' check (status in ('pending','approved','rejected','disabled')),
  app_uid        text not null unique,
  note           text,
  admin_note     text,
  registered_at  timestamptz,
  notified_at    timestamptz,
  decided_at     timestamptz,
  decided_by     uuid,
  created_at     timestamptz not null default now()
);

-- The two owner accounts are always Super Admin.
create or replace function public.is_seed_super(p_email text) returns boolean
language sql immutable as $$
  select lower(coalesce(p_email,'')) in ('tasts90@gmail.com','dapur.rajawali26@gmail.com')
$$;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare sup boolean := public.is_seed_super(new.email);
        legacy text;
begin
  -- Staff who registered in the old app: link to their existing record by email
  select split_part(d.path,'/',2) into legacy
    from public.docs d
   where d.parent = 'self' and lower(d.data->>'email') = lower(new.email)
     and not exists (select 1 from public.members m where m.app_uid = split_part(d.path,'/',2))
   limit 1;
  insert into public.members (id, email, name, avatar, role, status, app_uid, registered_at, decided_at)
  values (
    new.id, lower(new.email),
    coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name'),
    new.raw_user_meta_data->>'avatar_url',
    case when sup then 'super' else 'staff' end,
    case when sup then 'approved' else 'pending' end,
    coalesce(legacy, 'u_' || replace(new.id::text, '-', '')),
    case when sup then now() end,
    case when sup then now() end
  ) on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- helpers used by every security rule
create or replace function public.is_approved() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members where id = auth.uid() and status = 'approved')
$$;
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members where id = auth.uid() and status = 'approved' and role in ('admin','super'))
$$;
create or replace function public.is_super() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members where id = auth.uid() and status = 'approved' and role = 'super')
$$;
create or replace function public.my_app_uid() returns text
language sql stable security definer set search_path = public as $$
  select app_uid from members where id = auth.uid() and status = 'approved'
$$;

alter table public.members enable row level security;
drop policy if exists members_read on public.members;
create policy members_read on public.members for select to authenticated
  using (id = auth.uid() or public.is_admin());
-- No direct insert/update/delete: changes go through the functions below.

-- New user fills in the registration form
create or replace function public.submit_registration(p_name text, p_phone text, p_role text, p_note text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_role not in ('staff','head','admin') then raise exception 'Choose what you are registering as'; end if;
  if coalesce(trim(p_name),'') = '' then raise exception 'Enter your full name'; end if;
  update members set name = upper(trim(p_name)), phone = trim(p_phone), requested_role = p_role,
         note = nullif(trim(p_note),''), registered_at = now()
   where id = auth.uid() and status in ('pending','rejected');
  update members set status = 'pending' where id = auth.uid() and status = 'rejected';
end $$;

-- Admin approves / rejects / changes role / links to an existing staff record
create or replace function public.admin_set_member(p_id uuid, p_status text, p_role text, p_app_uid text, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare t members;
begin
  if not public.is_admin() then raise exception 'Only admins can manage users'; end if;
  select * into t from members where id = p_id;
  if not found then raise exception 'User not found'; end if;
  if p_status not in ('pending','approved','rejected','disabled') then raise exception 'Bad status'; end if;
  if p_role not in ('staff','head','admin','super') then raise exception 'Bad role'; end if;
  if (p_role in ('admin','super') or t.role in ('admin','super')) and not public.is_super() then
    raise exception 'Only a Super Admin can give or change admin access';
  end if;
  if p_id = auth.uid() and (p_status <> 'approved' or p_role <> t.role) then
    raise exception 'You cannot change your own access';
  end if;
  if public.is_seed_super(t.email) and (p_status <> 'approved' or p_role <> 'super') then
    raise exception 'The owner accounts always stay Super Admin';
  end if;
  if coalesce(p_app_uid,'') = '' then p_app_uid := t.app_uid; end if;
  if exists (select 1 from members where app_uid = p_app_uid and id <> p_id) then
    raise exception 'That staff record is already linked to another login';
  end if;
  update members set status = p_status, role = p_role, app_uid = p_app_uid,
         admin_note = nullif(trim(p_note),''), decided_at = now(), decided_by = auth.uid()
   where id = p_id;
end $$;

revoke all on function public.admin_set_member(uuid,text,text,text,text) from anon;
revoke all on function public.submit_registration(text,text,text,text) from anon;

------------------------------------------------------------------
-- 2. App data: one table of documents addressed by path
--    e.g. pub/settings, cfg/masters, self/<uid>, self/<uid>/att/2026-11, hr/<uid>/pay/<id>
------------------------------------------------------------------
create table if not exists public.docs (
  path       text primary key,
  parent     text not null default '',
  data       jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid
);
create index if not exists docs_parent_idx on public.docs(parent);
alter table public.docs replica identity full;

create or replace function public.docs_touch() returns trigger language plpgsql as $$
begin
  new.parent := case when position('/' in new.path) > 0 then regexp_replace(new.path, '/[^/]*$', '') else '' end;
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end $$;
drop trigger if exists docs_touch on public.docs;
create trigger docs_touch before insert or update on public.docs
  for each row execute function public.docs_touch();

-- Who can see / change what (mirrors the original app's rules):
--   admins: everything
--   approved staff: read pub/*, read+write self/<own uid>/**, read hr/<own uid>/**
create or replace function public.can_read_doc(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or (public.is_approved() and (
           split_part(p,'/',1) = 'pub'
        or (split_part(p,'/',1) in ('self','hr') and split_part(p,'/',2) = public.my_app_uid())))
$$;
create or replace function public.can_write_doc(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or (public.is_approved()
        and split_part(p,'/',1) = 'self' and split_part(p,'/',2) = public.my_app_uid())
$$;

alter table public.docs enable row level security;
drop policy if exists docs_select on public.docs;
drop policy if exists docs_insert on public.docs;
drop policy if exists docs_update on public.docs;
drop policy if exists docs_delete on public.docs;
create policy docs_select on public.docs for select to authenticated using (public.can_read_doc(path));
create policy docs_insert on public.docs for insert to authenticated with check (public.can_write_doc(path));
create policy docs_update on public.docs for update to authenticated using (public.can_write_doc(path)) with check (public.can_write_doc(path));
create policy docs_delete on public.docs for delete to authenticated using (public.can_write_doc(path));

-- Merge fields into a document (creates it if missing). Runs with the caller's rights.
create or replace function public.doc_merge(p_path text, p_patch jsonb) returns void
language plpgsql security invoker set search_path = public as $$
begin
  insert into docs(path, data) values (p_path, p_patch)
  on conflict (path) do update set data = docs.data || excluded.data;
end $$;
revoke all on function public.doc_merge(text,jsonb) from anon;

------------------------------------------------------------------
-- 3. Live updates
------------------------------------------------------------------
do $$ begin
  alter publication supabase_realtime add table public.docs;
exception when others then null; end $$;
do $$ begin
  alter publication supabase_realtime add table public.members;
exception when others then null; end $$;

------------------------------------------------------------------
-- 4. File storage (proofs, receipts, health documents, templates)
--    files/<staff uid>/<file>  — staff see their own folder, admins see all
------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values ('files', 'files', false, 20971520)
on conflict (id) do nothing;

drop policy if exists files_read on storage.objects;
drop policy if exists files_insert on storage.objects;
drop policy if exists files_update on storage.objects;
drop policy if exists files_delete on storage.objects;
create policy files_read on storage.objects for select to authenticated
  using (bucket_id = 'files' and (public.is_admin() or (public.is_approved() and (storage.foldername(name))[1] = public.my_app_uid())));
create policy files_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'files' and (public.is_admin() or (public.is_approved() and (storage.foldername(name))[1] = public.my_app_uid())));
create policy files_update on storage.objects for update to authenticated
  using (bucket_id = 'files' and public.is_admin());
create policy files_delete on storage.objects for delete to authenticated
  using (bucket_id = 'files' and public.is_admin());
