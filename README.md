# Growfolio 2.0

Growfolio is a ₹0-first Indian-equity portfolio analytics and research application. The investor supplies only **Company Name + Quantity + Average Buy Price**. Market facts are retrieved through provider adapters; calculations are deterministic; Gemini is optional and explanatory. Missing financial data is displayed as unavailable rather than fabricated.

## Architecture

`Excel/manual input -> validation -> company resolution -> cache/provider layer -> free structured source -> optional grounded AI fallback -> normalized provenance -> deterministic calculation engine -> database -> dashboard -> AI interpretation -> audit log`

The original cream/purple/gold Growfolio identity, Overview/Holdings/Ratings/Methodology navigation, research buckets, and transparent research classification are retained. CSV-first browser logic and mandatory ₹99 gating were removed.

## Local setup

1. Install Node.js 20+.
2. Run `npm install`.
3. Copy `.env.example` to `.env.local` and configure integrations you want.
4. Run `npm run dev` and open `http://localhost:3000`.
5. Tests: `npm test`.
6. Production build: `npm run build`; production start: `npm start`.

If Supabase is not configured, the current repository intentionally uses a **process-local demo store** so UI and calculation work can be developed without pretending production authentication exists. Production persistence/auth should use the included migration and Supabase variables.

## Environment variables

See `.env.example`. `GEMINI_API_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are server-side only and must never be prefixed with `NEXT_PUBLIC_`. Public Supabase URL/anon key are safe browser configuration; authorization is enforced with RLS.

## Database and authentication

Create a Supabase project and run `supabase/migrations/001_growfolio.sql`. It creates profiles, portfolios, holdings, shared companies/cache/history/fundamentals/news, AI cache, Excel imports and append-oriented audit logs, indexes, and RLS policies. Enable email/password auth and configure your reset redirect URL. USER data is portfolio-scoped; global audit visibility is ADMIN-only by policy.

## Data sources and fallback

`FreeMarketProvider` currently uses Yahoo Finance's public web endpoints as a **best-effort, unofficial free source** for company search, latest-available quote metadata and one-year adjusted/closing history. These endpoints can be rate-limited or change, so they are not described as live or guaranteed. The provider interface isolates this dependency so an authorized/licensed provider can be added without changing the dashboard or calculation engine.

Fundamentals deliberately remain unavailable when a reliable structured source is not configured. `Gemini` is server-side and is used for analysis/chat. The code does **not** use Gemini model memory to manufacture fundamentals. Search-grounded fundamentals are left behind the provider boundary until a supported grounding API is configured; until then, the safe result is `Data unavailable`.

Recommended cache TTL policy for the Supabase cache tables: company identity 30–90 days; sector/industry 30 days; fundamentals 1–7 days; historical prices 1 day with incremental updates; NIFTY history shared daily; news 1–6 hours; AI analysis keyed by underlying-data hash; current/latest price 2–15 minutes depending on provider terms.

## Financial calculations

Implemented in `lib/calculations.ts`: invested amount, market value, unrealized P&L, P&L %, daily returns, 1Y market return, actual-date historical CAGR, annualized sample-standard-deviation volatility, date-aligned NIFTY beta with minimum overlap, maximum drawdown, market-value concentration/HHI, weighted portfolio beta, and synchronized-return portfolio volatility. Missing inputs return `null`, not zero.

The research score in `lib/scoring.ts` uses available Financial Quality, Growth, Valuation, Balance Sheet and Risk components. Missing components are not silently scored as zero; insufficient coverage yields an incomplete score. A–E are research grades, not buy/sell labels.

## Excel

Download `/api/portfolio/template` for `Growfolio_Portfolio_Template.xlsx`. Only `Company Name`, `Quantity`, and `Average Buy Price` are required. `.xlsx` uploads are size/row limited, parsed as data, and macros are not accepted. Import preview shows resolution status before confirmation. Valid rows can proceed independently of invalid rows.

Portfolio export is `/api/portfolio/export`. Admin audit export is `/api/audit/export` and produces `Growfolio_Audit_Log_YYYY-MM-DD.xlsx`.

## Gemini

Set `GEMINI_API_KEY` and optionally `GEMINI_MODEL`. AI receives structured portfolio data after deterministic calculations. The system instruction forbids invented numerical financial claims and forbids changing calculated values. Without Gemini, the core portfolio remains usable and AI surfaces report that the integration is unavailable.

## Deployment

Vercel + Supabase is the simplest free-tier-compatible deployment: import the repository into Vercel, add environment variables, run the SQL migration in Supabase, configure Auth redirect URLs, then deploy. Do not deploy production with the process-local demo store. HTTPS is provided by the hosting platform.

## Known limitations

- Yahoo public endpoints are unofficial/best-effort and may fail or be delayed.
- Search-grounded Gemini financial fallback is intentionally not faked; it requires a supported grounding integration before use.
- The current UI exposes core overview/import/analytics/AI flows; production Supabase auth wiring, persisted cache repository adapters, detailed news ingestion, stock-detail charts, and a dedicated Excel error-workbook download should be completed before a regulated/production launch.
- No payment is required. The old ₹99 core gating has been removed.

## Security

Secrets are server-side environment variables. Inputs use schema validation. Excel uploads are `.xlsx` only, size/row bounded, and formulas/macros are not executed. Production database authorization is RLS-based. Audit records exclude passwords/tokens/secrets. Expensive AI/provider endpoints should additionally be protected with deployment-level/user rate limiting before public launch.


## Production integration
Supabase Auth/database persistence and Render Blueprint configuration are included. See `DEPLOYMENT.md` for the exact Supabase, Gemini, GitHub and Render setup sequence. When Supabase variables are configured, protected pages require a real authenticated session and portfolio records are user-scoped. When Supabase is intentionally absent, a process-local demo fallback remains available for development only.
