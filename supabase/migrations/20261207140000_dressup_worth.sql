-- 宅宴全服身价：单行 JSON，档位占位表。读写走咔账 API（service role），不开放 anon 直写。

create table if not exists public.dressup_worth_state (
  id smallint primary key default 1 check (id = 1),
  worth jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

insert into public.dressup_worth_state (id, worth)
values (1, '{}'::jsonb)
on conflict (id) do nothing;

alter table public.dressup_worth_state enable row level security;

-- 不建 anon 策略：仅 service role / 服务端 API 访问
