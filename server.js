import "dotenv/config";

import express from "express";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import ExcelJS from "exceljs";

import {
  createClient
} from "@supabase/supabase-js";

import {
  searchCompany,
  quote,
  history
} from "./market-data.js";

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
} from "./finance.js";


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
    limit: "1mb"
  })
);


app.use(
  "/api",
  rateLimit({
    windowMs: 60000,
    limit: 100
  })
);


/*
 * Your GitHub files are directly
 * in the repository root.
 */
app.use(
  express.static(".")
);


const supabaseUrl =
  process.env.SUPABASE_URL;


const supabaseAnonKey =
  process.env.SUPABASE_ANON_KEY;


/*
 * Public Supabase client.
 *
 * This validates authentication
 * tokens.
 */
const publicSupabase =
  supabaseUrl &&
  supabaseAnonKey

    ? createClient(
        supabaseUrl,
        supabaseAnonKey,
        {
          auth: {
            persistSession: false,
            autoRefreshToken: false
          }
        }
      )

    : null;


/*
 * Create a database client carrying
 * the current user's JWT.
 *
 * Supabase RLS therefore controls
 * access to portfolios and holdings.
 */
function userDatabase(token) {
  return createClient(
    supabaseUrl,
    supabaseAnonKey,
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false
      },

      global: {
        headers: {
          Authorization:
            `Bearer ${token}`
        }
      }
    }
  );
}


/*
 * Authentication middleware.
 */
async function auth(
  req,
  res,
  next
) {
  if (!publicSupabase) {
    return res
      .status(503)
      .json({
        error:
          "Supabase is not configured"
      });
  }


  const token =
    (
      req.headers.authorization ||
      ""
    )
      .replace(
        /^Bearer\s+/i,
        ""
      )
      .trim();


  if (!token) {
    return res
      .status(401)
      .json({
        error:
          "Login required"
      });
  }


  const {
    data,
    error
  } =
    await publicSupabase
      .auth
      .getUser(token);


  if (
    error ||
    !data?.user
  ) {
    return res
      .status(401)
      .json({
        error:
          "Invalid session"
      });
  }


  req.user =
    data.user;


  req.token =
    token;


  req.db =
    userDatabase(token);


  next();
}


/*
 * Get or create the logged-in
 * user's portfolio.
 */
async function portfolioId(
  db,
  uid
) {
  const {
    data,
    error
  } =
    await db
      .from("portfolios")
      .select("id")
      .eq(
        "user_id",
        uid
      )
      .limit(1)
      .maybeSingle();


  if (error) {
    throw error;
  }


  if (data) {
    return data.id;
  }


  const created =
    await db
      .from("portfolios")
      .insert({
        user_id:
          uid,

        name:
          "My Portfolio"
      })
      .select("id")
      .single();


  if (created.error) {
    throw created.error;
  }


  return created.data.id;
}


/*
 * Audit helper.
 */
async function audit(
  db,
  uid,
  action,
  resourceType = "portfolio",
  resourceId = null,
  metadata = {}
) {
  try {
    const {
      error
    } =
      await db
        .from("audit_logs")
        .insert({
          user_id:
            uid,

          action,

          resource_type:
            resourceType,

          resource_id:
            resourceId,

          description:
            action,

          status:
            "SUCCESS",

          metadata
        });


    if (error) {
      console.error(
        "Audit log failed:",
        error.message
      );
    }

  } catch (error) {
    console.error(
      "Audit log failed:",
      error.message
    );
  }
}


/*
 * Company resolution + deterministic
 * financial calculations.
 */
