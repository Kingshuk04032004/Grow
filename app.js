let sb;

let session;

let portfolio = {
  holdings: [],
  totals: {}
};

let importRows = [];

let chart;


const $ =
  selector =>
    document.querySelector(
      selector
    );


const money =
  value =>
    value == null
      ? "Data unavailable"
      : new Intl.NumberFormat(
          "en-IN",
          {
            style:
              "currency",

            currency:
              "INR",

            maximumFractionDigits:
              0
          }
        )
          .format(value);


const num =
  (value, digits = 2) =>
    value == null
      ? "—"
      : Number(value)
          .toFixed(digits);


function toast(message) {
  const element =
    $("#toast");

  element.textContent =
    message;

  element.style.display =
    "block";


  setTimeout(
    () => {
      element.style.display =
        "none";
    },
    3000
  );
}


/*
 * Growfolio API helper.
 */
async function api(
  path,
  options = {}
) {
  const token =
    (
      await sb?.auth
        .getSession()
    )
      ?.data
      ?.session
      ?.access_token;


  const response =
    await fetch(
      path,
      {
        ...options,

        headers: {
          "content-type":
            "application/json",

          ...(token
            ? {
                authorization:
                  `Bearer ${token}`
              }
            : {}),

          ...(options.headers || {})
        }
      }
    );


  if (!response.ok) {
    let body = {};

    try {
      body =
        await response.json();
    } catch {}


    throw new Error(
      body.error ||
      `Request failed ${response.status}`
    );
  }


  const contentType =
    response.headers
      .get("content-type") ||
    "";


  if (
    contentType.includes(
      "application/json"
    )
  ) {
    return response.json();
  }


  return response;
}


/*
 * Start Growfolio.
 */
async function init() {
  try {
    const config =
      await fetch(
        "/api/config"
      )
        .then(
          response =>
            response.json()
        );


    if (
      config.supabaseUrl &&
      config.supabaseAnonKey
    ) {
      sb =
        window.supabase
          .createClient(
            config.supabaseUrl,
            config.supabaseAnonKey
          );


      session =
        (
          await sb.auth
            .getSession()
        )
          .data
          .session;


      sb.auth
        .onAuthStateChange(
          (_event, newSession) => {
            session =
              newSession;

            renderAuth();


            if (session) {
              loadPortfolio();
            }
          }
        );
    }


    bind();

    renderAuth();


    if (session) {
      show(
        "overview"
      );

      loadPortfolio();

    } else {
      show(
        "auth"
      );
    }

  } catch (error) {
    toast(
      "Growfolio configuration failed."
    );
  }
}


/*
 * UI event handlers.
 */
function bind() {
  document
    .querySelectorAll(
      "[data-view]"
    )
    .forEach(
      button => {
        button.onclick =
          event => {
            event.preventDefault();

            show(
              button.dataset.view
            );
          };
      }
    );


  $("#theme").onclick =
    () => {
      document.body
        .classList
        .toggle(
          "dark"
        );


      if (
        portfolio.holdings
          ?.length
      ) {
        drawChart();
      }
    };


  $("#authBtn").onclick =
    async () => {
      if (session) {
        await sb.auth
          .signOut();


        session =
          null;


        portfolio = {
          holdings: [],
          totals: {}
        };


        renderAuth();

        show(
          "auth"
        );

      } else {
        show(
          "auth"
        );
      }
    };


  $("#login").onclick =
    login;


  $("#signup").onclick =
    signup;


  $("#reset").onclick =
    reset;


  $("#resolve").onclick =
    resolve;


  $("#askAi").onclick =
    askAI;


  $("#exportBtn").onclick =
    exportExcel;


  $("#importBtn").onclick =
    () =>
      $("#excelFile")
        .click();


  $("#excelFile").onchange =
    readPortfolioFile;


  $("#cancelImport").onclick =
    clearImport;


  $("#confirmImport").onclick =
    confirmImport;
}


/*
 * Page navigation.
 */
