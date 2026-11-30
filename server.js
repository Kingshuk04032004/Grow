import 'dotenv/config';

import express from 'express';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import ExcelJS from 'exceljs';

import {
  createClient
} from '@supabase/supabase-js';

import {
  searchCompany,
  resolveBseCode,
  quote,
  history
} from './market-data.js';

import {
  investedAmount,
  marketValue,
  pnl,
  pnlPct,
  dailyReturns,
  volatility,
  oneYearReturn,
  cagr,
  maxDrawdown,
  beta,
  portfolioTotals
} from './finance.js';


const app = express();

const port =
  process.env.PORT || 3000;


app.use(
  helmet({
    contentSecurityPolicy: false
  })
);

app.use(
  express.json({
    limit: '1mb'
  })
);

app.use(
  '/api',
  rateLimit({
    windowMs: 60000,
    limit: 100
  })
);


// IMPORTANT:
// Your GitHub files are directly in root,
// so serve root rather than /public.
app.use(express.static('.'));


const url =
  process.env.SUPABASE_URL;

const anon =
  process.env.SUPABASE_ANON_KEY;

const service =
  process.env.SUPABASE_SERVICE_ROLE_KEY;


const admin =
  url && service
    ? createClient(
        url,
        service,
        {
          auth: {
            persistSession: false
          }
        }
      )
    : null;


const publicSb =
  url && anon
    ? createClient(
        url,
        anon,
        {
          auth: {
            persistSession: false
          }
        }
      )
    : null;


// Authentication middleware
async function auth(
  req,
  res,
  next
) {
  if (!publicSb) {
    return res
      .status(503)
      .json({
        error:
          'Supabase is not configured'
      });
  }

  const token =
    (req.headers.authorization || '')
      .replace(/^Bearer /, '');

  if (!token) {
    return res
      .status(401)
      .json({
        error:
          'Login required'
      });
  }

  const {
    data,
    error
  } =
    await publicSb.auth
      .getUser(token);

  if (
    error ||
    !data.user
  ) {
    return res
      .status(401)
      .json({
        error:
          'Invalid session'
      });
  }

  req.user =
    data.user;

  next();
}


// Get/create user's portfolio
async function portfolioId(uid) {
  if (!admin) {
    throw new Error(
      'Database is not configured'
    );
  }

  let {
    data,
    error
  } =
    await admin
      .from('portfolios')
      .select('id')
      .eq('user_id', uid)
      .limit(1)
      .maybeSingle();

  if (error) {
    throw error;
  }

  if (data) {
    return data.id;
  }

  const r =
    await admin
      .from('portfolios')
      .insert({
        user_id: uid,
        name: 'My Portfolio'
      })
      .select('id')
      .single();

  if (r.error) {
    throw r.error;
  }

  return r.data.id;
}


// Audit helper
async function audit(
  uid,
  action,
  resource_type = 'portfolio',
  resource_id = null,
  metadata = {}
) {
  if (!admin) {
    return;
  }

  await admin
    .from('audit_logs')
    .insert({
      user_id: uid,
      action,
      resource_type,
      resource_id,
      description: action,
      status: 'SUCCESS',
      metadata
    });
}


// Resolve + calculate holding
async function enrich(row) {
  let company = null;


  // FIRST: use BSE code when supplied
  if (row.bseCode) {
    company =
      await resolveBseCode(
        row.bseCode
      );

    if (!company) {
      return {
        ...row,
        status: 'not_found',
        error:
          'BSE code could not be verified'
      };
    }

    company.companyName =
      company.companyName ||
      row.companyName;
  }


  // SECOND: company-name search
  if (!company) {
    const matches =
      await searchCompany(
        row.companyName
      );

    if (
      matches.length !== 1
    ) {
      return {
        ...row,

        status:
          matches.length
            ? 'ambiguous'
            : 'not_found',

        matches
      };
    }

    company =
      matches[0];
  }


  const q =
    await quote(
      company.symbol
    );


  const hist =
    await history(
      company.symbol
    );


  // NIFTY 50 benchmark
  const bench =
    await history('^NSEI');


  const dr =
    dailyReturns(hist);


  const br =
    dailyReturns(bench);


  const cur =
    q.value;


  return {
    ...row,
    ...company,

    bseCode:
      row.bseCode ||
      company.bseCode ||
      null,

    currentPrice:
      cur,

    investedAmount:
      investedAmount(
        row.quantity,
        row.averageBuyPrice
      ),

    marketValue:
      marketValue(
        row.quantity,
        cur
      ),

    pnl:
      pnl(
        row.quantity,
        row.averageBuyPrice,
        cur
      ),

    pnlPct:
      pnlPct(
        row.averageBuyPrice,
        cur
      ),

    oneYearReturn:
      oneYearReturn(hist),

    cagr:
      cagr(hist),

    volatility:
      volatility(dr),

    beta:
      beta(
        dr,
        br
      ),

    maxDrawdown:
      maxDrawdown(hist),

    dataStatus:
      q.status,

    source:
      q.source,

    status:
      'ready'
  };
}


