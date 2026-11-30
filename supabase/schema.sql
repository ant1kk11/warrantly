-- Warrantly: таблицы для аккаунтов. Вставьте целиком в Supabase → SQL Editor → Run.

-- Чеки: одна строка — одна покупка. data — сам чек (JSON), deleted — пометка об удалении.
create table if not exists public.items (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null,
  data jsonb not null,
  deleted boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);
create index if not exists items_user_updated on public.items (user_id, updated_at);

-- Профиль: имя, данные для претензий, основная валюта.
create table if not exists public.profiles (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- Время изменения ставит сервер, чтобы устройства не путались из-за разных часов.
create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at := now(); return new; end $$;
drop trigger if exists items_touch on public.items;
create trigger items_touch before insert or update on public.items for each row execute function public.touch_updated_at();
drop trigger if exists profiles_touch on public.profiles;
create trigger profiles_touch before insert or update on public.profiles for each row execute function public.touch_updated_at();

-- Каждый видит и меняет только свои строки.
alter table public.items enable row level security;
alter table public.profiles enable row level security;

drop policy if exists "items_own" on public.items;
create policy "items_own" on public.items for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "profiles_own" on public.profiles;
create policy "profiles_own" on public.profiles for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.items, public.profiles to authenticated;
revoke all on public.items, public.profiles from anon;

-- Удаление своего аккаунта из приложения.
create or replace function public.delete_my_account() returns void
language sql security definer set search_path = public as $$
  delete from auth.users where id = auth.uid();
$$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
