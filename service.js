// Orchestration with injected market-data so it is testable without network or database.
// Server-side only: the browser never supplies prices or computed metrics.

import {
  investedAmount, marketValue, pnl, pnlPct, dailyReturns, volatility,
  oneYearReturn, cagr, maxDrawdown, betaFromPrices, portfolioTotals,
} from "./finance.js";
import { decide, SYMBOL_RE, seedLookup, seedRef } from "./resolve.js";
import { SEED } from "./seed.js";

export const STALE_AFTER_MS = 24 * 60 * 60 * 1000;

/** Validates the three user-supplied fields. Returns {ok, value} or {ok:false, error}. */
export function validateHoldingInput(body) {
  const companyName = String(body?.companyName ?? "").replace(/[\u0000-\u001F]/g, " ").replace(/\s+/g, " ").trim();
  if (!companyName) return { ok: false, error: "Company Name is required" };
  if (companyName.length > 120) return { ok: false, error: "Company Name is too long" };
  const quantity = Number(body?.quantity);
  const averageBuyPrice = Number(body?.averageBuyPrice);
  if (body?.quantity === "" || body?.quantity == null || !Number.isFinite(quantity)) return { ok: false, error: "Quantity must be a valid number" };
  if (quantity <= 0) return { ok: false, error: "Quantity must be greater than 0" };
  if (!Number.isInteger(quantity)) return { ok: false, error: "Quantity must be a whole number of shares" };
  if (quantity > 1e9) return { ok: false, error: "Quantity is unreasonably large" };
  if (body?.averageBuyPrice === "" || body?.averageBuyPrice == null || !Number.isFinite(averageBuyPrice)) return { ok: false, error: "Average Buy Price must be a valid number" };
  if (averageBuyPrice <= 0) return { ok: false, error: "Average Buy Price must be greater than 0" };
  if (averageBuyPrice > 1e7) return { ok: false, error: "Average Buy Price is unreasonably large" };
  let symbol = null;
  if (body?.symbol != null && body.symbol !== "") {
    symbol = String(body.symbol).toUpperCase();
    if (!SYMBOL_RE.test(symbol)) return { ok: false, error: "Invalid symbol" };
  }
  return { ok: true, value: { companyName, quantity, averageBuyPrice, symbol } };
}

/**
 * Company name (or an explicit symbol chosen by the user) -> resolved / ambiguous / not_found.
 * Live search and the open seed list are combined, so detection still works when the free source is
 * blocked or rate-limited. `unavailable: true` means "could not look it up", which is not "does not exist".
 */
export async function resolveCompany({ companyName, symbol }, market) {
  if (symbol) {
    let found = [];
    try {
      found = await market.searchCompany(symbol);
    } catch {
      /* fall back to the seed list below */
    }
    let hit = found.find((c) => c.symbol.toUpperCase() === symbol.toUpperCase());
    if (!hit && /\.NS$/i.test(symbol)) {
      const s = SEED.find((x) => `${x.symbol}.NS` === symbol.toUpperCase());
      if (s) hit = seedRef(s);
    }
    return hit ? { status: "resolved", company: hit, via: "selected symbol" } : { status: "not_found", matches: [] };
  }
  let live = [];
  let liveFailed = false;
  try {
    live = await market.searchCompany(companyName);
  } catch {
    liveFailed = true;
  }
  const { exact, partial } = seedLookup(companyName);
  // seed first, live last: for the same symbol the live record wins
  let r = decide(companyName, [...[...exact, ...partial].map(seedRef), ...live]);
  if (r.status !== "resolved" && exact.length === 1) r = { status: "resolved", company: seedRef(exact[0]), via: "seed list" };
  if (r.status === "not_found" && liveFailed) return { ...r, unavailable: true };
  return r;
}

/**
 * Retrieve price + history + NIFTY and compute the stock-level market metrics.
 * A failing feed degrades only the fields it feeds; it never throws away the whole holding.
 */
