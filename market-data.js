const headers = {
  'User-Agent': 'Mozilla/5.0 Growfolio/1.0'
};

async function json(url) {
  const r = await fetch(url, { headers });

  if (!r.ok) {
    throw new Error(`Market source ${r.status}`);
  }

  return r.json();
}


/*
  Search using company name.
  Prefer Indian NSE/BSE securities.
*/
export async function searchCompany(name) {

  const d = await json(
    `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(name)}&quotesCount=8&newsCount=0`
  );

  return (d.quotes || [])

    .filter(x =>
      ['NSE', 'BSE'].includes(x.exchange) ||
      /\.NS$|\.BO$/.test(x.symbol || '')
    )

    .map(x => ({
      companyName:
        x.longname ||
        x.shortname ||
        name,

      symbol: x.symbol,

      exchange:
        x.symbol?.endsWith('.BO') ||
        x.exchange === 'BSE'
          ? 'BSE'
          : 'NSE',

      sector: null,
      industry: null
    }));
}


/*
  Resolve an exact BSE code.

  Example:
  500325 -> 500325.BO
*/
export async function resolveBseCode(code) {

  const clean =
    String(code || '')
      .trim()
      .replace(/\D/g, '');


  if (!/^\d{6}$/.test(clean)) {
    return null;
  }


  const symbol =
    `${clean}.BO`;


  try {

    const d = await json(
      `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=5d&interval=1d`
    );


    const r =
      d.chart?.result?.[0];


    if (!r) {
      return null;
    }


    const meta =
      r.meta || {};


    const price =
      meta.regularMarketPrice;


    /*
      Reject code when Yahoo does not return
      an identifiable security/price.
    */
    if (
      !meta.symbol &&
      !Number.isFinite(price)
    ) {
      return null;
    }


    return {

      companyName:
        meta.longName ||
        meta.shortName ||
        null,

      symbol,

      exchange: 'BSE',

      sector: null,

      industry: null,

      bseCode: clean

    };


  } catch {

    return null;

  }
}


export async function quote(symbol) {

  const d = await json(
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=5d&interval=1d`
  );


  const r =
    d.chart?.result?.[0];


  const q =
    r?.meta;


  const price =
    q?.regularMarketPrice;


  return {

    value:
      Number.isFinite(price)
        ? price
        : null,

    source:
      'Yahoo Finance',

    sourceUrl:
      `https://finance.yahoo.com/quote/${symbol}`,

    retrievedAt:
      new Date().toISOString(),

    retrievalMethod:
      'free_api',

    status:
      Number.isFinite(price)
        ? 'latest_available'
        : 'unavailable'

  };
}


export async function history(
  symbol,
  range = '1y'
) {

  const d = await json(
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=1d&events=div%2Csplits&includeAdjustedClose=true`
  );


  const r =
    d.chart?.result?.[0];


  const ts =
    r?.timestamp || [];


  const adj =
    r?.indicators
      ?.adjclose?.[0]
      ?.adjclose || [];


  const close =
    r?.indicators
      ?.quote?.[0]
      ?.close || [];


  return ts.flatMap(
    (t, i) => {

      const p =
        adj[i] ??
        close[i];


      return Number.isFinite(p)

        ? [{
            date:
              new Date(t * 1000)
                .toISOString()
                .slice(0, 10),

            price: p
          }]

        : [];

    }
  );
}