async function enrich(row) {
  const matches =
    await searchCompany(
      row.companyName
    );


  if (!matches.length) {
    return {
      ...row,

      status:
        "not_found",

      matches: []
    };
  }


  if (matches.length !== 1) {
    return {
      ...row,

      status:
        "ambiguous",

      matches
    };
  }


  const company =
    matches[0];


  const [
    currentQuote,
    stockHistory,
    niftyHistory
  ] =
    await Promise.all([
      quote(
        company.symbol
      ),

      history(
        company.symbol
      ),

      history(
        "^NSEI"
      )
    ]);


  const stockReturns =
    dailyReturns(
      stockHistory
    );


  const niftyReturns =
    dailyReturns(
      niftyHistory
    );


  const currentPrice =
    currentQuote.value;


  return {
    ...row,
    ...company,

    currentPrice,

    investedAmount:
      investedAmount(
        row.quantity,
        row.averageBuyPrice
      ),

    marketValue:
      marketValue(
        row.quantity,
        currentPrice
      ),

    pnl:
      pnl(
        row.quantity,
        row.averageBuyPrice,
        currentPrice
      ),

    pnlPct:
      pnlPct(
        row.averageBuyPrice,
        currentPrice
      ),

    oneYearReturn:
      oneYearReturn(
        stockHistory
      ),

    cagr:
      cagr(
        stockHistory
      ),

    volatility:
      volatility(
        stockReturns
      ),

    beta:
      beta(
        stockReturns,
        niftyReturns
      ),

    maxDrawdown:
      maxDrawdown(
        stockHistory
      ),

    dataStatus:
      currentQuote.status,

    source:
      currentQuote.source,

    sourceUrl:
      currentQuote.sourceUrl,

    retrievedAt:
      currentQuote.retrievedAt,

    status:
      "ready"
  };
}


/*
 * Public browser configuration.
 *
 * Only public Supabase credentials
 * are exposed.
 */
app.get(
  "/api/config",
  (req, res) => {
    res.json({
      supabaseUrl:
        supabaseUrl || "",

      supabaseAnonKey:
        supabaseAnonKey || ""
    });
  }
);


/*
 * Health check.
 */
app.get(
  "/api/health",
  (req, res) => {
    res.json({
      ok: true,

      time:
        new Date()
          .toISOString()
    });
  }
);


/*
 * Get logged-in user's portfolio.
 */
app.get(
  "/api/portfolio",
  auth,
  async (req, res) => {
    try {
      const pid =
        await portfolioId(
          req.db,
          req.user.id
        );


      const {
        data,
        error
      } =
        await req.db
          .from("holdings")
          .select(
            "*,companies(*)"
          )
          .eq(
            "portfolio_id",
            pid
          )
          .order(
            "created_at",
            {
              ascending: true
            }
          );


      if (error) {
        throw error;
      }


      const holdings =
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
                ?.symbol ||
              x.snapshot?.symbol,

            exchange:
              x.companies
                ?.exchange ||
              x.snapshot?.exchange,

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
        holdings,

        totals:
          portfolioTotals(
            holdings
          )
      });

    } catch (error) {
      console.error(
        "Portfolio error:",
        error
      );


      res
        .status(500)
        .json({
          error:
            error.message
        });
    }
  }
);


/*
 * Resolve company from:
 *
 * Company Name
 * Quantity
 * Average Buy Price
 *
 * Nothing else is required.
 */
app.post(
  "/api/resolve",
  auth,
  async (req, res) => {
    try {
      const {
        companyName,
        quantity,
        averageBuyPrice
      } =
        req.body || {};


      const company =
        String(
          companyName || ""
        )
          .trim();


      const qty =
        Number(quantity);


      const avg =
        Number(
          averageBuyPrice
        );


      if (!company) {
        return res
          .status(400)
          .json({
            error:
              "Company Name is required"
          });
      }


      if (
        !Number.isFinite(qty) ||
        qty <= 0
      ) {
        return res
          .status(400)
          .json({
            error:
              "Quantity must be greater than 0"
          });
      }


      if (
        !Number.isFinite(avg) ||
        avg <= 0
      ) {
        return res
          .status(400)
          .json({
            error:
              "Average Buy Price must be greater than 0"
          });
      }


      const result =
        await enrich({
          companyName:
            company,

          quantity:
            qty,

          averageBuyPrice:
            avg
        });


      res.json(result);

    } catch (error) {
      console.error(
        "Resolve error:",
        error
      );


      res
        .status(502)
        .json({
          error:
            error.message
        });
    }
  }
);


