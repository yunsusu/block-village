-- 블록 마을 갤러리 데이터베이스
-- Supabase 대시보드 > SQL Editor 에 이 파일 내용을 통째로 붙여넣고 Run 을 누르세요.
-- 한 사람(설치 하나)당 마을 한 줄, 응원 목록 한 줄씩 저장해요.
-- 누구나 읽을 수 있고, 자기 줄만 만들고 고치고 지울 수 있어요(RLS).

create table if not exists public.villages (
  id uuid primary key references auth.users (id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  constraint villages_data_size check (pg_column_size(data) < 16000)
);

create table if not exists public.cheers (
  id uuid primary key references auth.users (id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  constraint cheers_data_size check (pg_column_size(data) < 32000)
);

alter table public.villages enable row level security;
alter table public.cheers enable row level security;

-- 마을
drop policy if exists "villages: anyone can read" on public.villages;
create policy "villages: anyone can read" on public.villages
  for select to anon, authenticated using (true);
drop policy if exists "villages: add own" on public.villages;
create policy "villages: add own" on public.villages
  for insert to authenticated with check ((select auth.uid()) = id);
drop policy if exists "villages: update own" on public.villages;
create policy "villages: update own" on public.villages
  for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);
drop policy if exists "villages: delete own" on public.villages;
create policy "villages: delete own" on public.villages
  for delete to authenticated using ((select auth.uid()) = id);

-- 응원
drop policy if exists "cheers: anyone can read" on public.cheers;
create policy "cheers: anyone can read" on public.cheers
  for select to anon, authenticated using (true);
drop policy if exists "cheers: add own" on public.cheers;
create policy "cheers: add own" on public.cheers
  for insert to authenticated with check ((select auth.uid()) = id);
drop policy if exists "cheers: update own" on public.cheers;
create policy "cheers: update own" on public.cheers
  for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);
drop policy if exists "cheers: delete own" on public.cheers;
create policy "cheers: delete own" on public.cheers
  for delete to authenticated using ((select auth.uid()) = id);

-- 놀러가기: 각자 "보낸 우편함" 한 줄(선물, 방명록, 여행 간 주민). 받는 마을은 공개된 우편함에서 자기 앞으로 온 것만 골라 읽어요.
-- 처음 설치한 뒤에 이 부분만 다시 실행해도 돼요.
create table if not exists public.visits (
  id uuid primary key references auth.users (id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  constraint visits_data_size check (pg_column_size(data) < 32000)
);
alter table public.visits enable row level security;
drop policy if exists "visits: anyone can read" on public.visits;
create policy "visits: anyone can read" on public.visits
  for select to anon, authenticated using (true);
drop policy if exists "visits: add own" on public.visits;
create policy "visits: add own" on public.visits
  for insert to authenticated with check ((select auth.uid()) = id);
drop policy if exists "visits: update own" on public.visits;
create policy "visits: update own" on public.visits
  for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);
drop policy if exists "visits: delete own" on public.visits;
create policy "visits: delete own" on public.visits
  for delete to authenticated using ((select auth.uid()) = id);
