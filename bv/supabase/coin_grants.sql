-- 코인 선물: 대시보드에서 줄을 추가하면 앱이 15분 안에(또는 앱 창을 누를 때) 받아 가요.
-- 이 파일을 SQL Editor에 붙여넣고 Run 한 번. 여러 번 실행해도 괜찮아요.
--
-- 쓰는 법 (Table Editor → coin_grants → Insert row)
--   amount     : 줄 코인 수 (1 ~ 100000)
--   note       : 받는 사람에게 보일 메모 (예: 점검 보상). 비워도 돼요.
--   target     : 비우면 모든 마을. 한 마을만 주려면 그 마을의 '내 마을 번호'(설정 화면)를 넣어요.
--   expires_at : 비우면 끝없이 유효. 이벤트처럼 기한을 두려면 날짜를 넣어요.
--   active     : 체크를 빼면 아직 안 받은 마을에게는 더 이상 안 가요.
-- 한 마을은 같은 줄을 딱 한 번만 받아요(coin_claims에 기록). 모든 마을용 선물은 그 뒤에 새로 시작한 마을에는 안 가요.

create table if not exists public.coin_grants (
  id bigint generated always as identity primary key,
  amount int not null,
  note text not null default '',
  target uuid,
  active boolean not null default true,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  constraint coin_grants_amount check (amount between 1 and 100000),
  constraint coin_grants_note_len check (char_length(note) <= 100)
);
create table if not exists public.coin_claims (
  grant_id bigint not null references public.coin_grants(id) on delete cascade,
  uid uuid not null,
  claimed_at timestamptz not null default now(),
  primary key (grant_id, uid)
);
alter table public.coin_grants enable row level security;
alter table public.coin_claims enable row level security;

drop policy if exists "coin_grants: read mine" on public.coin_grants;
create policy "coin_grants: read mine" on public.coin_grants
  for select to authenticated
  using (active and (target is null or target = auth.uid()) and (expires_at is null or expires_at > now()));

drop policy if exists "coin_claims: read own" on public.coin_claims;
create policy "coin_claims: read own" on public.coin_claims
  for select to authenticated using (uid = auth.uid());

drop policy if exists "coin_claims: claim once" on public.coin_claims;
create policy "coin_claims: claim once" on public.coin_claims
  for insert to authenticated
  with check (uid = auth.uid() and exists (
    select 1 from public.coin_grants g
    where g.id = grant_id and g.active and (g.target is null or g.target = auth.uid())
      and (g.expires_at is null or g.expires_at > now())));

grant select on public.coin_grants to authenticated;
grant select, insert on public.coin_claims to authenticated;
-- coin_grants 쓰기 규칙은 일부러 없어요. 앱(공개 키)으로는 아무도 코인을 만들 수 없고 대시보드에서만 넣을 수 있어요.
-- coin_claims는 고치기·지우기 규칙이 없어서 한 번 받은 기록을 앱이 지워서 또 받을 수 없어요.
