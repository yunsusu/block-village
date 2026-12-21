-- 테마 공유(0.1.69부터): 마을마다 테마 하나를 올리고, 다른 사람이 둘러보고 가져가요.
-- SQL Editor에 붙여넣고 Run 한 번. 여러 번 실행해도 괜찮아요.
--
-- 관리하는 법
--   부적절한 테마 숨기기: Table Editor → themes → 그 줄의 hidden 체크 (다시 빼면 보여요)
--   아예 지우기: 그 줄 Delete
--   신고 3번이 쌓이면 저절로 hidden이 켜져요. 신고 내역은 theme_reports 표에 있어요.

create table if not exists public.themes (
  id uuid primary key references auth.users (id) on delete cascade,   -- 마을(설치) 하나에 테마 하나
  name text not null,
  author text not null default '',
  preview jsonb not null default '{}'::jsonb,
  data jsonb not null,
  hidden boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint themes_name_len check (char_length(name) between 1 and 12),
  constraint themes_author_len check (char_length(author) <= 16),
  constraint themes_preview_size check (pg_column_size(preview) < 6000),
  constraint themes_data_size check (pg_column_size(data) < 200000)
);
create table if not exists public.theme_reports (
  theme_id uuid not null references public.themes (id) on delete cascade,
  uid uuid not null,
  created_at timestamptz not null default now(),
  primary key (theme_id, uid)
);
alter table public.themes enable row level security;
alter table public.theme_reports enable row level security;

drop policy if exists "themes: read shown or own" on public.themes;
create policy "themes: read shown or own" on public.themes
  for select to anon, authenticated using (not hidden or id = (select auth.uid()));
drop policy if exists "themes: add own" on public.themes;
create policy "themes: add own" on public.themes
  for insert to authenticated with check (id = (select auth.uid()) and not hidden);
-- 올린 사람은 고칠 수 있지만 숨김(hidden)은 스스로 풀 수 없어요 (아래 트리거가 지켜요)
drop policy if exists "themes: update own" on public.themes;
create policy "themes: update own" on public.themes
  for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));
drop policy if exists "themes: delete own" on public.themes;
create policy "themes: delete own" on public.themes
  for delete to authenticated using (id = (select auth.uid()));

drop policy if exists "theme_reports: add own" on public.theme_reports;
create policy "theme_reports: add own" on public.theme_reports
  for insert to authenticated with check (uid = (select auth.uid()) and theme_id <> (select auth.uid()));

grant select on public.themes to anon, authenticated;
grant insert, update, delete on public.themes to authenticated;
grant insert on public.theme_reports to authenticated;

-- 고친 시각은 서버 시계로, 숨김은 앱에서 풀 수 없게
create or replace function public.bv_theme_guard() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  if tg_op = 'UPDATE' and current_user in ('authenticated', 'anon') then
    new.hidden := old.hidden;
    new.created_at := old.created_at;
  end if;
  return new;
end $$;
drop trigger if exists bv_theme_guard on public.themes;
create trigger bv_theme_guard before insert or update on public.themes for each row execute function public.bv_theme_guard();

-- 신고 3번이면 저절로 숨기기
create or replace function public.bv_theme_report() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.theme_reports where theme_id = new.theme_id) >= 3 then
    update public.themes set hidden = true where id = new.theme_id;
  end if;
  return new;
end $$;
drop trigger if exists bv_theme_report on public.theme_reports;
create trigger bv_theme_report after insert on public.theme_reports for each row execute function public.bv_theme_report();

create index if not exists themes_updated_at on public.themes (updated_at desc);
