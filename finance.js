// Deterministic financial calculations. No AI, no I/O.
// Conventions: dailyReturns() -> fractions; every other return/risk figure -> percent numbers.
// Anything that cannot be computed reliably returns null (never 0).

const valid = (n) => n !== null && n !== undefined && n !== "" && Number.isFinite(Number(n));

export const MIN_VOL_OBSERVATIONS = 30;
export const MIN_BETA_OBSERVATIONS = 60;

export const investedAmount = (q, p) => (valid(q) && valid(p) ? Number(q) * Number(p) : null);

export const marketValue = (q, p) => (valid(q) && valid(p) && Number(p) > 0 ? Number(q) * Number(p) : null);

export const pnl = (q, buy, current) => {
  const i = investedAmount(q, buy);
  const m = marketValue(q, current);
  return i == null || m == null ? null : m - i;
};

export const pnlPct = (buy, current) =>
  valid(buy) && Number(buy) > 0 && valid(current) && Number(current) > 0
    ? ((Number(current) - Number(buy)) / Number(buy)) * 100
    : null;

/** Clean {date, price} rows: drop invalid prices/dates, sort ascending, de-duplicate dates. */
export function cleanRows(rows) {
  const byDate = new Map();
  for (const r of rows || []) {
    if (!r || typeof r.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(r.date)) continue;
    if (!valid(r.price) || Number(r.price) <= 0) continue;
    byDate.set(r.date, Number(r.price));
  }
  return [...byDate.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([date, price]) => ({ date, price }));
}

/** R(t) = P(t) / P(t-1) - 1 */
export function dailyReturns(rows) {
  const s = cleanRows(rows);
  const out = [];
  for (let i = 1; i < s.length; i++) out.push({ date: s[i].date, value: s[i].price / s[i - 1].price - 1 });
  return out;
}

const sampleStd = (a) => {
  if (a.length < 2) return null;
  const m = a.reduce((x, y) => x + y, 0) / a.length;
  return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1));
};

/** Annualised volatility (%) = sample std of daily returns x sqrt(252). Needs >= 30 returns. */
export const volatility = (returns) => {
  const xs = (returns || []).map((x) => x.value).filter(valid);
  if (xs.length < MIN_VOL_OBSERVATIONS) return null;
  const s = sampleStd(xs);
  return s == null ? null : s * Math.sqrt(252) * 100;
};

/** (Ending / Beginning - 1) x 100 over the supplied history. This is a MARKET return, not the investor's. */
export function oneYearReturn(rows) {
  const s = cleanRows(rows);
  if (s.length < 2) return null;
  return (s[s.length - 1].price / s[0].price - 1) * 100;
}

/** Historical market CAGR from the actual date difference. Null under ~6 months of history. */
export function cagr(rows) {
  const s = cleanRows(rows);
  if (s.length < 2) return null;
  const years = (new Date(s.at(-1).date) - new Date(s[0].date)) / (365.2425 * 864e5);
  if (!(years >= 0.5)) return null;
  return ((s.at(-1).price / s[0].price) ** (1 / years) - 1) * 100;
}

/** Maximum drawdown (%) = min(price / running peak - 1). */
export function maxDrawdown(rows) {
  const s = cleanRows(rows);
  if (s.length < 2) return null;
  let peak = -Infinity;
  let min = 0;
  for (const r of s) {
    peak = Math.max(peak, r.price);
    min = Math.min(min, r.price / peak - 1);
  }
  return min * 100;
}

/**
 * Beta = Cov(stock, benchmark) / Var(benchmark).
 * Prices are first restricted to dates present in BOTH series, then returns are taken between
 * consecutive common dates, so both return series always cover identical intervals.
 */
