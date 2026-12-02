import { SEED } from "./seed.js";

// Pure company-name resolution. Never silently guesses: anything not clearly one company is "ambiguous".

export const SYMBOL_RE = /^[A-Z0-9&-]{1,20}\.(NS|BO)$/;

export const normName = (s) =>
  String(s || "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/\b(limited|ltd|inc|corp|corporation|company|co|pvt|private|the)\b/g, " ")
    .replace(/[^a-z0-9]+/g, "");

const baseSymbol = (s) => String(s || "").toUpperCase().replace(/\.(NS|BO)$/, "");
const isNse = (x) => x.exchange === "NSE" || /\.NS$/i.test(x.symbol || "");

/** One representative per company (NSE preferred over BSE). */
export function dedupeCompanies(items) {
  const bySymbol = new Map();
  for (const x of items || []) if (x?.symbol) bySymbol.set(x.symbol.toUpperCase(), x);
  const byCompany = new Map();
  for (const x of bySymbol.values()) {
    const key = normName(x.companyName) || x.symbol;
    const prev = byCompany.get(key);
    if (!prev || (!isNse(prev) && isNse(x))) byCompany.set(key, x);
  }
  return [...byCompany.values()];
}

/**
 * @returns {{status:'resolved', company:object, via:string}
 *         | {status:'ambiguous', matches:object[]}
 *         | {status:'not_found', matches:[]}}
 */
export function decide(query, items) {
  const all = [...new Map((items || []).filter((x) => x?.symbol).map((x) => [x.symbol.toUpperCase(), x])).values()];
  if (!all.length) return { status: "not_found", matches: [] };

  const q = String(query || "").trim();
  const qUp = q.toUpperCase();
  const qn = normName(q);

  // 1. an explicit exchange symbol such as RELIANCE.NS
  if (/\.(NS|BO)$/.test(qUp)) {
    const hit = all.find((x) => x.symbol.toUpperCase() === qUp);
    if (hit) return { status: "resolved", company: hit, via: "exact symbol" };
  }

  // 2. typed ticker, e.g. TCS -> TCS.NS (NSE preferred)
  const sym = baseSymbol(qUp);
  const bySym = all.filter((x) => baseSymbol(x.symbol) === sym);
  const nse = bySym.find(isNse);
  if (nse) return { status: "resolved", company: nse, via: "exact symbol" };
  if (bySym.length === 1) return { status: "resolved", company: bySym[0], via: "exact symbol" };

  const companies = dedupeCompanies(all);

  // 3. exact company name (same company on NSE and BSE collapses to the NSE listing)
  const exact = companies.filter((x) => normName(x.companyName) === qn);
  if (qn && exact.length === 1) return { status: "resolved", company: exact[0], via: "exact name" };
  if (exact.length > 1) return { status: "ambiguous", matches: exact.slice(0, 6) };

  // 4. exactly one company whose name starts with the query
  const prefix = companies.filter((x) => qn.length >= 4 && normName(x.companyName).startsWith(qn));
  if (prefix.length === 1) return { status: "resolved", company: prefix[0], via: "close match" };

  return { status: "ambiguous", matches: companies.slice(0, 6) };
}

export const seedRef = (s) => ({ companyName: s.name, symbol: `${s.symbol}.NS`, exchange: "NSE", sector: s.sector, industry: s.industry });

/** Offline lookup in the open seed list (identity only). Used alongside, and as a fallback for, live search. */
export function seedLookup(query) {
  const q = normName(query);
  const up = String(query || "").trim().toUpperCase().replace(/\.(NS|BO)$/, "");
  if (!q) return { exact: [], partial: [] };
  const exact = [];
  const partial = [];
  for (const s of SEED) {
    const names = [s.name, ...(s.aliases || [])].map(normName);
    if (s.symbol === up || names.includes(q)) exact.push(s);
    else if (q.length >= 3 && names.some((n) => n.startsWith(q))) partial.push(s);
  }
  return { exact, partial };
}
