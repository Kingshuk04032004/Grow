-- Run ONCE in the Supabase SQL Editor if you already ran the original database.sql.
-- (New installs: database.sql already contains this.)

-- 1) One holding per company per portfolio. If this fails with "could not create unique index",
--    you already have duplicates. Find them with the query below, delete the extras in the Table Editor, then re-run.
--    select portfolio_id, company_id, count(*) from public.holdings where company_id is not null group by 1,2 having count(*)>1;
create unique index if not exists holdings_one_per_company
  on public.holdings (portfolio_id, company_id) where company_id is not null;

-- 2) Nothing else is needed in SQL for the fixes:
--    * companies and audit_logs are written by the server with SUPABASE_SERVICE_ROLE_KEY (which bypasses RLS).
--      The original code wrote them with the user's token, which RLS correctly rejects.
--    * Make sure SUPABASE_SERVICE_ROLE_KEY is set in Render and in .env.