function show(id) {
  document
    .querySelectorAll(
      ".view,#auth"
    )
    .forEach(
      element =>
        element.classList
          .add(
            "hidden"
          )
    );


  $(`#${id}`)
    ?.classList
    .remove(
      "hidden"
    );
}


/*
 * Login button state.
 */
function renderAuth() {
  $("#authBtn")
    .textContent =
    session
      ? "Logout"
      : "Login";
}


/*
 * Login.
 */
async function login() {
  if (!sb) {
    $("#authMsg")
      .textContent =
      "Supabase is not configured.";

    return;
  }


  const email =
    $("#email")
      .value
      .trim();


  const password =
    $("#password")
      .value;


  if (
    !email ||
    !password
  ) {
    $("#authMsg")
      .textContent =
      "Enter your email and password.";

    return;
  }


  const {
    error
  } =
    await sb.auth
      .signInWithPassword({
        email,
        password
      });


  $("#authMsg")
    .textContent =
    error?.message ||
    "Logged in";


  if (!error) {
    show(
      "overview"
    );

    await loadPortfolio();
  }
}


/*
 * Signup.
 */
async function signup() {
  if (!sb) {
    $("#authMsg")
      .textContent =
      "Supabase is not configured.";

    return;
  }


  const email =
    $("#email")
      .value
      .trim();


  const password =
    $("#password")
      .value;


  const fullName =
    $("#name")
      .value
      .trim();


  if (
    !email ||
    !password
  ) {
    $("#authMsg")
      .textContent =
      "Email and password are required.";

    return;
  }


  const {
    error
  } =
    await sb.auth
      .signUp({
        email,
        password,

        options: {
          data: {
            full_name:
              fullName
          },

          emailRedirectTo:
            location.origin
        }
      });


  $("#authMsg")
    .textContent =
    error?.message ||
    "Account created. Check your email if confirmation is enabled.";
}


/*
 * Password reset.
 */
async function reset() {
  if (!sb) {
    return;
  }


  const email =
    $("#email")
      .value
      .trim();


  if (!email) {
    $("#authMsg")
      .textContent =
      "Enter your email first.";

    return;
  }


  const {
    error
  } =
    await sb.auth
      .resetPasswordForEmail(
        email,
        {
          redirectTo:
            location.origin
        }
      );


  $("#authMsg")
    .textContent =
    error?.message ||
    "Password reset email sent.";
}


/*
 * Load portfolio.
 */
async function loadPortfolio() {
  try {
    portfolio =
      await api(
        "/api/portfolio"
      );


    renderPortfolio();

  } catch (error) {
    toast(
      error.message
    );
  }
}


/*
 * Portfolio dashboard.
 */
