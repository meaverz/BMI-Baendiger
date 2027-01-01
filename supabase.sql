-- Einmal im Supabase "SQL Editor" ausführen.
-- Der Server speichert nur Namen und Prozentwerte, keine Mahlzeiten, kein Gewicht, keine Kalorien.
create table if not exists public.makro_members (
  grp     text not null,
  member  text not null,
  secret  text not null,
  name    text not null,
  days    jsonb not null default '{}',
  updated timestamptz not null default now(),
  primary key (grp, member)
);
-- Kein direkter Zugriff: gelesen und geschrieben wird nur über die Funktionen unten.
alter table public.makro_members enable row level security;
revoke all on public.makro_members from public, anon, authenticated;

create or replace function public.makro_sync(p_group text, p_member text, p_secret text, p_name text, p_days jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  h text := encode(sha256(convert_to(p_secret, 'UTF8')), 'hex');
begin
  if p_group !~ '^[A-Z2-9]{12}$' or p_member !~ '^[A-Za-z0-9_-]{8,64}$' or length(p_secret) < 20
     or length(p_name) not between 1 and 30 or jsonb_typeof(p_days) <> 'object' or length(p_days::text) > 4000
     or p_group is null or p_member is null or p_secret is null or p_name is null or p_days is null then
    raise exception 'ungueltige Daten';
  end if;
  perform pg_advisory_xact_lock(hashtext(p_group));
  if not exists (select 1 from public.makro_members where grp = p_group and member = p_member)
     and (select count(*) from public.makro_members where grp = p_group) >= 30 then
    raise exception 'Gruppe ist voll';
  end if;
  insert into public.makro_members as m (grp, member, secret, name, days)
  values (p_group, p_member, h, p_name, p_days)
  on conflict (grp, member) do update set name = excluded.name, days = excluded.days, updated = now()
    where m.secret = h;
  if not found then raise exception 'kein Zugriff'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('i', member, 'n', name, 'd', days)), '[]')
          from public.makro_members where grp = p_group and member <> p_member);
end $$;

create or replace function public.makro_leave(p_group text, p_member text, p_secret text)
returns void language sql security definer set search_path = '' as $$
  delete from public.makro_members
  where grp = p_group and member = p_member and secret = encode(sha256(convert_to(p_secret, 'UTF8')), 'hex');
$$;

revoke all on function public.makro_sync(text, text, text, text, jsonb), public.makro_leave(text, text, text) from public;
grant execute on function public.makro_sync(text, text, text, text, jsonb), public.makro_leave(text, text, text) to anon, authenticated;
