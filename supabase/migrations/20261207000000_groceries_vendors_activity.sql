-- Dapur Rajawali HR — vendors, grocery ordering, activity log (7 Dec 2026)

------------------------------------------------------------------
-- 1. Members: vendor accounts and the "can order groceries" switch
------------------------------------------------------------------
alter table public.members add column if not exists vendor jsonb;
alter table public.members add column if not exists can_order boolean not null default false;
alter table public.members drop constraint if exists members_requested_role_check;
alter table public.members add constraint members_requested_role_check check (requested_role in ('staff','head','admin','vendor'));
alter table public.members drop constraint if exists members_role_check;
alter table public.members add constraint members_role_check check (role in ('staff','head','admin','super','vendor'));

create or replace function public.is_vendor() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members where id = auth.uid() and status = 'approved' and role = 'vendor')
$$;
create or replace function public.can_order() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members where id = auth.uid() and status = 'approved' and (role in ('admin','super') or can_order))
$$;
create or replace function public.is_vendor_uid(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members where app_uid = p and role = 'vendor' and status = 'approved')
$$;

-- Registration (adds vendor details). Replaces the 4-argument version.
drop function if exists public.submit_registration(text,text,text,text);
create or replace function public.submit_registration(p_name text, p_phone text, p_role text, p_note text, p_vendor jsonb default null)
returns void language plpgsql security definer set search_path = public as $$
declare v jsonb := p_vendor;
begin
  if p_role not in ('staff','head','admin','vendor') then raise exception 'Choose what you are registering as'; end if;
  if coalesce(trim(p_name),'') = '' then raise exception 'Enter your full name'; end if;
  if coalesce(trim(p_phone),'') = '' then raise exception 'Enter your phone number'; end if;
  if p_role = 'vendor' then
    if v is null or coalesce(v->>'type','') not in ('company','freelance') then raise exception 'Choose company (SSM) or freelance'; end if;
    if v->>'type' = 'company' then
      if coalesce(trim(v->>'bizName'),'') = '' then raise exception 'Enter the business name as registered with SSM'; end if;
      if coalesce(trim(v->>'ssm'),'') !~ '^(\d{12}|[A-Za-z]{1,3}\d{4,8}-[A-Za-z]|\d{12}\s*\([A-Za-z]{1,3}\d{4,8}-[A-Za-z]\))$' then
        raise exception 'Enter a valid SSM registration number, e.g. 202601234567 or AS0522733-H'; end if;
    else
      if coalesce(regexp_replace(v->>'ic','\D','','g'),'') !~ '^\d{12}$' then raise exception 'Enter your 12-digit MyKad number'; end if;
    end if;
    if coalesce(trim(v->>'supplies'),'') = '' then raise exception 'Tell us what you supply'; end if;
  else v := null;
  end if;
  update members set name = upper(trim(p_name)), phone = trim(p_phone), requested_role = p_role, vendor = v,
         note = nullif(trim(p_note),''), registered_at = now()
   where id = auth.uid() and status in ('pending','rejected');
  update members set status = 'pending' where id = auth.uid() and status = 'rejected';
end $$;
revoke all on function public.submit_registration(text,text,text,text,jsonb) from anon;

