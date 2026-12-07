-- Dapur Rajawali HR — vendor details v2 (Enterprise / Sdn Bhd / Freelance, SSM expiry, supply categories,
-- payment terms, bank QR), vendor payments, and the cleaned grocery item list (from the Groceries Log). 7 Dec 2026

-- 1. Registration with the new vendor details
create or replace function public.submit_registration(p_name text, p_phone text, p_role text, p_note text, p_vendor jsonb default null)
returns void language plpgsql security definer set search_path = public as $$
declare v jsonb := p_vendor; t text;
begin
  if p_role not in ('staff','head','admin','vendor') then raise exception 'Choose what you are registering as'; end if;
  if coalesce(trim(p_name),'') = '' then raise exception 'Enter your full name'; end if;
  if coalesce(trim(p_phone),'') = '' then raise exception 'Enter your phone number'; end if;
  if p_role = 'vendor' then
    t := coalesce(v->>'type','');
    if t = 'company' then t := 'sdnbhd'; v := v || '{"type":"sdnbhd"}'; end if;
    if t not in ('enterprise','sdnbhd','freelance') then raise exception 'Choose Enterprise, Sdn Bhd or Freelance'; end if;
    if t in ('enterprise','sdnbhd') then
      if coalesce(trim(v->>'bizName'),'') = '' then raise exception 'Enter the business name as registered with SSM'; end if;
      if coalesce(trim(v->>'ssm'),'') !~ '^(\d{12}|[A-Za-z]{1,3}\d{4,8}-[A-Za-z]|\d{12}\s*\([A-Za-z]{1,3}\d{4,8}-[A-Za-z]\))$' then
        raise exception 'Enter a valid SSM registration number, e.g. 202601234567 or AS0522733-H'; end if;
    else
      if coalesce(regexp_replace(v->>'ic','\D','','g'),'') !~ '^\d{12}$' then raise exception 'Enter your 12-digit MyKad number'; end if;
    end if;
    if t = 'enterprise' then
      if coalesce(v->>'ssmExpiry','') !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'Enter the SSM expiry date'; end if;
      if (v->>'ssmExpiry')::date < current_date then raise exception 'Your SSM registration has expired. Renew it first, then register.'; end if;
    end if;
    if jsonb_typeof(v->'cats') <> 'array' or jsonb_array_length(v->'cats') = 0 then raise exception 'Choose at least one thing you supply'; end if;
    if coalesce(trim(v->>'address'),'') = '' then raise exception 'Enter your business address'; end if;
    if coalesce(v->>'terms','') not in ('COD','15','30','45','90') then raise exception 'Choose the payment terms'; end if;
    if coalesce(trim(v->>'bank'),'') = '' or coalesce(trim(v->>'account'),'') = '' then raise exception 'Enter your bank and account number'; end if;
    if coalesce(v->'bankDoc'->>'id','') not like 'reg/' || auth.uid()::text || '/%' then raise exception 'Upload your bank QR or bank statement header'; end if;
  else v := null;
  end if;
  update members set name = upper(trim(p_name)), phone = trim(p_phone), requested_role = p_role, vendor = v,
         note = nullif(trim(p_note),''), registered_at = now()
   where id = auth.uid() and status in ('pending','rejected');
  update members set status = 'pending' where id = auth.uid() and status = 'rejected';
end $$;
revoke all on function public.submit_registration(text,text,text,text,jsonb) from anon;

-- 2. Files: anyone signed in may upload registration documents to reg/<their login id>/…; they and admins can open them
drop policy if exists files_insert on storage.objects;
create policy files_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'files' and (
       public.is_admin()
    or (public.is_approved() and (storage.foldername(name))[1] = public.my_app_uid())
    or ((storage.foldername(name))[1] = 'reg' and (storage.foldername(name))[2] = auth.uid()::text)));
