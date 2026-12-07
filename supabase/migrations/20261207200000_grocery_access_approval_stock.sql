-- Dapur Rajawali HR — grocery access sharing, order approval, stock counts (7 Dec 2026)
-- Access levels (per person, set by the Super Admin in Groceries → Access):
--   view   = see orders, stock, vendors, spending
--   order  = view + count stock + submit orders (they go to the owner for approval first)
--   manage = order + approve orders (sends them to the vendor), vendors, payments, access
-- Super Admins are always "manage". Everyone else (including Admins) has no grocery access unless given.

alter table public.members add column if not exists gro_access text;
alter table public.members drop constraint if exists members_gro_access_check;
alter table public.members add constraint members_gro_access_check check (gro_access is null or gro_access in ('view','order','manage'));
-- people who could already order keep that
update public.members set gro_access = 'order' where can_order and gro_access is null;

create or replace function public.gro_level() returns int
language sql stable security definer set search_path = public as $$
  select coalesce((select case when role = 'super' then 3
                               when gro_access = 'manage' then 3
                               when gro_access = 'order' or can_order then 2
                               when gro_access = 'view' then 1 else 0 end
                     from members where id = auth.uid() and status = 'approved' and role <> 'vendor'), 0)
$$;
create or replace function public.can_order() returns boolean
language sql stable security definer set search_path = public as $$ select public.gro_level() >= 2 $$;
create or replace function public.gro_view() returns boolean
language sql stable security definer set search_path = public as $$ select public.gro_level() >= 1 $$;
create or replace function public.gro_manage() returns boolean
language sql stable security definer set search_path = public as $$ select public.gro_level() >= 3 $$;

create or replace function public.admin_set_gro_access(p_id uuid, p_level text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_super() then raise exception 'Only the Super Admin can share grocery access'; end if;
  if p_level is not null and p_level not in ('view','order','manage') then raise exception 'Unknown access level'; end if;
  update members set gro_access = p_level, can_order = (p_level in ('order','manage'))
   where id = p_id and status = 'approved' and role in ('staff','head','admin');
  if not found then raise exception 'Only approved staff, heads and admins can be given access'; end if;
end $$;
revoke all on function public.admin_set_gro_access(uuid,text) from anon;

-- Who can read / write grocery records
create or replace function public.can_read_doc2(p text, d jsonb) returns boolean
language sql stable security definer set search_path = public as $$
  select case split_part(p,'/',1)
    when 'vend'  then public.gro_view() or (public.is_vendor() and split_part(p,'/',2) = public.my_app_uid())
    when 'po'    then public.gro_view() or (public.is_vendor() and d->>'vendor' = public.my_app_uid() and coalesce(d->>'status','') not in ('review','rejected'))
    when 'cat'   then public.gro_view() or public.is_vendor()
    when 'stock' then public.gro_view()
    when 'log'   then public.is_admin() or (public.is_approved() and public.my_app_uid() in (d->>'by', d->>'about'))
    else (not public.is_vendor() or split_part(p,'/',1) = 'pub') and public.can_read_doc(p)
  end
$$;
create or replace function public.can_write_doc2(p text, d jsonb) returns boolean
language sql stable security definer set search_path = public as $$
  select case split_part(p,'/',1)
    when 'vend'  then public.gro_manage() or (public.is_vendor() and split_part(p,'/',2) = public.my_app_uid())
    when 'po'    then public.can_order() or (public.is_vendor() and d->>'vendor' = public.my_app_uid())
    when 'cat'   then public.can_order()
    when 'stock' then public.can_order()
    when 'log'   then public.is_admin() or (public.is_approved() and d->>'by' = public.my_app_uid())
    else (not public.is_vendor()) and public.can_write_doc(p)
  end
$$;
drop policy if exists docs_delete on public.docs;
create policy docs_delete on public.docs for delete to authenticated
  using (case split_part(path,'/',1) when 'log' then public.is_admin() when 'po' then public.gro_manage() when 'stock' then public.gro_manage() else public.can_write_doc2(path, data) end);

-- Orders from people with "order" access go to the owner for approval; only "manage" can send to the vendor or record payment
create or replace function public.docs_po_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare ex boolean; st text; ost text;
begin
  if split_part(new.path,'/',1) <> 'po' or auth.uid() is null or public.gro_manage() or public.is_vendor() then return new; end if;
  if tg_op = 'INSERT' then
    select exists(select 1 from docs where path = new.path) into ex;
    if not ex then
      new.data := (new.data - array['payment','approval']) || jsonb_build_object('status','review','by', public.my_app_uid());
    end if;
    return new;
  end if;
  ost := old.data->>'status'; st := coalesce(new.data->>'status', ost);
  -- allowed changes for "order" access
  if not ((st = ost)
       or (ost in ('review','rejected') and st in ('review','cancelled'))
       or (ost in ('sent','accepted') and st = 'cancelled')
       or (ost in ('delivered','issue') and st in ('received','issue'))) then
    st := ost;
  end if;
  if ost not in ('review','rejected') then
    -- after approval the ordered items can't be changed by the orderer
    new.data := new.data || jsonb_build_object('lines', old.data->'lines', 'vendor', old.data->'vendor', 'estTotal', old.data->'estTotal', 'deliverOn', old.data->'deliverOn');
  end if;
  new.data := (new.data - array['payment','approval']) || jsonb_build_object('status', st)
              || coalesce((select jsonb_object_agg(e.key, e.value) from jsonb_each(old.data) e where e.key in ('payment','approval')), '{}'::jsonb);
  return new;
end $$;
drop trigger if exists docs_po_guard on public.docs;
create trigger docs_po_guard before insert or update on public.docs for each row execute function public.docs_po_guard();

-- Files: grocery viewers can open vendor receipts and payment slips
drop policy if exists files_read on storage.objects;
create policy files_read on storage.objects for select to authenticated
  using (bucket_id = 'files' and (
       public.is_admin()
    or (public.is_approved() and (storage.foldername(name))[1] = public.my_app_uid())
    or ((storage.foldername(name))[1] = 'reg' and (storage.foldername(name))[2] = auth.uid()::text)
    or (public.gro_view() and (public.is_vendor_uid((storage.foldername(name))[1]) or (storage.foldername(name))[1] = 'pay'))
    or (public.is_vendor() and (storage.foldername(name))[1] = 'pay' and (storage.foldername(name))[2] = public.my_app_uid())));
drop policy if exists files_insert on storage.objects;
create policy files_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'files' and (
       public.is_admin()
    or (public.is_approved() and (storage.foldername(name))[1] = public.my_app_uid())
    or ((storage.foldername(name))[1] = 'reg' and (storage.foldername(name))[2] = auth.uid()::text)
    or (public.gro_manage() and (storage.foldername(name))[1] = 'pay')));

-- Stock: one running sheet; counting frequency starts as daily
insert into public.docs(path, parent, data) values ('stock/current', 'stock', '{"items":{},"freq":"daily"}') on conflict (path) do nothing;