// Frontend config
app.get(
  '/api/config',
  (req, res) =>
    res.json({
      supabaseUrl:
        url || '',

      supabaseAnonKey:
        anon || ''
    })
);


// Health
app.get(
  '/api/health',
  (req, res) =>
    res.json({
      ok: true,
      time:
        new Date()
          .toISOString()
    })
);


// Portfolio
app.get(
  '/api/portfolio',
  auth,
  async (req, res) => {
    try {
      const pid =
        await portfolioId(
          req.user.id
        );

      const {
        data,
        error
      } =
        await admin
          .from('holdings')
          .select(
            '*,companies(*)'
          )
          .eq(
            'portfolio_id',
            pid
          )
          .order(
            'created_at'
          );

      if (error) {
        throw error;
      }


      const h =
        (data || [])
          .map(x => ({
            id:
              x.id,

            companyName:
              x.companies
                ?.company_name ||
              x.company_name_input,

            symbol:
              x.companies
                ?.symbol,

            exchange:
              x.companies
                ?.exchange,

            quantity:
              Number(
                x.quantity
              ),

            averageBuyPrice:
              Number(
                x.average_buy_price
              ),

            ...(x.snapshot || {})
          }));


      res.json({
        holdings: h,

        totals:
          portfolioTotals(h)
      });

    } catch (e) {
      res
        .status(500)
        .json({
          error: e.message
        });
    }
  }
);


// Resolve holding
app.post(
  '/api/resolve',
  auth,
  async (req, res) => {
    try {
      const {
        companyName,
        bseCode,
        quantity,
        averageBuyPrice
      } =
        req.body;


      if (
        !companyName?.trim() ||
        !(quantity > 0) ||
        !(averageBuyPrice > 0)
      ) {
        return res
          .status(400)
          .json({
            error:
              'Company Name, positive Quantity and Average Buy Price are required'
          });
      }


      if (
        bseCode &&
        !/^\d{6}$/.test(
          String(bseCode)
            .trim()
        )
      ) {
        return res
          .status(400)
          .json({
            error:
              'BSE Code must contain exactly 6 digits'
          });
      }


      res.json(
        await enrich({
          companyName:
            companyName.trim(),

          bseCode:
            bseCode
              ? String(bseCode)
                  .trim()
              : null,

          quantity:
            Number(quantity),

          averageBuyPrice:
            Number(
              averageBuyPrice
            )
        })
      );

    } catch (e) {
      res
        .status(502)
        .json({
          error: e.message
        });
    }
  }
);


// Save holding
app.post(
  '/api/holdings',
  auth,
  async (req, res) => {
    try {
      const x =
        req.body;


      if (
        x.status !==
        'ready'
      ) {
        return res
          .status(400)
          .json({
            error:
              'Resolve the company first'
          });
      }


      let {
        data: c
      } =
        await admin
          .from('companies')
          .select('id')
          .eq(
            'symbol',
            x.symbol
          )
          .eq(
            'exchange',
            x.exchange
          )
          .maybeSingle();


      if (!c) {
        const r =
          await admin
            .from('companies')
            .insert({
              company_name:
                x.companyName,

              symbol:
                x.symbol,

              exchange:
                x.exchange,

              sector:
                x.sector,

              industry:
                x.industry
            })
            .select('id')
            .single();

        if (r.error) {
          throw r.error;
        }

        c =
          r.data;
      }


      const pid =
        await portfolioId(
          req.user.id
        );


      const payload = {
        portfolio_id:
          pid,

        company_id:
          c.id,

        company_name_input:
          x.companyName,

        quantity:
          x.quantity,

        average_buy_price:
          x.averageBuyPrice,

        snapshot: {
          bseCode:
            x.bseCode || null,

          currentPrice:
            x.currentPrice,

          investedAmount:
            x.investedAmount,

          marketValue:
            x.marketValue,

          pnl:
            x.pnl,

          pnlPct:
            x.pnlPct,

          beta:
            x.beta,

          volatility:
            x.volatility,

          maxDrawdown:
            x.maxDrawdown,

          oneYearReturn:
            x.oneYearReturn,

          cagr:
            x.cagr,

          dataStatus:
            x.dataStatus,

          source:
            x.source
        }
      };


      const r =
        await admin
          .from('holdings')
          .insert(payload)
          .select('id')
          .single();


      if (r.error) {
        throw r.error;
      }


      await audit(
        req.user.id,
        'HOLDING_ADDED',
        'holding',
        r.data.id,
        {
          symbol:
            x.symbol,

          bseCode:
            x.bseCode || null
        }
      );


      res.json({
        ok: true,
        id:
          r.data.id
      });

    } catch (e) {
      res
        .status(500)
        .json({
          error:
            e.message
        });
    }
  }
);