drop policy if exists files_read on storage.objects;
create policy files_read on storage.objects for select to authenticated
  using (bucket_id = 'files' and (
       public.is_admin()
    or (public.is_approved() and (storage.foldername(name))[1] = public.my_app_uid())
    or ((storage.foldername(name))[1] = 'reg' and (storage.foldername(name))[2] = auth.uid()::text)
    or (public.can_order() and public.is_vendor_uid((storage.foldername(name))[1]))
    or (public.is_vendor() and (storage.foldername(name))[1] = 'pay' and (storage.foldername(name))[2] = public.my_app_uid())));

-- 3. Vendors also may not change payment records or payment terms (owner sets them)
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
    if old.data->>'status' in ('cancelled','received') or old.data->'payment'->>'status' = 'paid' then raise exception 'This order is closed' using errcode = '42501'; end if;
    for k in select jsonb_object_keys(new.data) loop
      if k in ('status','supply','acceptedAt','history') then allowed := allowed || jsonb_build_object(k, new.data->k); end if;
    end loop;
    if coalesce(allowed->>'status', old.data->>'status') not in ('accepted','delivered') then allowed := allowed - 'status'; end if;
    new.data := old.data || allowed;
  elsif split_part(new.path,'/',1) = 'vend' and split_part(new.path,'/',3) = '' then
    if tg_op = 'UPDATE' then
      new.data := (new.data - array['active','type','ssm','ic','bizName','terms','loginEmail'])
        || coalesce((select jsonb_object_agg(e.key, e.value) from jsonb_each(old.data) e where e.key in ('active','type','ssm','ic','bizName','terms','loginEmail')), '{}'::jsonb);
    else
      select exists(select 1 from docs where path = new.path) into ex;
      if not ex then new.data := new.data || '{"active": false}'::jsonb; end if;
    end if;
  end if;
  return new;
end $$;

