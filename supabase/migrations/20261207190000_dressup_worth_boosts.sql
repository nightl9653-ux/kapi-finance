-- 宅宴砸钱抬档收据（幂等 external_order_id）

create table if not exists public.dressup_worth_boosts (
  id bigserial primary key,
  figure_id text not null,
  from_score smallint not null,
  to_score smallint not null,
  demoted_figure_id text,
  provider text not null default 'trial',
  external_order_id text not null,
  created_at timestamptz not null default now(),
  constraint dressup_worth_boosts_order_unique unique (external_order_id)
);

create index if not exists dressup_worth_boosts_figure_idx
  on public.dressup_worth_boosts (figure_id, created_at desc);

alter table public.dressup_worth_boosts enable row level security;