// Remove holding
app.delete(
  '/api/holdings/:id',
  auth,
  async (req, res) => {
    try {
      const pid =
        await portfolioId(
          req.user.id
        );


      const r =
        await admin
          .from('holdings')
          .delete()
          .eq(
            'id',
            req.params.id
          )
          .eq(
            'portfolio_id',
            pid
          );


      if (r.error) {
        throw r.error;
      }


      await audit(
        req.user.id,
        'HOLDING_REMOVED',
        'holding',
        req.params.id
      );


      res.json({
        ok: true
      });

    } catch (e) {
      res
        .status(500)
        .json({
          error:
            e.message
        });
    }
  }
);


// Gemini AI
app.post(
  '/api/ai',
  auth,
  async (req, res) => {

    if (
      !process.env
        .GEMINI_API_KEY
    ) {
      return res
        .status(503)
        .json({
          error:
            'Gemini is not configured'
        });
    }


    try {
      const model =
        process.env
          .GEMINI_MODEL ||
        'gemini-2.0-flash';


      const response =
        await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${process.env.GEMINI_API_KEY}`,
          {
            method: 'POST',

            headers: {
              'content-type':
                'application/json'
            },

            body:
              JSON.stringify({
                systemInstruction: {
                  parts: [{
                    text:
                      'You are Growfolio AI, an Indian equity portfolio research assistant. Use only supplied structured data for numerical financial claims. Never invent prices, ratios, returns, financial statements, news, or market statistics. Do not change deterministic calculations. If information is unavailable, say so. Distinguish historical observations from predictions. Do not guarantee future returns.'
                  }]
                },

                contents: [{
                  role: 'user',

                  parts: [{
                    text:
                      JSON.stringify(
                        req.body
                      )
                  }]
                }]
              })
          }
        );


      const p =
        await response.json();


      await audit(
        req.user.id,
        'AI_ANALYSIS_REQUESTED'
      );


      res.json({
        text:
          p.candidates?.[0]
            ?.content?.parts
            ?.map(x => x.text)
            .join('\n')
          ||
          'AI analysis unavailable'
      });

    } catch (e) {
      res
        .status(502)
        .json({
          error:
            e.message
        });
    }
  }
);


// Excel export
app.get(
  '/api/export',
  auth,
  async (req, res) => {
    try {
      const pid =
        await portfolioId(
          req.user.id
        );


      const {
        data,
        error
      } =
        await admin
          .from('holdings')
          .select(
            '*,companies(*)'
          )
          .eq(
            'portfolio_id',
            pid
          );


      if (error) {
        throw error;
      }


      const wb =
        new ExcelJS.Workbook();


      const ws =
        wb.addWorksheet(
          'Portfolio'
        );


      ws.columns = [
        'Company',
        'Symbol',
        'BSE Code',
        'Quantity',
        'Average Buy Price',
        'Current Price',
        'Invested Amount',
        'Market Value',
        'P&L',
        'P&L %',
        'Data Status'
      ].map(x => ({
        header: x,
        key: x,
        width: 20
      }));


      for (
        const x of data || []
      ) {
        const s =
          x.snapshot || {};


        ws.addRow({
          Company:
            x.companies
              ?.company_name ||
            x.company_name_input,

          Symbol:
            x.companies
              ?.symbol,

          'BSE Code':
            s.bseCode || '',

          Quantity:
            x.quantity,

          'Average Buy Price':
            x.average_buy_price,

          'Current Price':
            s.currentPrice,

          'Invested Amount':
            s.investedAmount,

          'Market Value':
            s.marketValue,

          'P&L':
            s.pnl,

          'P&L %':
            s.pnlPct,

          'Data Status':
            s.dataStatus
        });
      }


      res.setHeader(
        'Content-Disposition',
        'attachment; filename="Growfolio_Portfolio.xlsx"'
      );


      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );


      await wb.xlsx.write(res);

      res.end();

    } catch (e) {
      res
        .status(500)
        .json({
          error:
            e.message
        });
    }
  }
);


// Root page
app.get(
  '/',
  (req, res) => {
    res.sendFile(
      process.cwd() +
      '/index.html'
    );
  }
);


app.listen(
  port,
  '0.0.0.0',
  () =>
    console.log(
      `Growfolio running on port ${port}`
    )
);