function renderPortfolio() {
  const totals =
    portfolio.totals || {};


  const cards = [
    [
      "TOTAL INVESTED",
      money(
        totals.invested
      )
    ],

    [
      "CURRENT VALUE",
      money(
        totals.value
      )
    ],

    [
      "TOTAL P&L",
      money(
        totals.pnl
      )
    ],

    [
      "P&L %",
      totals.pnlPct == null
        ? "—"
        : `${num(
            totals.pnlPct
          )}%`
    ],

    [
      "HOLDINGS",
      totals.count ?? 0
    ]
  ];


  $("#kpis")
    .innerHTML =
    cards
      .map(
        ([label, value]) => `
          <div class="kpi">

            <small>
              ${label}
            </small>

            <b>
              ${value}
            </b>

          </div>
        `
      )
      .join("");


  const holdings =
    portfolio.holdings ||
    [];


  $("#holdingRows")
    .innerHTML =
    holdings
      .map(
        holding => `
          <tr>

            <td>

              <b>
                ${
                  holding.companyName ||
                  "—"
                }
              </b>

              <br>

              <small>
                ${
                  holding.symbol ||
                  ""
                }

                ${
                  holding.exchange
                    ? ` · ${holding.exchange}`
                    : ""
                }
              </small>

            </td>


            <td>
              ${
                holding.quantity
              }
            </td>


            <td>
              ${money(
                holding.averageBuyPrice
              )}
            </td>


            <td>
              ${money(
                holding.currentPrice
              )}
            </td>


            <td>
              ${money(
                holding.marketValue
              )}
            </td>


            <td
              class="${
                Number(
                  holding.pnl
                ) >= 0
                  ? "positive"
                  : "negative"
              }">

              ${money(
                holding.pnl
              )}

            </td>


            <td
              class="${
                Number(
                  holding.pnlPct
                ) >= 0
                  ? "positive"
                  : "negative"
              }">

              ${
                holding.pnlPct == null
                  ? "—"
                  : `${num(
                      holding.pnlPct
                    )}%`
              }

            </td>


            <td>
              ${
                holding.beta == null
                  ? "—"
                  : num(
                      holding.beta
                    )
              }
            </td>


            <td>
              ${
                holding.volatility == null
                  ? "—"
                  : `${num(
                      holding.volatility
                    )}%`
              }
            </td>


            <td>
              ${
                holding.maxDrawdown == null
                  ? "—"
                  : `${num(
                      holding.maxDrawdown
                    )}%`
              }
            </td>


            <td>

              <span class="badge">
                ${
                  holding.dataStatus ||
                  "unavailable"
                }
              </span>

            </td>


            <td>

              <button
                onclick="removeHolding('${holding.id}')">

                Remove

              </button>

            </td>

          </tr>
        `
      )
      .join("")

    ||

    `
      <tr>

        <td colspan="12">
          No holdings yet.
        </td>

      </tr>
    `;


  $("#overviewRows")
    .innerHTML =
    holdings
      .slice(
        0,
        6
      )
      .map(
        holding => `
          <div class="snapshot">

            <b>
              ${
                holding.companyName ||
                holding.symbol ||
                "Holding"
              }
            </b>


            <span>
              ${
                holding.symbol ||
                ""
              }

              ${
                holding.exchange
                  ? ` · ${holding.exchange}`
                  : ""
              }
            </span>


            <div class="snapshotMeta">

              <span>
                ${money(
                  holding.marketValue
                )}
              </span>


              <span
                class="${
                  Number(
                    holding.pnlPct
                  ) >= 0
                    ? "positive"
                    : "negative"
                }">

                ${
                  holding.pnlPct == null
                    ? "—"
                    : `${num(
                        holding.pnlPct
                      )}%`
                }

              </span>

            </div>

          </div>
        `
      )
      .join("")

    ||

    `
      <div
        class="emptyState"
        style="
          position:static;
          align-items:flex-start;
          text-align:left;
        ">

        <b>
          No holdings yet
        </b>

        <span>
          Add your first holding
          manually or import Excel/CSV.
        </span>

      </div>
    `;


  drawChart();
}


/*
 * Allocation chart.
 */
function drawChart() {
  const holdings =
    (
      portfolio.holdings ||
      []
    )
      .filter(
        holding =>
          Number(
            holding.marketValue
          ) > 0
      );


  if (chart) {
    chart.destroy();

    chart = null;
  }


  $("#emptyAllocation")
    .classList
    .toggle(
      "hidden",
      holdings.length > 0
    );


  if (!holdings.length) {
    return;
  }


  const cardColor =
    getComputedStyle(
      document.body
    )
      .getPropertyValue(
        "--card"
      )
      .trim();


  chart =
    new Chart(
      $("#allocation"),
      {
        type:
          "doughnut",

        data: {
          labels:
            holdings.map(
              holding =>
                holding.symbol ||
                holding.companyName
            ),

          datasets: [{
            data:
              holdings.map(
                holding =>
                  holding.marketValue
              ),

            borderWidth:
              2,

            borderColor:
              cardColor
          }]
        },

        options: {
          maintainAspectRatio:
            false,

          cutout:
            "68%",

          plugins: {
            legend: {
              position:
                "bottom",

              labels: {
                usePointStyle:
                  true,

                boxWidth:
                  8,

                padding:
                  18
              }
            }
          }
        }
      }
    );
}