/*
 * Save holding.
 */
app.post(
  "/api/holdings",
  auth,
  async (req, res) => {
    try {
      const x =
        req.body;


      if (
        !x ||
        x.status !==
        "ready"
      ) {
        return res
          .status(400)
          .json({
            error:
              "Resolve the company first"
          });
      }


      /*
       * Check shared company identity.
       */
      let {
        data: company,
        error: findError
      } =
        await req.db
          .from("companies")
          .select("id")
          .eq(
            "symbol",
            x.symbol
          )
          .eq(
            "exchange",
            x.exchange
          )
          .maybeSingle();


      if (findError) {
        throw findError;
      }


      /*
       * Add company identity when this
       * company isn't cached yet.
       */
      if (!company) {
        const createdCompany =
          await req.db
            .from("companies")
            .insert({
              company_name:
                x.companyName,

              symbol:
                x.symbol,

              exchange:
                x.exchange,

              sector:
                x.sector ||
                null,

              industry:
                x.industry ||
                null
            })
            .select("id")
            .single();


        if (
          createdCompany.error
        ) {
          throw createdCompany.error;
        }


        company =
          createdCompany.data;
      }


      const pid =
        await portfolioId(
          req.db,
          req.user.id
        );


      const snapshot = {
        symbol:
          x.symbol,

        exchange:
          x.exchange,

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
          x.source,

        sourceUrl:
          x.sourceUrl,

        retrievedAt:
          x.retrievedAt
      };


      const createdHolding =
        await req.db
          .from("holdings")
          .insert({
            portfolio_id:
              pid,

            company_id:
              company.id,

            company_name_input:
              x.companyName,

            quantity:
              x.quantity,

            average_buy_price:
              x.averageBuyPrice,

            snapshot
          })
          .select("id")
          .single();


      if (
        createdHolding.error
      ) {
        throw createdHolding.error;
      }


      await audit(
        req.db,
        req.user.id,
        "HOLDING_ADDED",
        "holding",
        createdHolding.data.id,
        {
          symbol:
            x.symbol,

          exchange:
            x.exchange
        }
      );


      res.json({
        ok: true,

        id:
          createdHolding.data.id
      });

    } catch (error) {
      console.error(
        "Holding save error:",
        error
      );


      res
        .status(500)
        .json({
          error:
            error.message
        });
    }
  }
);


/*
 * Remove holding.
 */
app.delete(
  "/api/holdings/:id",
  auth,
  async (req, res) => {
    try {
      const pid =
        await portfolioId(
          req.db,
          req.user.id
        );


      const {
        error
      } =
        await req.db
          .from("holdings")
          .delete()
          .eq(
            "id",
            req.params.id
          )
          .eq(
            "portfolio_id",
            pid
          );


      if (error) {
        throw error;
      }


      await audit(
        req.db,
        req.user.id,
        "HOLDING_REMOVED",
        "holding",
        req.params.id
      );


      res.json({
        ok: true
      });

    } catch (error) {
      console.error(
        "Delete error:",
        error
      );


      res
        .status(500)
        .json({
          error:
            error.message
        });
    }
  }
);


/*
 * Growfolio AI.
 */