-- Admin approve / role change (adds vendor role)
create or replace function public.admin_set_member(p_id uuid, p_status text, p_role text, p_app_uid text, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare t members;
begin
  if not public.is_admin() then raise exception 'Only admins can manage users'; end if;
  select * into t from members where id = p_id;
  if not found then raise exception 'User not found'; end if;
  if p_status not in ('pending','approved','rejected','disabled') then raise exception 'Bad status'; end if;
  if p_role not in ('staff','head','admin','super','vendor') then raise exception 'Bad role'; end if;
  if (p_role in ('admin','super') or t.role in ('admin','super')) and not public.is_super() then
    raise exception 'Only a Super Admin can give or change admin access';
  end if;
  if p_id = auth.uid() and (p_status <> 'approved' or p_role <> t.role) then raise exception 'You cannot change your own access'; end if;
  if public.is_seed_super(t.email) and (p_status <> 'approved' or p_role <> 'super') then raise exception 'The owner accounts always stay Super Admin'; end if;
  if coalesce(p_app_uid,'') = '' then p_app_uid := t.app_uid; end if;
  if exists (select 1 from members where app_uid = p_app_uid and id <> p_id) then raise exception 'That staff record is already linked to another login'; end if;
  update members set status = p_status, role = p_role, app_uid = p_app_uid,
         can_order = case when p_role = 'vendor' then false else can_order end,
         admin_note = nullif(trim(p_note),''), decided_at = now(), decided_by = auth.uid()
   where id = p_id;
end $$;

create or replace function public.admin_set_can_order(p_id uuid, p_can boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Only admins can change this'; end if;
  update members set can_order = coalesce(p_can,false) where id = p_id and role in ('staff','head');
end $$;
revoke all on function public.admin_set_can_order(uuid,boolean) from anon;

-- People who can order may see the names of other approved members (to show who ordered); vendors see nothing of members but themselves.

------------------------------------------------------------------
-- 2. Document rules (adds vend/, po/, cat/, log/)
--    vend/<vendor uid>/**  vendor profile, price list   read: admin, orderers, that vendor · write: admin, that vendor
--    po/<id>               grocery orders (data.vendor)  read: admin, orderers, the vendor named in it · write: admin, orderers, that vendor
--    cat/**                item catalogue                read: admin, orderers, vendors · write: admin, orderers
--    log/<id>              activity log (data.by/about)  read: admin, your own, or entries about you · add: your own only
------------------------------------------------------------------
create or replace function public.can_read_doc2(p text, d jsonb) returns boolean
language sql stable security definer set search_path = public as $$
  select case split_part(p,'/',1)
    when 'vend' then public.is_admin() or public.can_order() or (public.is_vendor() and split_part(p,'/',2) = public.my_app_uid())
    when 'po'   then public.is_admin() or public.can_order() or (public.is_vendor() and d->>'vendor' = public.my_app_uid())
    when 'cat'  then public.is_admin() or public.can_order() or public.is_vendor()
    when 'log'  then public.is_admin() or (public.is_approved() and public.my_app_uid() in (d->>'by', d->>'about'))
    else (not public.is_vendor() or split_part(p,'/',1) = 'pub') and public.can_read_doc(p)
  end
$$;
create or replace function public.can_write_doc2(p text, d jsonb) returns boolean
language sql stable security definer set search_path = public as $$
  select case split_part(p,'/',1)
    when 'vend' then public.is_admin() or (public.is_vendor() and split_part(p,'/',2) = public.my_app_uid())
    when 'po'   then public.is_admin() or public.can_order() or (public.is_vendor() and d->>'vendor' = public.my_app_uid())
    when 'cat'  then public.is_admin() or public.can_order()
    when 'log'  then public.is_admin() or (public.is_approved() and d->>'by' = public.my_app_uid())
    else (not public.is_vendor()) and public.can_write_doc(p)
  end
$$;

drop policy if exists docs_select on public.docs;
drop policy if exists docs_insert on public.docs;
drop policy if exists docs_update on public.docs;
drop policy if exists docs_delete on public.docs;
create policy docs_select on public.docs for select to authenticated using (public.can_read_doc2(path, data));
create policy docs_insert on public.docs for insert to authenticated with check (public.can_write_doc2(path, data));
create policy docs_update on public.docs for update to authenticated
  using (public.can_write_doc2(path, data) and (split_part(path,'/',1) <> 'log' or public.is_admin()))
  with check (public.can_write_doc2(path, data));
create policy docs_delete on public.docs for delete to authenticated
  using (case split_part(path,'/',1) when 'log' then public.is_admin() when 'po' then public.is_admin() else public.can_write_doc2(path, data) end);

-- Vendors may only: accept an order, record what they delivered (supply + receipt), and edit their own contact details.
create or replace function public.docs_vendor_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare k text; allowed jsonb := '{}'::jsonb; ex boolean;
begin
  if auth.uid() is null or public.is_admin() or not public.is_vendor() then return new; end if;
  if split_part(new.path,'/',1) = 'po' then
    if tg_op = 'INSERT' then
      select exists(select 1 from docs where path = new.path) into ex;
      if not ex then raise exception 'Vendors cannot create orders' using errcode = '42501'; end if;
      return new;
    end if;
    if old.data->>'status' in ('cancelled','received') then raise exception 'This order is closed' using errcode = '42501'; end if;
    for k in select jsonb_object_keys(new.data) loop
      if k in ('status','supply','acceptedAt','history') then allowed := allowed || jsonb_build_object(k, new.data->k); end if;
    end loop;
    if coalesce(allowed->>'status', old.data->>'status') not in ('accepted','delivered') then allowed := allowed - 'status'; end if;
    new.data := old.data || allowed;
  elsif split_part(new.path,'/',1) = 'vend' and split_part(new.path,'/',3) = '' then
    if tg_op = 'UPDATE' then
      new.data := (new.data - array['active','type','ssm','ic','bizName','email'])
        || coalesce((select jsonb_object_agg(e.key, e.value) from jsonb_each(old.data) e where e.key in ('active','type','ssm','ic','bizName','email')), '{}'::jsonb);
    else
      select exists(select 1 from docs where path = new.path) into ex;
      if not ex then new.data := new.data || '{"active": false}'::jsonb; end if;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists docs_vendor_guard on public.docs;
create trigger docs_vendor_guard before insert or update on public.docs for each row execute function public.docs_vendor_guard();

------------------------------------------------------------------
-- 3. Files: people who can order may open vendors' uploads (delivery receipts)
------------------------------------------------------------------
drop policy if exists files_read on storage.objects;
create policy files_read on storage.objects for select to authenticated
  using (bucket_id = 'files' and (
       public.is_admin()
    or (public.is_approved() and (storage.foldername(name))[1] = public.my_app_uid())
    or (public.can_order() and public.is_vendor_uid((storage.foldername(name))[1]))));

------------------------------------------------------------------
-- 4. Starting item catalogue (from the Price Check page) — only if empty
------------------------------------------------------------------
insert into public.docs(path, data) values ('cat/items', jsonb_build_object('items', '[
 ["i1","Beras (rice)","kg",10,30,"Beras tempatan 10kg","D"],["i2","Ayam (cut)","kg",1,9.5,"Ayam proses, 1-1.2kg (potong 4), 1.3 keatas (potong 8)","F"],
 ["i3","Santan segar","kg",1,9,"","F"],["i4","Kerisik","kg",1,22,"","S"],["i5","Bawang besar","kg",10,40,"Guni 10kg","D"],
 ["i6","Bawang putih","kg",10,90,"Guni/karton 10kg","D"],["i7","Halia","kg",1,8,"","F"],["i8","Serai","kg",1,6,"","F"],
 ["i9","Cili padi","kg",1,18,"","F"],["i10","Serbuk kari","kg",1,22,"","S"],["i11","Belacan","kg",1,20,"","S"],["i12","Gula","kg",10,28.5,"Ikat 10 x 1kg","D"],
 ["i13","Garam","kg",1,1.5,"","D"],["i14","Minyak masak","kg",17,108.8,"Tin 17kg","D"],["i15","Kobis","kg",1,4,"Kobis bulat","F"],
 ["i16","Serbuk teh","kg",1,25,"","M"],["i17","Serbuk kopi","kg",1,30,"","M"],["i18","Susu pekat manis","kg",0.5,4.5,"Tin 500g","M"],
 ["i19","Susu sejat","kg",0.39,3.6,"Tin 390g","M"],["i20","Milo","kg",1.5,38,"Pek 1.5kg","M"],["i21","Sirap","L",2,9,"Botol 2L","M"],
 ["i22","Limau kasturi","kg",1,8,"","F"],["i23","Ais","kg",3,1.5,"Beg ais 3kg","M"],["i24","Air mineral 500ml","pcs",24,12,"Karton 24 botol","M"],
 ["i25","Daun pandan","kg",1,6,"Segar","F"],["i26","Timun","kg",1,4,"","F"],["i27","Daun bawang / daun sup","kg",1,12,"","F"],
 ["i28","Cili merah","kg",1,14,"","F"],["i29","Tempe","pcs",10,6,"Tempe keping","F"],["i30","Tauhu (taukua)","pcs",10,5,"Taukua","F"],
 ["i31","Nescafe (serbuk segera)","kg",0.2,20,"Tin 200g","M"],["i32","Rempah kerutuk","kg",0.25,6,"Paket 250g","S"],["i33","Tomato","kg",1,6,"Segar","F"],
 ["i34","Salad (daun)","kg",1,12,"Segar","F"],["i35","Bawang goreng","kg",0.5,12,"Paket 500g","S"],["i36","Majerin","kg",0.48,7.5,"Tin 480g","D"],
 ["i37","Batang saleri","kg",1,14,"Segar","F"],["i38","Tepung beras","kg",0.5,2,"Paket 500g","D"],["i39","Cuka","L",1,3.5,"Botol 1L","S"],
 ["i40","Kapur masakan","kg",0.1,1.5,"Bekas kecil","S"],["i41","Kicap Lee Kum Kee","L",1.9,34.2,"Botol 1.9L","S"],["i42","Minyak bijan","L",0.21,10,"Botol 207ml","S"],
 ["i43","Rempah 4 sekawan","kg",0.25,6,"Paket 250g","S"],["i44","Jintan putih","kg",0.25,6,"Paket 250g","S"],["i45","Jintan manis","kg",0.25,5,"Paket 250g","S"],
 ["i46","Biji ketumbar","kg",0.25,4,"Paket 250g","S"],["i47","Serbuk lada putih","kg",0.1,6,"Paket 100g","S"],["i48","Sos tiram","kg",2.2,38.8,"Balang 2.2kg","S"],
 ["i49","Gula nisan","kg",1,12,"Nisan Terengganu","D"],["i50","Lengkuas","kg",1,8,"Segar","F"],["i51","Gula melaka","kg",1,10,"","D"],
 ["i52","Asam keping","kg",0.25,5,"Paket 250g","S"],["i53","Telur masin","pcs",30,30,"Papan 30 biji","F"],["i54","Telur ayam","pcs",30,13.5,"Papan 30 biji (Gred B)","F"]
]'::jsonb)) on conflict (path) do nothing;
