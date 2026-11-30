# Growfolio production setup

## 1. Supabase
1. Create a Supabase project.
2. Run `supabase/migrations/001_growfolio.sql` in SQL Editor on a new project.
3. Copy the Project URL, public anon/publishable key, and service-role secret into local `.env.local` and later Render.
4. Enable Email auth. Configure `http://localhost:3000/auth/callback` for development and your Render domain `/auth/callback` for production.
5. The service-role key is server-only. Never prefix it with `NEXT_PUBLIC_`.
6. To make a user an admin after signup, run: `update public.profiles set role='ADMIN' where id='<AUTH USER UUID>';`.

## 2. Gemini
Create a Gemini API key and set `GEMINI_API_KEY` server-side. `GEMINI_MODEL` selects the configured model. If Gemini is absent, deterministic analytics still work and AI endpoints report unavailable rather than inventing data.

## 3. Market data
The V1 free provider uses public Yahoo Finance web endpoints as a best-effort, unofficial data source. No Yahoo key is required. It is isolated behind `MarketDataProvider`; production should add a secondary/licensed provider when needed. Historical calculations require structured history and never use LLM memory as a substitute.

## 4. Local verification
```
npm install
npm test
npm run build
npm run dev
```
Open http://localhost:3000. Test signup/email confirmation/login, Excel import, manual holding, refresh, AI, export, logout, password reset and user isolation.

## 5. GitHub
Create a private repository. `.env.local`, `.next`, and `node_modules` are ignored. Never commit API keys. Then:
```
git init
git add .
git commit -m "Growfolio production integration"
git branch -M main
git remote add origin <YOUR_PRIVATE_GITHUB_REPO>
git push -u origin main
```

## 6. Render
The repository includes `render.yaml`. In Render choose New > Blueprint and connect the private GitHub repository, or create a Node Web Service manually.
Set all `sync: false` secrets in Render Environment. Set `NEXT_PUBLIC_APP_URL` to the final HTTPS Render URL. Deploy only after `npm run build` succeeds locally/CI.

## 7. Final Supabase URL update
Set Supabase Auth Site URL to the Render HTTPS origin and allow the production `/auth/callback` and `/reset-password` URLs. Keep localhost URLs for development.