app.post(
  "/api/ai",
  auth,
  async (req, res) => {
    const key =
      process.env
        .GEMINI_API_KEY;


    if (!key) {
      return res
        .status(503)
        .json({
          error:
            "Gemini is not configured"
        });
    }


    try {
      const model =
        process.env
          .GEMINI_MODEL ||
        "gemini-2.0-flash";


      const response =
        await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`,
          {
            method:
              "POST",

            headers: {
              "content-type":
                "application/json"
            },

            body:
              JSON.stringify({
                systemInstruction: {
                  parts: [{
                    text:
                      "You are Growfolio AI, an Indian equity portfolio research assistant. Use only supplied structured portfolio data for numerical financial claims. Never invent prices, ratios, returns, financial statements, news, beta, volatility, drawdown or P&L. Never change deterministic calculations supplied by Growfolio. If information is unavailable, explicitly state that it is unavailable. Distinguish historical observations from predictions. Do not guarantee future returns."
                  }]
                },

                contents: [{
                  role:
                    "user",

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


      const result =
        await response.json();


      if (!response.ok) {
        throw new Error(
          result.error
            ?.message ||
          "Gemini request failed"
        );
      }


      const text =
        result
          .candidates?.[0]
          ?.content
          ?.parts
          ?.map(
            part =>
              part.text
          )
          .filter(Boolean)
          .join("\n")
        ||
        "AI analysis unavailable";


      await audit(
        req.db,
        req.user.id,
        "AI_ANALYSIS_REQUESTED"
      );


      res.json({
        text
      });

    } catch (error) {
      console.error(
        "Gemini error:",
        error
      );


      res
        .status(502)
        .json({
          error:
            error.message
        });
    }
  }
);


/*
 * Excel export.
 */
app.get(
  "/api/export",
  auth,
  async (req, res) => {
    try {
      const pid =
        await portfolioId(
          req.db,
          req.user.id
        );


      const {
        data,
        error
      } =
        await req.db
          .from("holdings")
          .select(
            "*,companies(*)"
          )
          .eq(
            "portfolio_id",
            pid
          );


      if (error) {
        throw error;
      }


      const workbook =
        new ExcelJS.Workbook();


      const sheet =
        workbook
          .addWorksheet(
            "Portfolio"
          );


      sheet.columns = [
        {
          header:
            "Company",
          key:
            "company",
          width:
            28
        },

        {
          header:
            "Symbol",
          key:
            "symbol",
          width:
            16
        },

        {
          header:
            "Exchange",
          key:
            "exchange",
          width:
            12
        },

        {
          header:
            "Quantity",
          key:
            "quantity",
          width:
            12
        },

        {
          header:
            "Average Buy Price",
          key:
            "averageBuyPrice",
          width:
            20
        },

        {
          header:
            "Current Price",
          key:
            "currentPrice",
          width:
            18
        },

        {
          header:
            "Invested Amount",
          key:
            "investedAmount",
          width:
            20
        },

        {
          header:
            "Market Value",
          key:
            "marketValue",
          width:
            20
        },

        {
          header:
            "P&L",
          key:
            "pnl",
          width:
            18
        },

        {
          header:
            "P&L %",
          key:
            "pnlPct",
          width:
            14
        },

        {
          header:
            "Data Status",
          key:
            "dataStatus",
          width:
            18
        }
      ];


      for (
        const x of data || []
      ) {
        const snapshot =
          x.snapshot || {};


        sheet.addRow({
          company:
            x.companies
              ?.company_name ||
            x.company_name_input,

          symbol:
            x.companies
              ?.symbol ||
            snapshot.symbol,

          exchange:
            x.companies
              ?.exchange ||
            snapshot.exchange,

          quantity:
            Number(
              x.quantity
            ),

          averageBuyPrice:
            Number(
              x.average_buy_price
            ),

          currentPrice:
            snapshot.currentPrice,

          investedAmount:
            snapshot.investedAmount,

          marketValue:
            snapshot.marketValue,

          pnl:
            snapshot.pnl,

          pnlPct:
            snapshot.pnlPct,

          dataStatus:
            snapshot.dataStatus
        });
      }


      sheet.getRow(1)
        .font = {
          bold: true
        };


      res.setHeader(
        "Content-Disposition",
        'attachment; filename="Growfolio_Portfolio.xlsx"'
      );


      res.setHeader(
        "Content-Type",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      );


      await workbook.xlsx
        .write(res);


      res.end();

    } catch (error) {
      console.error(
        "Export error:",
        error
      );


      res
        .status(500)
        .json({
          error:
            error.message
        });
    }
  }
);


/*
 * Homepage.
 */
app.get(
  "/",
  (req, res) => {
    res.sendFile(
      process.cwd() +
      "/index.html"
    );
  }
);


app.listen(
  port,
  "0.0.0.0",
  () => {
    console.log(
      `Growfolio running on port ${port}`
    );
  }
);
