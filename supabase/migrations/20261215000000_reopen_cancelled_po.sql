-- Let the person who placed a cancelled grocery order reopen it for owner approval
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
       or (ost = 'cancelled' and st = 'review' and old.data->>'by' = public.my_app_uid())
       or (ost in ('delivered','issue') and st in ('received','issue'))) then
    st := ost;
  end if;
  if ost = 'cancelled' and st = 'review' then
    -- reopened for a fresh owner check: the old approval no longer applies
    new.data := (new.data - array['payment','approval']) || jsonb_build_object('status', st)
                || coalesce((select jsonb_object_agg(e.key, e.value) from jsonb_each(old.data) e where e.key = 'payment'), '{}'::jsonb);
    return new;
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