/*
 * Manual holding resolution.
 */
async function resolve() {
  if (!session) {
    show(
      "auth"
    );

    return;
  }


  const companyName =
    $("#company")
      .value
      .trim();


  const quantity =
    Number(
      $("#qty")
        .value
    );


  const averageBuyPrice =
    Number(
      $("#avg")
        .value
    );


  if (!companyName) {
    $("#preview")
      .textContent =
      "Enter a company name.";

    return;
  }


  if (
    !Number.isFinite(
      quantity
    ) ||
    quantity <= 0
  ) {
    $("#preview")
      .textContent =
      "Enter a valid quantity.";

    return;
  }


  if (
    !Number.isFinite(
      averageBuyPrice
    ) ||
    averageBuyPrice <= 0
  ) {
    $("#preview")
      .textContent =
      "Enter a valid average buy price.";

    return;
  }


  $("#preview")
    .innerHTML =
    `
      <div class="preview">
        Identifying company and
        retrieving market history…
      </div>
    `;


  try {
    const result =
      await api(
        "/api/resolve",
        {
          method:
            "POST",

          body:
            JSON.stringify({
              companyName,
              quantity,
              averageBuyPrice
            })
        }
      );


    if (
      result.status ===
      "ambiguous"
    ) {
      const options =
        (
          result.matches ||
          []
        )
          .slice(
            0,
            6
          )
          .map(
            match =>
              `${match.companyName} — ${match.symbol}`
          )
          .join(
            "<br>"
          );


      $("#preview")
        .innerHTML =
        `
          <div class="preview">

            <b>
              Company needs confirmation
            </b>

            <p>
              ${options}
            </p>

            <p>
              Enter a more specific
              company name or exact
              symbol such as
              RELIANCE.NS.
            </p>

          </div>
        `;


      return;
    }


    if (
      result.status !==
      "ready"
    ) {
      $("#preview")
        .innerHTML =
        `
          <div class="preview">
            Company could not be
            identified.
          </div>
        `;

      return;
    }


    $("#preview")
      .innerHTML =
      `
        <div class="preview">

          <b>
            ${result.companyName}
            ·
            ${result.symbol}
          </b>


          <p>
            ${result.exchange}
            ·
            ${result.dataStatus}
            ·
            ${result.source}
          </p>


          <p>

            Current:
            ${money(
              result.currentPrice
            )}

            ·

            P&amp;L:
            ${money(
              result.pnl
            )}

            ·

            Beta:
            ${num(
              result.beta
            )}

            ·

            Volatility:
            ${
              result.volatility == null
                ? "—"
                : `${num(
                    result.volatility
                  )}%`
            }

          </p>


          <button
            class="primary"
            id="confirmAdd">

            Confirm Add

          </button>

        </div>
      `;


    $("#confirmAdd")
      .onclick =
      async () => {
        try {
          await api(
            "/api/holdings",
            {
              method:
                "POST",

              body:
                JSON.stringify(
                  result
                )
            }
          );


          toast(
            "Holding added"
          );


          $("#company")
            .value =
            "";


          $("#qty")
            .value =
            "";


          $("#avg")
            .value =
            "";


          $("#preview")
            .innerHTML =
            "";


          await loadPortfolio();

        } catch (error) {
          toast(
            error.message
          );
        }
      };

  } catch (error) {
    $("#preview")
      .innerHTML =
      `
        <div class="preview">
          ${error.message}
        </div>
      `;
  }
}


/*
 * Remove holding.
 */
window.removeHolding =
  async id => {
    const approved =
      confirm(
        "Remove this holding?"
      );


    if (!approved) {
      return;
    }


    try {
      await api(
        `/api/holdings/${id}`,
        {
          method:
            "DELETE"
        }
      );


      toast(
        "Holding removed"
      );


      await loadPortfolio();

    } catch (error) {
      toast(
        error.message
      );
    }
  };


