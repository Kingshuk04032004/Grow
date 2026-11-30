# Growfolio — JavaScript Edition

A compact full-stack Growfolio implementation using **HTML + CSS + browser JavaScript + Node.js/Express**. Supabase provides authentication/PostgreSQL, Gemini provides portfolio explanations, and a provider module retrieves best-effort free market data. Financial mathematics stays deterministic in `finance.js`.

## Files

- `public/index.html` — all UI/pages
- `public/style.css` — Growfolio cream/purple/gold responsive design
- `public/app.js` — browser UI, Supabase Auth, dashboard
- `server.js` — Express API, authenticated persistence, Gemini, Excel export
- `finance.js` — deterministic financial calculations
- `market-data.js` — free market-data provider boundary
- `database.sql` — Supabase schema/RLS
- `public/Growfolio_Portfolio_Template.xlsx` — portfolio template
- `.env.example` — required environment variables
- `render.yaml` — Render deployment

## Setup

1. Create a Supabase project.
2. Run `database.sql` in Supabase SQL Editor.
3. Enable Email authentication and set Site URL to `http://localhost:3000` for local development.
4. Copy `.env.example` to `.env` and fill in Supabase/Gemini values.
5. Run `npm install` then `npm start`.
6. Open `http://localhost:3000`.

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

## Current scope / limitations

This compact edition prioritizes a small file count. It includes real Supabase authentication, user-scoped portfolio persistence, manual holdings, market retrieval, deterministic risk/return metrics, AI portfolio analysis, Excel template/export, audit writes, responsive design and dark mode. The downloadable Excel template is included, but browser-side Excel upload/import preview is not included in this compact edition yet. Fundamentals/news/search-grounded Gemini fallback and advanced admin UI are also future extensions.