export function betaFromPrices(stockRows, benchRows, min = MIN_BETA_OBSERVATIONS) {
  const stock = cleanRows(stockRows);
  const bench = new Map(cleanRows(benchRows).map((r) => [r.date, r.price]));
  const common = stock.filter((r) => bench.has(r.date));
  const x = [];
  const y = [];
  for (let i = 1; i < common.length; i++) {
    x.push(common[i].price / common[i - 1].price - 1);
    y.push(bench.get(common[i].date) / bench.get(common[i - 1].date) - 1);
  }
  if (x.length < min) return { value: null, observations: x.length, note: "Beta unavailable — insufficient history" };
  const mx = x.reduce((a, b) => a + b, 0) / x.length;
  const my = y.reduce((a, b) => a + b, 0) / y.length;
  let cov = 0;
  let v = 0;
  for (let i = 0; i < x.length; i++) {
    cov += (x[i] - mx) * (y[i] - my);
    v += (y[i] - my) ** 2;
  }
  if (!v) return { value: null, observations: x.length, note: "Beta unavailable — benchmark variance is zero" };
  return { value: cov / v, observations: x.length };
}

/** Compatibility wrapper for date-keyed return arrays. Prefer betaFromPrices. */
export function beta(stockReturns, benchReturns, min = MIN_BETA_OBSERVATIONS) {
  const b = new Map((benchReturns || []).map((x) => [x.date, x.value]));
  const pairs = (stockReturns || []).filter((x) => b.has(x.date)).map((x) => [x.value, b.get(x.date)]);
  if (pairs.length < min) return null;
  const mx = pairs.reduce((s, p) => s + p[0], 0) / pairs.length;
  const my = pairs.reduce((s, p) => s + p[1], 0) / pairs.length;
  let cov = 0;
  let v = 0;
  for (const [x, y] of pairs) {
    cov += (x - mx) * (y - my);
    v += (y - my) ** 2;
  }
  return v ? cov / v : null;
}

/**
 * Portfolio totals. Only holdings with a usable price contribute to market value, and P&L is measured
 * against the invested amount of THOSE holdings, so a missing price never shows up as a fake loss.
 * Portfolio P&L % is (value - invested) / invested, never an average of stock percentages.
 */
export function portfolioTotals(h) {
  const holdings = h || [];
  const invested = holdings.reduce((s, x) => s + (valid(x.investedAmount) ? Number(x.investedAmount) : 0), 0);
  const priced = holdings.filter((x) => valid(x.marketValue) && Number(x.marketValue) > 0);
  const value = priced.length ? priced.reduce((s, x) => s + Number(x.marketValue), 0) : null;
  const investedPriced = priced.reduce((s, x) => s + Number(x.investedAmount), 0);
  const profit = value == null ? null : value - investedPriced;
  const sorted = [...priced].sort((a, b) => b.marketValue - a.marketValue);

  // today's change: holdings with a price and previous close
  const withPrev = priced.filter((x) => valid(x.previousClose) && Number(x.previousClose) > 0 && valid(x.currentPrice));
  let todayChange = null;
  let todayChangePct = null;
  if (withPrev.length) {
    const prev = withPrev.reduce((s, x) => s + Number(x.quantity) * Number(x.previousClose), 0);
    const now = withPrev.reduce((s, x) => s + Number(x.quantity) * Number(x.currentPrice), 0);
    todayChange = now - prev;
    todayChangePct = (todayChange / prev) * 100;
  }

  // portfolio beta = sum(weight x beta), weights renormalised over holdings that have a beta
  let portfolioBeta = null;
  let betaCoverage = 0;
  if (value) {
    const withBeta = priced.filter((x) => valid(x.beta));
    const cov = withBeta.reduce((s, x) => s + x.marketValue / value, 0);
    betaCoverage = cov * 100;
    if (withBeta.length && cov >= 0.6) {
      portfolioBeta = withBeta.reduce((s, x) => s + (x.marketValue / value / cov) * Number(x.beta), 0);
    }
  }

  return {
    invested,
    investedPriced,
    value,
    pnl: profit,
    pnlPct: profit != null && investedPriced > 0 ? (profit / investedPriced) * 100 : null,
    count: holdings.length,
    pricedCount: priced.length,
    complete: holdings.length > 0 && priced.length === holdings.length,
    largest: value && sorted[0] ? (sorted[0].marketValue / value) * 100 : null,
    largestSymbol: value && sorted[0] ? sorted[0].symbol : null,
    top3: value ? (sorted.slice(0, 3).reduce((s, x) => s + x.marketValue, 0) / value) * 100 : null,
    todayChange,
    todayChangePct,
    beta: portfolioBeta,
    betaCoverage,
  };
}