/*
 * Reset import.
 */
function clearImport() {
  importRows = [];


  $("#excelFile")
    .value =
    "";


  $("#importPanel")
    .classList
    .add(
      "hidden"
    );


  $("#importRows")
    .innerHTML =
    "";


  $("#importSummary")
    .innerHTML =
    "";


  $("#importProgress")
    .textContent =
    "";
}


/*
 * Read Excel or CSV.
 */
async function readPortfolioFile(
  event
) {
  if (!session) {
    show(
      "auth"
    );

    return;
  }


  const file =
    event.target
      .files?.[0];


  if (!file) {
    return;
  }


  if (
    !/\.(xlsx|xls|csv)$/i
      .test(
        file.name
      )
  ) {
    toast(
      "Please select an Excel or CSV file."
    );

    return;
  }


  try {
    const data =
      await file.arrayBuffer();


    const workbook =
      XLSX.read(
        data,
        {
          type:
            "array",

          cellFormula:
            false
        }
      );


    const worksheet =
      workbook.Sheets[
        workbook.SheetNames[0]
      ];


    const rows =
      XLSX.utils
        .sheet_to_json(
          worksheet,
          {
            defval:
              null,

            raw:
              true
          }
        );


    importRows =
      rows.map(
        (row, index) => {
          const companyName =
            String(
              row[
                "Company Name"
              ] ??
              ""
            )
              .trim();


          const quantity =
            Number(
              row[
                "Quantity"
              ]
            );


          const averageBuyPrice =
            Number(
              row[
                "Average Buy Price"
              ]
            );


          let error =
            "";


          if (!companyName) {
            error =
              "Blank company name";

          } else if (
            !Number.isFinite(
              quantity
            ) ||
            quantity <= 0
          ) {
            error =
              "Quantity must be greater than 0";

          } else if (
            !Number.isFinite(
              averageBuyPrice
            ) ||
            averageBuyPrice <= 0
          ) {
            error =
              "Average Buy Price must be greater than 0";
          }


          return {
            row:
              index + 2,

            companyName,

            quantity,

            averageBuyPrice,

            error
          };
        }
      );


    renderImportPreview();


    $("#importPanel")
      .classList
      .remove(
        "hidden"
      );

  } catch (error) {
    console.error(error);

    toast(
      "Could not read portfolio file."
    );
  }
}


/*
 * Render file validation preview.
 */
function renderImportPreview() {
  const valid =
    importRows
      .filter(
        row =>
          !row.error
      )
      .length;


  const invalid =
    importRows.length -
    valid;


  $("#importSummary")
    .innerHTML =
    `
      <span>
        ${importRows.length}
        rows
      </span>

      <span class="import-ok">
        ${valid}
        ready
      </span>

      <span class="import-bad">
        ${invalid}
        need attention
      </span>
    `;


  $("#importRows")
    .innerHTML =
    importRows
      .map(
        row => `
          <tr>

            <td>
              ${row.row}
            </td>

            <td>
              ${
                row.companyName ||
                "—"
              }
            </td>

            <td>
              ${
                Number.isFinite(
                  row.quantity
                )
                  ? row.quantity
                  : "—"
              }
            </td>

            <td>
              ${
                Number.isFinite(
                  row.averageBuyPrice
                )
                  ? money(
                      row.averageBuyPrice
                    )
                  : "—"
              }
            </td>

            <td
              class="${
                row.error
                  ? "import-bad"
                  : "import-ok"
              }">

              ${
                row.error ||
                "Ready"
              }

            </td>

          </tr>
        `
      )
      .join("");


  $("#confirmImport")
    .disabled =
    valid === 0;
}


/*
 * Resolve and import each valid row.
 */
