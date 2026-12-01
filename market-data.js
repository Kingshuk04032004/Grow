// Free market-data provider boundary (Yahoo Finance public endpoints, unofficial and best-effort).
// Everything provider-specific lives here. Missing data is returned as null/unavailable, never invented.

const HEADERS = { "User-Agent": "Mozilla/5.0 (compatible; Growfolio/1.0)", Accept: "application/json" };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function json(url, { timeout = 10000, retries = 1 } = {}) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeout);
    try {
      const res = await fetch(url, { headers: HEADERS, signal: ctl.signal });
      if (res.ok) return await res.json();
      lastError = new Error(`Market source responded ${res.status}`);
      if (res.status !== 429 && res.status < 500) break; // not worth retrying
    } catch (e) {
      lastError = e.name === "AbortError" ? new Error("Market source timed out") : e;
    } finally {
      clearTimeout(timer);
    }
    if (attempt < retries) await sleep(400);
  }
  throw lastError;
}

// ---- small in-memory TTL cache with in-flight de-duplication (failures are never cached) ----
const store = new Map();
const inflight = new Map();

export function memo(key, ttlMs, fn) {
  const hit = store.get(key);
  if (hit && hit.expires > Date.now()) return Promise.resolve(hit.value);
  if (inflight.has(key)) return inflight.get(key);
  const p = fn()
    .then((value) => {
      store.set(key, { value, expires: Date.now() + ttlMs });
      return value;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

export const clearMarketCache = () => {
  store.clear();
  inflight.clear();
};

const TTL_SERIES = 5 * 60 * 1000;
const TTL_SEARCH = 60 * 60 * 1000;

const exchangeOf = (symbol) => (/\.BO$/i.test(symbol || "") ? "BSE" : "NSE");
const isIndianListing = (symbol) => /\.(NS|BO)$/i.test(symbol || "");
const fin = (n) => (typeof n === "number" && Number.isFinite(n) ? n : null);

/** Candidate Indian-listed equities for a free-text query. Decision logic lives in resolve.js. */
export async function searchCompany(name) {
  const query = String(name || "").trim();
  if (!query) return [];

  return memo(`search:${query.toLowerCase()}`, TTL_SEARCH, async () => {
    let candidates = [];
    try {
      const data = await json(
        `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(query)}&quotesCount=15&newsCount=0`,
      );
      candidates = (data.quotes || [])
        .filter((q) => isIndianListing(q.symbol) && (!q.quoteType || q.quoteType === "EQUITY"))
        .map((q) => ({
          companyName: q.longname || q.shortname || q.symbol,
          symbol: String(q.symbol).toUpperCase(),
          exchange: exchangeOf(q.symbol),
          sector: q.sectorDisp || q.sector || null,
          industry: q.industryDisp || q.industry || null,
        }));
    } catch (e) {
      // fall through to the direct-symbol check below
      if (!/^[A-Z0-9&-]{1,20}\.(NS|BO)$/i.test(query)) throw e;
    }

    // explicit exchange symbol that search did not return: confirm it via the chart endpoint
    if (/^[A-Z0-9&-]{1,20}\.(NS|BO)$/i.test(query) && !candidates.some((c) => c.symbol === query.toUpperCase())) {
      try {
        const series = await getSeries(query.toUpperCase());
        if (series.meta) {
          candidates.push({
            companyName: series.meta.longName || series.meta.shortName || query.toUpperCase(),
            symbol: query.toUpperCase(),
            exchange: exchangeOf(query),
            sector: null,
            industry: null,
          });
        }
      } catch {
        /* unknown symbol */
      }
    }
    return candidates;
  });
}

/** One chart request per symbol (cached) feeds quote(), history() and the 52-week range. */
export function getSeries(symbol, range = "1y") {
  return memo(`series:${symbol}:${range}`, TTL_SERIES, async () => {
    const data = await json(
      `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=1d&events=div%2Csplits&includeAdjustedClose=true`,
    );
    const result = data?.chart?.result?.[0];
    if (!result) throw new Error(data?.chart?.error?.description || "No market data returned");
    const meta = result.meta || {};
    const offset = Number(meta.gmtoffset) || 0; // exchange-local calendar date, not UTC
    const ts = result.timestamp || [];
    const adj = result.indicators?.adjclose?.[0]?.adjclose || [];
    const q = result.indicators?.quote?.[0] || {};
    const rows = []; // adjusted (for returns/risk)
    const closes = []; // unadjusted (for previous close)
    const highs = [];
    const lows = [];
    ts.forEach((t, i) => {
      const date = new Date((t + offset) * 1000).toISOString().slice(0, 10);
      const price = fin(adj[i]) ?? fin(q.close?.[i]);
      if (price !== null && price > 0) rows.push({ date, price });
      if (fin(q.close?.[i]) !== null) closes.push({ date, close: q.close[i] });
      if (fin(q.high?.[i]) !== null) highs.push(q.high[i]);
      if (fin(q.low?.[i]) !== null) lows.push(q.low[i]);
    });
    return { meta, rows, closes, highs, lows, offset };
  });
}

export async function quote(symbol) {
  const base = {
    source: "Yahoo Finance",
    sourceUrl: `https://finance.yahoo.com/quote/${encodeURIComponent(symbol)}`,
    retrievedAt: new Date().toISOString(),
    retrievalMethod: "free_api",
  };
  const { meta, closes, highs, lows, offset } = await getSeries(symbol);
  const price = fin(meta.regularMarketPrice);
  if (price === null || price <= 0) return { ...base, value: null, previousClose: null, high52: null, low52: null, status: "unavailable" };

  // previous close = the close before the latest session, from unadjusted daily bars
  const marketTime = fin(meta.regularMarketTime);
  const lastDate = closes.at(-1)?.date;
  const priceDate = marketTime ? new Date((marketTime + offset) * 1000).toISOString().slice(0, 10) : lastDate;
  const prev = lastDate && priceDate === lastDate ? closes.at(-2)?.close : closes.at(-1)?.close;

  const ageDays = marketTime ? (Date.now() / 1000 - marketTime) / 86400 : null;
  return {
    ...base,
    value: price,
    previousClose: fin(prev),
    high52: fin(meta.fiftyTwoWeekHigh) ?? (highs.length ? Math.max(...highs) : null),
    low52: fin(meta.fiftyTwoWeekLow) ?? (lows.length ? Math.min(...lows) : null),
    asOf: marketTime ? new Date(marketTime * 1000).toISOString() : null,
    // Latest available price, never labelled "live". Older than ~4 days (long weekend) is flagged stale.
    status: ageDays !== null && ageDays > 4 ? "stale" : "latest_available",
  };
}

/** Daily adjusted history as [{date, price}]. */
export async function history(symbol, range = "1y") {
  const { rows } = await getSeries(symbol, range);
  return rows;
}