export async function analyseCompany(company, market, benchmark = "^NSEI") {
  const [q, h, b] = await Promise.allSettled([
    market.quote(company.symbol),
    market.history(company.symbol),
    market.history(benchmark),
  ]);
  const warnings = [];
  const quote = q.status === "fulfilled" ? q.value : null;
  if (!quote) warnings.push("Price unavailable");
  const rows = h.status === "fulfilled" ? h.value : [];
  if (h.status !== "fulfilled") warnings.push("Price history unavailable");
  const bench = b.status === "fulfilled" ? b.value : [];
  if (b.status !== "fulfilled") warnings.push("Benchmark history unavailable");

  const returns = dailyReturns(rows);
  const beta = betaFromPrices(rows, bench);
  const price = quote?.value ?? null;

  return {
    symbol: company.symbol,
    exchange: company.exchange,
    companyName: company.companyName,
    sector: company.sector ?? null,
    industry: company.industry ?? null,
    currentPrice: price,
    previousClose: quote?.previousClose ?? null,
    high52: quote?.high52 ?? null,
    low52: quote?.low52 ?? null,
    beta: beta.value,
    betaObservations: beta.observations,
    betaNote: beta.value == null ? beta.note ?? "Beta unavailable" : null,
    volatility: volatility(returns),
    maxDrawdown: maxDrawdown(rows),
    oneYearReturn: oneYearReturn(rows),
    cagr: cagr(rows),
    historyDays: rows.length,
    dataStatus: price == null ? "unavailable" : quote.status,
    source: quote?.source ?? "Yahoo Finance",
    sourceUrl: quote?.sourceUrl ?? null,
    retrievedAt: quote?.retrievedAt ?? new Date().toISOString(),
    asOf: quote?.asOf ?? null,
    retrievalMethod: quote?.retrievalMethod ?? "free_api",
    warnings,
  };
}

/** Fields persisted in holdings.snapshot. User-owned values (quantity, avg price) are NOT in here. */
export function toSnapshot(a) {
  const { companyName, warnings, ...rest } = a; // eslint-disable-line no-unused-vars
  return rest;
}

/** DB row (with joined companies) -> client view. P&L etc. are recomputed from the user's own numbers. */
export function holdingView(row, now = Date.now()) {
  const s = row.snapshot || {};
  const quantity = Number(row.quantity);
  const avg = Number(row.average_buy_price);
  const price = Number.isFinite(Number(s.currentPrice)) && s.currentPrice !== null ? Number(s.currentPrice) : null;
  const age = s.retrievedAt ? now - Date.parse(s.retrievedAt) : Infinity;
  let dataStatus = s.dataStatus || "unavailable";
  if (price != null && dataStatus !== "unavailable" && age > STALE_AFTER_MS) dataStatus = "stale";
  return {
    id: row.id,
    companyName: row.companies?.company_name || row.company_name_input,
    symbol: row.companies?.symbol || s.symbol || null,
    exchange: row.companies?.exchange || s.exchange || null,
    sector: row.companies?.sector || s.sector || null,
    industry: row.companies?.industry || s.industry || null,
    quantity,
    averageBuyPrice: avg,
    currentPrice: price,
    previousClose: s.previousClose ?? null,
    high52: s.high52 ?? null,
    low52: s.low52 ?? null,
    investedAmount: investedAmount(quantity, avg),
    marketValue: marketValue(quantity, price),
    pnl: pnl(quantity, avg, price),
    pnlPct: pnlPct(avg, price),
    beta: s.beta ?? null,
    betaNote: s.betaNote ?? null,
    volatility: s.volatility ?? null,
    maxDrawdown: s.maxDrawdown ?? null,
    oneYearReturn: s.oneYearReturn ?? null,
    cagr: s.cagr ?? null,
    dataStatus,
    source: s.source ?? null,
    sourceUrl: s.sourceUrl ?? null,
    retrievedAt: s.retrievedAt ?? null,
  };
}

export function portfolioView(rows, now = Date.now()) {
  const holdings = (rows || []).map((r) => holdingView(r, now));
  const totals = portfolioTotals(holdings);
  for (const h of holdings) h.weightPct = totals.value && h.marketValue ? (h.marketValue / totals.value) * 100 : null;
  return { holdings, totals };
}