-- 4. Item list: structured, from 1a Ingredients + Groceries Log (last price & date). Keeps items added in the app (ids starting with "c").
update public.docs set data = jsonb_build_object('items',
  '[["i5", "Bawang Besar (Holland)", "kg", 10, 40, "Guni 10kg", "V", 7.29, "kg", "2026-10-22"], ["i6", "Bawang Putih", "kg", 10, 90, "Guni / karton 10kg", "V", 10.0, "kg", "2026-10-22"], ["g1", "Bawang Merah", "kg", 1, 5.52, "", "V", 5.5, "kg", "2026-10-24"], ["i7", "Halia", "kg", 1, 8, "", "V", 10.0, "kg", "2026-10-22"], ["i50", "Lengkuas", "kg", 1, 8, "", "V", 6.0, "kg", "2026-10-22"], ["g2", "Kunyit Hidup", "kg", 1, 10, "", "V", 10.0, "kg", "2026-10-22"], ["i8", "Serai", "ikat", 1, 2, "", "V", 1.99, "ikat", "2026-10-22"], ["i9", "Cili Padi", "kg", 1, 18, "", "V", 18.0, "kg", "2026-10-22"], ["i28", "Cili Merah", "kg", 1, 14, "Untuk sos cili", "V", 10.0, "kg", "2026-10-22"], ["g7", "Cili Hijau", "kg", 1, 8, "", "V", 8.0, "kg", "2026-10-22"], ["i15", "Kobis Bulat", "kg", 1, 4, "", "V", 3.99, "kg", "2026-10-22"], ["g10", "Bunga Kobis", "kg", 1, 6.99, "", "V", 6.99, "kg", "2026-10-22"], ["i26", "Timun", "kg", 1, 4, "", "V", 2.99, "kg", "2026-10-22"], ["i33", "Tomato", "kg", 1, 6, "", "V", 3.99, "kg", "2026-10-22"], ["i34", "Salad (Daun)", "kg", 1, 12, "", "V", 6.5, "kg", "2026-11-01"], ["i37", "Daun Saderi (Batang)", "kg", 1, 14, "", "V", 8.0, "kg", "2026-10-22"], ["i27", "Daun Bawang / Daun Sup", "ikat", 1, 2, "", "V", 1.83, "ikat", "2026-11-09"], ["i25", "Daun Pandan", "ikat", 1, 2, "", "V", 3.0, "ikat", "2026-11-02"], ["g3", "Daun Limau Purut", "ikat", 1, 1.99, "", "V", 1.99, "ikat", "2026-10-22"], ["g6", "Daun Kesum", "ikat", 1, 1.99, "", "V", 1.99, "ikat", "2026-10-22"], ["g8", "Kacang Panjang", "kg", 1, 8, "", "V", 8.0, "kg", "2026-10-22"], ["g13", "Kacang Buncis", "kg", 1, 9, "", "V", 9.0, "kg", "2026-10-22"], ["g9", "Sawi", "kg", 1, 5, "", "V", 5.0, "kg", "2026-10-22"], ["g14", "Sawi Jepun", "kg", 1, 5, "", "V", 5.0, "kg", "2026-10-22"], ["g11", "Lobak Merah", "kg", 1, 4.99, "", "V", 4.99, "kg", "2026-10-22"], ["g12", "Terung", "kg", 1, 6.99, "", "V", 6.99, "kg", "2026-10-22"], ["g45", "Kentang", "kg", 1, 4.99, "", "V", 4.99, "kg", "2026-10-22"], ["i22", "Limau Kasturi", "kg", 1, 8, "", "V", 6.0, "kg", "2026-10-22"], ["g15", "Limau Nipis", "kg", 1, 4.98, "", "V", 4.98, "kg", "2026-10-22"], ["g16", "Nenas", "biji", 1, 4.9, "", "B", 4.9, "biji", "2026-10-22"], ["g17", "Epal Merah", "kg", 1, 8.99, "", "B", 8.99, "kg", "2026-10-22"], ["g20", "Epal Hijau", "kg", 1, 8.99, "", "B", 8.99, "kg", "2026-10-22"], ["g18", "Limau Mandarin", "kg", 1, 5.99, "", "B", 5.99, "kg", "2026-10-22"], ["g19", "Pisang Berangan", "kg", 1, 4.99, "", "B", 4.99, "kg", "2026-10-22"], ["g21", "Jambu Batu", "kg", 1, 9.98, "", "B", 9.98, "kg", "2026-10-22"], ["g22", "Kiwi", "paket", 1, 7.99, "", "B", 7.99, "paket", "2026-10-22"], ["g23", "Anggur Hitam", "kg", 1, 22.9, "", "B", 22.9, "kg", "2026-10-22"], ["g24", "Buah Naga", "biji", 1, 4.99, "", "B", 4.99, "biji", "2026-10-22"], ["g25", "Mangga", "kg", 1, 10.98, "", "B", 10.98, "kg", "2026-10-22"], ["g26", "Betik", "kg", 1, 3.99, "", "B", 3.99, "kg", "2026-10-22"], ["g27", "Belimbing", "kg", 1, 10, "", "B", 10.0, "kg", "2026-10-22"], ["i2", "Ayam (Potong)", "kg", 1, 9.5, "1–1.2kg potong 4; 1.3kg ke atas potong 8", "A", 14.89, "kg", "2026-10-22"], ["i54", "Telur Ayam (Gred B)", "papan", 1, 13.5, "Papan 30 biji", "A", 13.2, "papan", "2026-11-02"], ["i53", "Telur Masin", "papan", 1, 30, "Papan 30 biji", "A", null, null, null], ["g43", "Sosej", "paket", 1, 7.99, "", "A", 7.99, "paket", "2026-10-22"], ["g44", "Nugget Ayam", "paket", 1, 9.99, "", "A", 9.99, "paket", "2026-10-22"], ["g4", "Ikan Bilis", "kg", 1, 25.88, "", "L", 25.88, "paket", "2026-11-14"], ["g41", "Fish Cake", "paket", 1, 4.99, "", "L", 4.99, "paket", "2026-10-22"], ["g42", "Fish Ball", "paket", 1, 4.99, "", "L", 4.99, "paket", "2026-10-22"], ["i1", "Beras", "kg", 10, 30, "Beras tempatan 10kg", "K", 3.42, "kg", "2026-10-27"], ["i12", "Gula", "kg", 10, 28.5, "Ikat 10 × 1kg", "K", 2.85, "paket", "2026-11-14"], ["i49", "Gula Nisan", "kg", 1, 12, "Nisan Terengganu", "K", null, null, null], ["i51", "Gula Melaka", "kg", 1, 10, "", "K", null, null, null], ["i13", "Garam", "kg", 1, 1.5, "", "K", 1.6, "paket", "2026-11-14"], ["i38", "Tepung Beras", "paket", 1, 2, "500g", "K", 5.2, "paket", "2026-11-04"], ["g33", "Tepung Gandum", "paket", 1, 2.99, "1kg", "K", 2.99, "paket", "2026-10-22"], ["g34", "Tepung Jagung", "paket", 1, 3.99, "", "K", 3.99, "paket", "2026-10-22"], ["g35", "Tepung Ubi", "paket", 1, 4.99, "", "K", 4.99, "paket", "2026-10-22"], ["i14", "Minyak Masak", "kg", 17, 108.8, "Tin 17kg", "K", 6.9, "botol", "2026-10-22"], ["g38", "Mee Kuning", "paket", 1, 2.99, "", "K", 2.99, "paket", "2026-10-22"], ["g39", "Kuey Teow", "paket", 1, 2.99, "", "K", 2.99, "paket", "2026-10-22"], ["g40", "Bihun", "paket", 1, 3.99, "", "K", 3.99, "paket", "2026-10-22"], ["g37", "Roti", "paket", 1, 3.99, "", "K", 3.99, "paket", "2026-10-22"], ["i29", "Tempe", "keping", 10, 6, "Tempe keping", "K", 1.4, "paket", "2026-11-12"], ["i30", "Tauhu (Taukua)", "paket", 1, 2.5, "", "K", 2.29, "paket", "2026-11-14"], ["i4", "Kerisik", "kg", 1, 22, "", "K", null, null, null], ["i35", "Bawang Goreng", "paket", 1, 12, "500g", "K", null, null, null], ["i10", "Serbuk Kari", "paket", 1, 5.5, "250g", "R", 3.29, "paket", "2026-10-27"], ["i11", "Belacan", "kg", 1, 20, "", "R", null, null, null], ["i32", "Rempah Kerutuk", "paket", 1, 6, "250g", "R", null, null, null], ["i43", "Rempah 4 Sekawan", "paket", 1, 6, "250g", "R", null, null, null], ["i44", "Jintan Putih", "paket", 1, 6, "250g", "R", 4.99, "paket", "2026-10-22"], ["i45", "Jintan Manis", "paket", 1, 5, "250g", "R", 3.99, "paket", "2026-10-22"], ["i46", "Ketumbar (Biji / Serbuk)", "paket", 1, 4, "250g", "R", 3.99, "paket", "2026-10-22"], ["i47", "Serbuk Lada Putih", "paket", 1, 6, "100g", "R", 4.99, "paket", "2026-10-22"], ["g31", "Serbuk Lada Hitam", "paket", 1, 4.99, "", "R", 4.99, "paket", "2026-10-22"], ["g30", "Serbuk Kunyit", "paket", 1, 2.49, "", "R", 2.49, "paket", "2026-10-22"], ["g32", "Serbuk Cili", "paket", 1, 4.99, "", "R", 4.99, "paket", "2026-10-22"], ["x1", "Kulit Kayu Manis", "paket", 1, 6.41, "", "R", 6.41, "paket", "2026-10-27"], ["i52", "Asam Keping", "paket", 1, 5, "250g", "R", null, null, null], ["i40", "Kapur Makan", "paket", 1, 1.5, "", "R", 1.5, "paket", "2026-10-27"], ["i41", "Kicap Pekat (Lee Kum Kee)", "botol", 1, 34.2, "Botol 1.9L", "R", null, null, null], ["g5", "Kicap Manis", "botol", 1, 4.29, "", "R", 10.9, "botol", "2026-11-14"], ["i48", "Sos Tiram", "botol", 1, 4.79, "", "R", 4.79, "botol", "2026-10-22"], ["g28", "Sos Cili", "botol", 1, 3.89, "", "R", 3.89, "botol", "2026-10-22"], ["g29", "Sos Tomato", "botol", 1, 3.39, "", "R", 3.39, "botol", "2026-10-22"], ["i39", "Cuka", "botol", 1, 3.5, "1L", "R", 3.7, "botol", "2026-11-14"], ["i42", "Minyak Bijan", "botol", 1, 10, "207ml", "R", null, null, null], ["i3", "Santan Segar", "kg", 1, 9, "", "S", null, null, null], ["x2", "Santan Kotak", "kotak", 1, 3.49, "", "S", 3.49, "kotak", "2026-10-22"], ["i18", "Susu Pekat Manis", "tin", 1, 3.19, "500g", "S", 3.19, "tin", "2026-10-22"], ["i19", "Susu Sejat (Cair)", "tin", 1, 3.19, "390g", "S", 3.19, "tin", "2026-10-22"], ["g47", "Susu Segar", "botol", 1, 6.99, "", "S", 6.99, "botol", "2026-10-22"], ["g48", "Yogurt", "botol", 1, 4.99, "", "S", 4.99, "botol", "2026-10-22"], ["g36", "Mentega", "paket", 1, 7.99, "", "S", 7.99, "paket", "2026-10-22"], ["i36", "Marjerin", "tin", 1, 7.5, "480g", "S", null, null, null], ["i16", "Serbuk Teh", "paket", 1, 10.8, "", "M", 9.5, "paket", "2026-10-28"], ["i17", "Serbuk Kopi", "paket", 1, 6.99, "", "M", 6.99, "paket", "2026-10-22"], ["i31", "Nescafe Classic", "paket", 1, 53, "500g", "M", 53.0, "paket", "2026-10-28"], ["i20", "Milo", "paket", 1, 9.99, "", "M", 9.99, "paket", "2026-10-22"], ["i21", "Sirap", "botol", 1, 9, "2L", "M", 2.7, "botol", "2026-11-05"], ["x3", "Kordial Oren", "botol", 1, 5.99, "", "M", 5.99, "botol", "2026-10-22"], ["g46", "Jus Oren", "kotak", 1, 4.99, "", "M", 4.99, "kotak", "2026-10-22"], ["x4", "Air Kelapa", "botol", 1, 5.99, "", "M", 5.99, "botol", "2026-10-22"], ["x5", "Air Soda", "botol", 1, 3.99, "", "M", 3.99, "botol", "2026-10-22"], ["i24", "Air Mineral 500ml", "karton", 1, 12, "Karton 24 botol", "M", 5.99, "botol", "2026-10-22"], ["i23", "Ais (Air Batu)", "beg", 1, 3.5, "", "M", 3.5, "beg", "2026-11-02"], ["p1", "Bekas Polistirena / Kotak Makanan", "pek", 1, null, "", "P", null, null, null], ["p2", "Plastik Bungkus Makanan", "pek", 1, null, "", "P", null, null, null], ["p3", "Cawan Plastik + Penutup", "pek", 1, null, "", "P", null, null, null], ["p4", "Straw", "pek", 1, null, "", "P", null, null, null], ["p5", "Beg Plastik (Bawa Pulang)", "pek", 1, null, "", "P", null, null, null], ["p6", "Tisu", "pek", 1, null, "", "P", null, null, null], ["p7", "Sudu & Garpu Pakai Buang", "pek", 1, null, "", "P", null, null, null], ["q1", "Gas Memasak (LPG 14kg)", "tong", 1, null, "", "G", null, null, null], ["c1", "Sabun Pencuci Pinggan", "botol", 1, null, "", "C", null, null, null], ["c2", "Sarung Tangan Plastik", "kotak", 1, null, "", "C", null, null, null], ["c3", "Beg Sampah", "pek", 1, null, "", "C", null, null, null]]'::jsonb || coalesce((select jsonb_agg(e) from jsonb_array_elements(data->'items') e where e->>0 like 'c%'), '[]'::jsonb),
  'version', 2, 'updatedAt', now())
 where path = 'cat/items';
