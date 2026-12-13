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
