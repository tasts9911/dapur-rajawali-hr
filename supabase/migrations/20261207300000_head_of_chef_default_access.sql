-- Head of Chef gets "Order & stock" grocery access by default (unless the Super Admin sets another level). 7 Dec 2026
create or replace function public.gro_level() returns int
language sql stable security definer set search_path = public as $$
  select coalesce((select case when m.role = 'super' then 3
                               when m.gro_access = 'manage' then 3
                               when m.gro_access = 'order' or m.can_order then 2
                               when m.gro_access = 'view' then 1
                               when m.gro_access = 'none' then 0
                               when exists (select 1 from docs d where d.path = 'hr/' || m.app_uid and d.data->>'role' ilike 'head of chef'
                                              and coalesce(d.data->>'status','') = 'approved') then 2
                               else 0 end
                     from members m where m.id = auth.uid() and m.status = 'approved' and m.role <> 'vendor'), 0)
$$;

-- "none" lets the Super Admin switch the Head of Chef default off
alter table public.members drop constraint if exists members_gro_access_check;
alter table public.members add constraint members_gro_access_check check (gro_access is null or gro_access in ('view','order','manage','none'));
create or replace function public.admin_set_gro_access(p_id uuid, p_level text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_super() then raise exception 'Only the Super Admin can share grocery access'; end if;
  if p_level is not null and p_level not in ('view','order','manage','none') then raise exception 'Unknown access level'; end if;
  update members set gro_access = p_level, can_order = (p_level in ('order','manage'))
   where id = p_id and status = 'approved' and role in ('staff','head','admin');
  if not found then raise exception 'Only approved staff, heads and admins can be given access'; end if;
end $$;
