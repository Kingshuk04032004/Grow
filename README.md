# Growfolio — JavaScript Edition

A compact full-stack Growfolio implementation using **HTML + CSS + browser JavaScript + Node.js/Express**. Supabase provides authentication/PostgreSQL, Gemini provides portfolio explanations, and a provider module retrieves best-effort free market data. Financial mathematics stays deterministic in `finance.js`.

## Files

- `index.html`, `style.css`, `app.js`, `import-utils.js` — browser UI (the only files the server serves, plus the template)
- `server.js` — Express API: authenticated persistence, market retrieval, Gemini, Excel export, audit writes
- `service.js` — resolve -> retrieve -> calculate orchestration (no network/DB imports, unit-tested)
- `finance.js` — deterministic financial calculations
- `resolve.js` — company-name matching that never guesses
- `market-data.js` — free market-data provider boundary (Yahoo public endpoints, cached)
- `database.sql` (new install) / `database_patch.sql` (existing install)
- `Growfolio_Portfolio_Template.xlsx`, `.env.example`, `render.yaml`
- `tests/` — `npm test`

## Setup

1. Create a Supabase project.
2. Run `database.sql` in Supabase SQL Editor.
3. Enable Email authentication and set Site URL to `http://localhost:3000` for local development.
4. Copy `.env.example` to `.env` and fill in Supabase/Gemini values.
5. If you already ran an older `database.sql`, also run `database_patch.sql`.
6. Run `npm install` then `npm start`.
7. Open `http://localhost:3000`.

## Environment

`SUPABASE_URL` and `SUPABASE_ANON_KEY` identify your Supabase project. `SUPABASE_SERVICE_ROLE_KEY` is server-only and must never be placed in frontend files. `GEMINI_API_KEY` is also server-only.

## GitHub

Create an empty private repository, then from this folder run:

    git init
    git add .
    git commit -m "Growfolio JavaScript"
    git branch -M main
    git remote add origin YOUR_GITHUB_URL
    git push -u origin main

`.env` and `node_modules` are ignored.

## Render

Create a Render Web Service from the GitHub repository, or use `render.yaml`. Build command: `npm install`. Start command: `npm start`. Add the Supabase and Gemini environment variables in Render. After deployment, set the Supabase Auth Site URL to the final `https://...onrender.com` URL and add it to allowed redirect URLs.

## Data integrity

Yahoo Finance public web endpoints are used as an unofficial best-effort free provider and require no key. They are not guaranteed infrastructure. The provider is isolated in `market-data.js` so it can be replaced later. Missing data is returned as unavailable. Gemini is never used as the authority for portfolio mathematics or historical price series.

## Pages 1 and 2: what was fixed

Security
- The server used `express.static(".")`, which served `server.js`, `package.json`, `database.sql` and any local `.env` to the public. It now serves an explicit allow-list only.
- Holdings were saved from browser-supplied prices and P&L. The browser now sends only company, quantity, average buy price (and the symbol the user picked); the server retrieves and calculates everything.
- Every company name, symbol and error message was inserted with `innerHTML` unescaped (stored XSS via a spreadsheet). All output is now escaped.
- The Gemini key moved from the URL to a header; the AI endpoint reads the portfolio from the database instead of trusting the browser.

Things that could not work
- Add Holding failed under row-level security: `companies` and `audit_logs` have no user write policy. They are now written with `SUPABASE_SERVICE_ROLE_KEY` on the server (audit entries now include name, email, request id, IP, user agent).
- Behind Render's proxy every user shared one rate-limit bucket (`trust proxy` was missing).
- On phones the navigation was hidden, so Overview/Holdings/Methodology could not be reached. It is now a bottom tab bar.
- Opening Overview/Holdings while logged out showed empty pages with errors; they now go to login.

Wrong numbers
- A holding without a price counted as zero value, so totals showed a fake loss. Totals now use priced holdings only, say so, and show "Data unavailable" instead of 0.
- Unavailable P&L was coloured as a gain.
- One failing feed (for example NIFTY) rejected the whole holding. Now only the metrics that feed needs become unavailable.
- Beta aligned returns across missing days incorrectly and needed only 30 points; it now aligns prices by trading date and needs 60. Volatility needs 30 returns, CAGR needs 6 months. Dates use exchange-local time, not UTC.
- Previous close was wrong (`chartPreviousClose` of a 5-day range). It is now the prior session close.
- Prices were frozen at the time of saving. There are now Refresh (row and all), a stale-data flag after 24 h, and P&L is recomputed from your quantity and average price.

Behaviour
- Ambiguous company names (for example "Tata") were silently picked or dead-ended. The user now chooses from the matches, for both manual entry and Excel import.
- Import: real spreadsheet row numbers, tolerant column detection, whole-share and duplicate checks, per-row company preview, already-in-portfolio detection, no double import, and `Growfolio_Import_Errors.xlsx` for rejected rows.
- Added Edit quantity / average buy price (with before/after audit), duplicate prevention (unique index), today's change, portfolio beta, largest position and top-3 concentration on the Overview, theme persistence, and audit entries for add, edit, remove, refresh, import, export and AI.

## Known limitations

- Yahoo Finance public endpoints are unofficial and can throttle or change. When they fail, values show "Data unavailable".
- Fundamentals (P/E, ROE, ROCE ...), news, the Growfolio Score, sector charts, portfolio volatility, company autocomplete, the admin audit page and password-reset landing are not part of pages 1 and 2 and are not built in this edition.
- Quantity must be a whole number of shares.
- The in-memory market cache is per server instance and is cleared on restart (Render free tier sleeps).
- The SheetJS build loaded from jsDelivr is 0.18.5; consider moving to the maintained build from cdn.sheetjs.com.
