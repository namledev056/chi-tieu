-- Chi tiêu: household sharing schema for Supabase.
-- Run in the Supabase dashboard: SQL Editor → New query → paste this file → Run.
-- Safe to re-run: every statement is idempotent. Also run it again after updating the app.
-- Needs Authentication → Sign In / Providers → "Allow anonymous sign-ins" turned on: the app has
-- no sign-in screen, each device joins as an anonymous user.

create extension if not exists pgcrypto;

-- A household is a group of people (e.g. a couple) who share one set of expense data.
create table if not exists public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null default '',
  created_by uuid not null references auth.users on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.household_members (
  household_id uuid not null references public.households on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  email text not null default '',
  joined_at timestamptz not null default now(),
  primary key (household_id, user_id)
);
-- The name each person picks (e.g. "Chồng", "Vợ"), shown on the transactions they add.
alter table public.household_members add column if not exists name text not null default '';
create index if not exists household_members_user on public.household_members (user_id);

-- One-time invite codes, valid for 7 days. Only reachable through the functions below.
create table if not exists public.household_invites (
  code text primary key,
  household_id uuid not null references public.households on delete cascade,
  created_by uuid not null references auth.users on delete cascade,
  expires_at timestamptz not null default now() + interval '7 days'
);

-- Every synced row (transaction, category, budget, debt, debt plan month, savings goal or goal entry) as JSON. `rev` grows on every write so a
-- device can ask for "everything after the last rev I saw". `updated_at` is the client's clock
-- and decides which edit wins when two people change the same row.
create sequence if not exists public.sync_rev;
create table if not exists public.sync_items (
  household_id uuid not null references public.households on delete cascade,
  kind text not null,
  id text not null,
  data jsonb,
  deleted boolean not null default false,
  updated_at bigint not null,
  updated_by uuid references auth.users on delete set null,
  rev bigint not null default nextval('public.sync_rev'),
  primary key (household_id, kind, id)
);
create index if not exists sync_items_rev on public.sync_items (household_id, rev);
-- Kinds of rows. Replaced on every run so a database created by an older version accepts new kinds.
alter table public.sync_items drop constraint if exists sync_items_kind_check;
alter table public.sync_items add constraint sync_items_kind_check
  check (kind in ('tx', 'cat', 'budget', 'debt', 'debtPlan', 'goal', 'goalEntry'));

create or replace function public.is_member(hid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from household_members where household_id = hid and user_id = auth.uid());
$$;

alter table public.households enable row level security;
alter table public.household_members enable row level security;
alter table public.household_invites enable row level security;
alter table public.sync_items enable row level security;

-- New Supabase projects don't grant table access to API roles by default. Signed-in users
-- (anonymous ones included) may read; RLS below limits them to their own household's rows.
-- No insert/update/delete grants: every write goes through the functions below.
-- Older projects grant everything by default, so take back what the app never needs.
revoke all on public.households, public.household_members, public.household_invites, public.sync_items
  from anon, authenticated;
grant usage on schema public to authenticated;
grant select on public.households, public.household_members, public.sync_items to authenticated;
grant execute on function public.is_member(uuid) to authenticated;

-- Members can read their household; all writes go through the functions below.
drop policy if exists "members read household" on public.households;
create policy "members read household" on public.households for select using (public.is_member(id));
drop policy if exists "members read members" on public.household_members;
create policy "members read members" on public.household_members for select using (public.is_member(household_id));
drop policy if exists "members read items" on public.sync_items;
create policy "members read items" on public.sync_items for select using (public.is_member(household_id));

-- Earlier versions took different parameters.
drop function if exists public.create_household(text);
drop function if exists public.join_household(text);

create or replace function public.create_household(p_member_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare hid uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  insert into households (created_by) values (auth.uid()) returning id into hid;
  insert into household_members (household_id, user_id, name, email)
    values (hid, auth.uid(), left(coalesce(trim(p_member_name), ''), 40), coalesce(auth.jwt() ->> 'email', ''));
  return hid;
end $$;

create or replace function public.create_invite(p_household uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; -- no 0/O, 1/I
  code text;
begin
  if not is_member(p_household) then raise exception 'not a member'; end if;
  delete from household_invites where expires_at < now();
  loop
    code := '';
    for i in 1..8 loop
      code := code || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    end loop;
    begin
      insert into household_invites (code, household_id, created_by) values (code, p_household, auth.uid());
      return code;
    exception when unique_violation then -- try another code
    end;
  end loop;
end $$;

create or replace function public.join_household(p_code text, p_member_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare hid uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  delete from household_invites
    where code = upper(replace(trim(p_code), '-', '')) and expires_at >= now()
    returning household_id into hid;
  if hid is null then raise exception 'invalid invite'; end if;
  insert into household_members (household_id, user_id, name, email)
    values (hid, auth.uid(), left(coalesce(trim(p_member_name), ''), 40), coalesce(auth.jwt() ->> 'email', ''))
    on conflict (household_id, user_id) do update set name = excluded.name;
  return hid;
end $$;

-- Leave a household. The last member to leave deletes it and all its data.
create or replace function public.leave_household(p_household uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from household_members where household_id = p_household and user_id = auth.uid();
  if not exists (select 1 from household_members where household_id = p_household) then
    delete from households where id = p_household;
  end if;
end $$;

-- Upsert changed rows. p_items: [{kind, id, data, deleted, updated_at}]. A row is only replaced
-- by a change that is at least as new, so an old edit arriving late can't undo a newer one.
create or replace function public.push_items(p_household uuid, p_items jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_member(p_household) then raise exception 'not a member'; end if;
  -- Serialize pushes per household so revs become visible in order and pulls never skip one.
  perform pg_advisory_xact_lock(hashtext(p_household::text));
  insert into sync_items (household_id, kind, id, data, deleted, updated_at, updated_by)
  select p_household, i.kind, i.id, i.data, coalesce(i.deleted, false), i.updated_at, auth.uid()
  from jsonb_to_recordset(p_items) as i(kind text, id text, data jsonb, deleted boolean, updated_at bigint)
  on conflict (household_id, kind, id) do update
    set data = excluded.data,
        deleted = excluded.deleted,
        updated_at = excluded.updated_at,
        updated_by = excluded.updated_by,
        rev = nextval('public.sync_rev')
    where excluded.updated_at >= sync_items.updated_at;
end $$;

revoke all on function public.create_household(text), public.create_invite(uuid), public.join_household(text, text),
  public.leave_household(uuid), public.push_items(uuid, jsonb) from public, anon;
grant execute on function public.create_household(text), public.create_invite(uuid), public.join_household(text, text),
  public.leave_household(uuid), public.push_items(uuid, jsonb) to authenticated;

-- Live updates: the app listens for changes to sync_items and pulls right away.
do $$ begin
  alter publication supabase_realtime add table public.sync_items;
exception when duplicate_object then null;
end $$;
