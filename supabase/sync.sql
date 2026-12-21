-- 전송량 줄이기(0.1.64부터): 마을이 바뀐 시각을 서버 시계로 적어요.
-- 앱은 '지난번 이후 바뀐 마을'만 받아 가는데, 사람마다 컴퓨터 시계가 틀려도 꼬이지 않게 해 줘요.
-- SQL Editor에 붙여넣고 Run 한 번. 여러 번 실행해도 괜찮아요.
create or replace function public.bv_touch() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists bv_touch on public.villages;
create trigger bv_touch before insert or update on public.villages for each row execute function public.bv_touch();
drop trigger if exists bv_touch on public.cheers;
create trigger bv_touch before insert or update on public.cheers for each row execute function public.bv_touch();
drop trigger if exists bv_touch on public.visits;
create trigger bv_touch before insert or update on public.visits for each row execute function public.bv_touch();

create index if not exists villages_updated_at on public.villages (updated_at);
create index if not exists cheers_updated_at on public.cheers (updated_at);
create index if not exists visits_updated_at on public.visits (updated_at);