async function confirmImport() {
  const validRows =
    importRows
      .filter(
        row =>
          !row.error
      );


  if (!validRows.length) {
    return;
  }


  $("#confirmImport")
    .disabled =
    true;


  let added =
    0;


  let failed =
    0;


  for (
    let index = 0;
    index < validRows.length;
    index++
  ) {
    const row =
      validRows[index];


    $("#importProgress")
      .textContent =
      `Processing ${index + 1} of ${validRows.length}: ${row.companyName}`;


    try {
      const resolved =
        await api(
          "/api/resolve",
          {
            method:
              "POST",

            body:
              JSON.stringify({
                companyName:
                  row.companyName,

                quantity:
                  row.quantity,

                averageBuyPrice:
                  row.averageBuyPrice
              })
          }
        );


      if (
        resolved.status !==
        "ready"
      ) {
        row.error =
          resolved.status ===
          "ambiguous"
            ? "Company needs confirmation"
            : "Company not found";

        failed++;

        continue;
      }


      await api(
        "/api/holdings",
        {
          method:
            "POST",

          body:
            JSON.stringify(
              resolved
            )
        }
      );


      row.error =
        "";

      row.imported =
        true;


      added++;

    } catch (error) {
      row.error =
        error.message;

      failed++;
    }
  }


  /*
   * Show post-resolution results.
   */
  $("#importRows")
    .innerHTML =
    importRows
      .map(
        row => `
          <tr>

            <td>
              ${row.row}
            </td>

            <td>
              ${row.companyName}
            </td>

            <td>
              ${row.quantity}
            </td>

            <td>
              ${money(
                row.averageBuyPrice
              )}
            </td>

            <td
              class="${
                row.imported
                  ? "import-ok"
                  : row.error
                    ? "import-bad"
                    : ""
              }">

              ${
                row.imported
                  ? "Imported"
                  : row.error ||
                    "Ready"
              }

            </td>

          </tr>
        `
      )
      .join("");


  $("#importSummary")
    .innerHTML =
    `
      <span>
        ${importRows.length}
        rows
      </span>

      <span class="import-ok">
        ${added}
        imported
      </span>

      <span class="import-bad">
        ${failed}
        need review
      </span>
    `;


  $("#importProgress")
    .textContent =
    failed
      ? `Imported ${added}. ${failed} need review.`
      : `Successfully imported ${added} holdings.`;


  $("#confirmImport")
    .disabled =
    false;


  await loadPortfolio();


  if (!failed) {
    setTimeout(
      clearImport,
      1500
    );
  }
}


/*
 * Growfolio AI.
 */
async function askAI() {
  if (!session) {
    show(
      "auth"
    );

    return;
  }


  if (
    !portfolio.holdings
      ?.length
  ) {
    $("#aiAnswer")
      .textContent =
      "Add at least one holding before requesting portfolio analysis.";

    return;
  }


  const question =
    $("#aiPrompt")
      .value
      .trim();


  $("#aiAnswer")
    .textContent =
    "Analyzing your portfolio…";


  try {
    const result =
      await api(
        "/api/ai",
        {
          method:
            "POST",

          body:
            JSON.stringify({
              question:
                question ||
                "Summarize my portfolio, concentration, gains, losses and historical risk.",

              portfolio
            })
        }
      );


    $("#aiAnswer")
      .textContent =
      result.text;

  } catch (error) {
    $("#aiAnswer")
      .textContent =
      error.message;
  }
}


/*
 * Portfolio export.
 */
async function exportExcel() {
  if (!session) {
    show(
      "auth"
    );

    return;
  }


  try {
    const response =
      await api(
        "/api/export"
      );


    const blob =
      await response.blob();


    const url =
      URL.createObjectURL(
        blob
      );


    const link =
      document
        .createElement(
          "a"
        );


    link.href =
      url;


    link.download =
      "Growfolio_Portfolio.xlsx";


    document.body
      .appendChild(
        link
      );


    link.click();


    link.remove();


    URL.revokeObjectURL(
      url
    );

  } catch (error) {
    toast(
      error.message
    );
  }
}


init();
