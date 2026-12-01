const headers = {
  "User-Agent": "Mozilla/5.0 Growfolio/1.0"
};

async function json(url) {
  const response = await fetch(url, { headers });

  if (!response.ok) {
    throw new Error(`Market source ${response.status}`);
  }

  return response.json();
}

function normalizeName(value = "") {
  return value
    .toLowerCase()
    .replace(/\blimited\b/g, "")
    .replace(/\bltd\b/g, "")
    .replace(/[^a-z0-9]/g, "")
    .trim();
}

export async function searchCompany(name) {
  const query = String(name || "").trim();

  if (!query) {
    return [];
  }

  /*
   * Allow exact Yahoo-style symbols:
   * RELIANCE.NS
   * RELIANCE.BO
   * TCS.NS
   */
  if (/^[A-Z0-9&.-]+\.(NS|BO)$/i.test(query)) {
    try {
      const symbol = query.toUpperCase();

      const data = await json(
        `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=5d&interval=1d`
      );

      const result = data.chart?.result?.[0];
      const meta = result?.meta;

      if (meta) {
        return [{
          companyName:
            meta.longName ||
            meta.shortName ||
            query,

          symbol,

          exchange:
            symbol.endsWith(".NS")
              ? "NSE"
              : "BSE",

          sector: null,
          industry: null
        }];
      }
    } catch {
      // Continue with normal company search.
    }
  }

  const data = await json(
    `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(query)}&quotesCount=10&newsCount=0`
  );

  let matches = (data.quotes || [])
    .filter(item => {
      const symbol = item.symbol || "";

      return (
        symbol.endsWith(".NS") ||
        symbol.endsWith(".BO") ||
        item.exchange === "NSI" ||
        item.exchange === "NSE" ||
        item.exchange === "BSE"
      );
    })
    .map(item => ({
      companyName:
        item.longname ||
        item.shortname ||
        query,

      symbol: item.symbol,

      exchange:
        item.symbol?.endsWith(".BO") ||
        item.exchange === "BSE"
          ? "BSE"
          : "NSE",

      sector: null,
      industry: null
    }));

  /*
   * Remove duplicate ticker results.
   */
  matches = [
    ...new Map(
      matches.map(item => [
        item.symbol,
        item
      ])
    ).values()
  ];

  if (!matches.length) {
    return [];
  }

  const upperQuery =
    query.toUpperCase();

  /*
   * If user typed TCS, automatically
   * prefer TCS.NS.
   */
  const exactNseSymbol =
    matches.find(
      item =>
        item.symbol?.toUpperCase() ===
        `${upperQuery}.NS`
    );

  if (exactNseSymbol) {
    return [exactNseSymbol];
  }

  /*
   * Exact BSE symbol is fallback.
   */
  const exactBseSymbol =
    matches.find(
      item =>
        item.symbol?.toUpperCase() ===
        `${upperQuery}.BO`
    );

  const normalizedQuery =
    normalizeName(query);

  /*
   * Find companies whose names closely
   * match the supplied company name.
   */
  const nameMatches =
    matches.filter(item => {
      const company =
        normalizeName(item.companyName);

      return (
        company === normalizedQuery ||
        company.includes(normalizedQuery) ||
        normalizedQuery.includes(company)
      );
    });

  /*
   * Same company listed on NSE and BSE:
   * automatically prefer NSE.
   */
  if (nameMatches.length) {
    const nse =
      nameMatches.find(
        item =>
          item.exchange === "NSE" ||
          item.symbol?.endsWith(".NS")
      );

    if (nse) {
      return [nse];
    }

    if (nameMatches.length === 1) {
      return [nameMatches[0]];
    }

    const bse =
      nameMatches.find(
        item =>
          item.exchange === "BSE" ||
          item.symbol?.endsWith(".BO")
      );

    if (bse) {
      return [bse];
    }
  }

  /*
   * Yahoo normally ranks the intended
   * security first. Only accept it
   * automatically when the company
   * name still matches the query.
   */
  const firstNse =
    matches.find(
      item =>
        item.exchange === "NSE" ||
        item.symbol?.endsWith(".NS")
    );

  if (firstNse) {
    const candidate =
      normalizeName(firstNse.companyName);

    if (
      candidate.includes(normalizedQuery) ||
      normalizedQuery.includes(candidate)
    ) {
      return [firstNse];
    }
  }

  if (exactBseSymbol) {
    return [exactBseSymbol];
  }

  /*
   * Genuinely ambiguous.
   * Growfolio must not guess.
   */
  return matches;
}

export async function quote(symbol) {
  const data = await json(
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=5d&interval=1d`
  );

  const result =
    data.chart?.result?.[0];

  const meta =
    result?.meta;

  const price =
    meta?.regularMarketPrice;

  return {
    value:
      Number.isFinite(price)
        ? price
        : null,

    source:
      "Yahoo Finance",

    sourceUrl:
      `https://finance.yahoo.com/quote/${encodeURIComponent(symbol)}`,

    retrievedAt:
      new Date().toISOString(),

    retrievalMethod:
      "free_api",

    status:
      Number.isFinite(price)
        ? "latest_available"
        : "unavailable"
  };
}

export async function history(
  symbol,
  range = "1y"
) {
  const data = await json(
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=1d&events=div%2Csplits&includeAdjustedClose=true`
  );

  const result =
    data.chart?.result?.[0];

  const timestamps =
    result?.timestamp || [];

  const adjusted =
    result?.indicators
      ?.adjclose?.[0]
      ?.adjclose || [];

  const close =
    result?.indicators
      ?.quote?.[0]
      ?.close || [];

  return timestamps.flatMap(
    (timestamp, index) => {
      const price =
        adjusted[index] ??
        close[index];

      if (!Number.isFinite(price)) {
        return [];
      }

      return [{
        date:
          new Date(timestamp * 1000)
            .toISOString()
            .slice(0, 10),

        price
      }];
    }
  );
}
