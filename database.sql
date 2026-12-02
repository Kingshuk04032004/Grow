create extension if not exists pgcrypto;
create type public.app_role as enum ('USER','ADMIN');
create table public.profiles(id uuid primary key references auth.users(id) on delete cascade, full_name text, role public.app_role not null default 'USER', created_at timestamptz not null default now());
create table public.portfolios(id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade, name text not null default 'My Portfolio', created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table public.companies(id uuid primary key default gen_random_uuid(), company_name text not null, symbol text not null, exchange text not null check(exchange in ('NSE','BSE')), sector text, industry text, unique(symbol,exchange));
create table public.holdings(id uuid primary key default gen_random_uuid(), portfolio_id uuid not null references public.portfolios(id) on delete cascade, company_id uuid references public.companies(id), company_name_input text not null, quantity numeric not null check(quantity>0), average_buy_price numeric not null check(average_buy_price>0), snapshot jsonb not null default '{}', created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table public.market_data_cache(id uuid primary key default gen_random_uuid(), company_id uuid references public.companies(id), field text not null, value jsonb, source text, source_url text, retrieval_method text not null, status text not null, retrieved_at timestamptz not null default now(), expires_at timestamptz, unique(company_id,field));
create table public.historical_prices(company_id uuid not null references public.companies(id) on delete cascade, price_date date not null, close numeric not null, adjusted_close numeric, source text, retrieved_at timestamptz not null default now(), primary key(company_id,price_date));
create table public.fundamentals_cache(company_id uuid primary key references public.companies(id) on delete cascade, payload jsonb not null default '{}', retrieved_at timestamptz not null default now(), expires_at timestamptz);
create table public.news_cache(id uuid primary key default gen_random_uuid(), company_id uuid references public.companies(id), headline text not null, publisher text, published_at timestamptz, link text, payload jsonb, retrieved_at timestamptz not null default now());
create table public.ai_analysis_cache(id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id), portfolio_id uuid references public.portfolios(id) on delete cascade, data_hash text not null, analysis text not null, created_at timestamptz not null default now());
create table public.excel_imports(id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id), file_name text not null, row_count int, valid_count int, error_count int, created_at timestamptz not null default now());
create table public.audit_logs(id uuid primary key default gen_random_uuid(), created_at timestamptz not null default now(), user_id uuid references auth.users(id), user_name text, email text, action text not null, resource_type text, resource_id text, description text, status text, request_id text, ip inet, user_agent text, metadata jsonb not null default '{}');
create index holdings_portfolio_idx on public.holdings(portfolio_id);create index audit_user_time_idx on public.audit_logs(user_id,created_at desc);create index audit_action_idx on public.audit_logs(action);create index historical_company_date_idx on public.historical_prices(company_id,price_date desc);
alter table public.profiles enable row level security;alter table public.portfolios enable row level security;alter table public.holdings enable row level security;alter table public.audit_logs enable row level security;
create policy "profiles own" on public.profiles for select using(id=auth.uid());
create policy "portfolios own" on public.portfolios for all using(user_id=auth.uid()) with check(user_id=auth.uid());
create policy "holdings own" on public.holdings for all using(exists(select 1 from public.portfolios p where p.id=portfolio_id and p.user_id=auth.uid())) with check(exists(select 1 from public.portfolios p where p.id=portfolio_id and p.user_id=auth.uid()));
create policy "audit own or admin" on public.audit_logs for select using(user_id=auth.uid() or exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='ADMIN'));
revoke update,delete on public.audit_logs from authenticated;grant select,insert on public.audit_logs to authenticated;

-- Create a profile and default portfolio for each new auth user.
create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path=public as $$
begin
  insert into public.profiles(id,full_name) values(new.id,coalesce(new.raw_user_meta_data->>'full_name','')) on conflict do nothing;
  insert into public.portfolios(user_id,name) values(new.id,'My Portfolio');
  return new;
end;$$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute procedure public.handle_new_user();

-- Shared reference/cache tables are readable by authenticated users; writes remain server-side.
alter table public.companies enable row level security;
alter table public.market_data_cache enable row level security;
alter table public.historical_prices enable row level security;
alter table public.fundamentals_cache enable row level security;
alter table public.news_cache enable row level security;
alter table public.ai_analysis_cache enable row level security;
alter table public.excel_imports enable row level security;
create policy "companies authenticated read" on public.companies for select to authenticated using(true);
create policy "market cache authenticated read" on public.market_data_cache for select to authenticated using(true);
create policy "history authenticated read" on public.historical_prices for select to authenticated using(true);
create policy "fundamentals authenticated read" on public.fundamentals_cache for select to authenticated using(true);
create policy "news authenticated read" on public.news_cache for select to authenticated using(true);
create policy "ai own" on public.ai_analysis_cache for select using(user_id=auth.uid());
create policy "imports own" on public.excel_imports for select using(user_id=auth.uid());

-- One holding per company per portfolio.
create unique index if not exists holdings_one_per_company on public.holdings (portfolio_id, company_id) where company_id is not null;

-- Table privileges. Row-level security still decides WHICH rows each user can touch; GRANT only lets the
-- role reach the table at all. Without these, every request fails with: permission denied for table ... (42501)
grant usage on schema public to anon, authenticated, service_role;

grant select, insert, update, delete on public.portfolios, public.holdings to authenticated;
grant select on public.profiles, public.companies, public.market_data_cache, public.historical_prices,
  public.fundamentals_cache, public.news_cache, public.ai_analysis_cache, public.excel_imports, public.audit_logs to authenticated;

-- The server (SUPABASE_SERVICE_ROLE_KEY) writes shared company data, imports and the append-only audit log.
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
