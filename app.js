let sb;

let session;

let portfolio = {
  holdings: [],
  totals: {}
};

let importRows = [];

let chart;


const $ =
  s =>
    document.querySelector(s);


const money =
  n =>
    n == null
      ? 'Data unavailable'
      : new Intl.NumberFormat(
          'en-IN',
          {
            style: 'currency',
            currency: 'INR',
            maximumFractionDigits: 0
          }
        ).format(n);


const num =
  (n, d = 2) =>
    n == null
      ? '—'
      : Number(n).toFixed(d);


const toast =
  message => {
    const t =
      $('#toast');

    t.textContent =
      message;

    t.style.display =
      'block';

    setTimeout(
      () => {
        t.style.display =
          'none';
      },
      2500
    );
  };


// API helper
async function api(
  path,
  opt = {}
) {
  const token =
    (await sb?.auth
      .getSession())
      ?.data
      ?.session
      ?.access_token;


  const r =
    await fetch(
      path,
      {
        ...opt,

        headers: {
          'content-type':
            'application/json',

          ...(token
            ? {
                authorization:
                  `Bearer ${token}`
              }
            : {}),

          ...(opt.headers || {})
        }
      }
    );


  if (!r.ok) {
    let e = {};

    try {
      e =
        await r.json();
    } catch {}


    throw new Error(
      e.error ||
      `Request failed ${r.status}`
    );
  }


  return r.headers
    .get('content-type')
    ?.includes('json')
      ? r.json()
      : r;
}


// Initialize
async function init() {
  try {
    const c =
      await fetch(
        '/api/config'
      ).then(
        r => r.json()
      );


    if (
      c.supabaseUrl &&
      c.supabaseAnonKey
    ) {
      sb =
        window.supabase
          .createClient(
            c.supabaseUrl,
            c.supabaseAnonKey
          );


      session =
        (await sb.auth
          .getSession())
          .data
          .session;


      sb.auth
        .onAuthStateChange(
          (_event, s) => {
            session = s;

            renderAuth();

            if (s) {
              loadPortfolio();
            }
          }
        );
    }


    renderAuth();

    bind();


    if (session) {
      show('overview');
      loadPortfolio();
    } else {
      show('auth');
    }

  } catch (e) {
    toast(
      'Growfolio configuration error'
    );
  }
}


// Bind controls
function bind() {
  document
    .querySelectorAll(
      '[data-view]'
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


  $('#theme').onclick =
    () => {
      document.body
        .classList
        .toggle('dark');

      if (
        portfolio.holdings
          ?.length
      ) {
        drawChart();
      }
    };


  $('#authBtn').onclick =
    async () => {
      if (session) {
        await sb.auth
          .signOut();

        session = null;

        portfolio = {
          holdings: [],
          totals: {}
        };

        renderAuth();

        show('auth');
      } else {
        show('auth');
      }
    };


  $('#login').onclick =
    login;

  $('#signup').onclick =
    signup;

  $('#reset').onclick =
    reset;

  $('#resolve').onclick =
    resolve;

  $('#askAi').onclick =
    askAI;

  $('#exportBtn').onclick =
    exportExcel;

  $('#importBtn').onclick =
    () =>
      $('#excelFile')
        .click();

  $('#excelFile').onchange =
    readExcel;

  $('#cancelImport').onclick =
    clearImport;

  $('#confirmImport').onclick =
    confirmImport;
}


// Navigation
function show(id) {
  document
    .querySelectorAll(
      '.view,#auth'
    )
    .forEach(
      x =>
        x.classList
          .add('hidden')
    );


  $(`#${id}`)
    ?.classList
    .remove('hidden');
}


// Auth UI
function renderAuth() {
  $('#authBtn')
    .textContent =
    session
      ? 'Logout'
      : 'Login';
}


// Login
async function login() {
  if (!sb) {
    $('#authMsg')
      .textContent =
      'Supabase is not configured.';
    return;
  }


  const {
    error
  } =
    await sb.auth
      .signInWithPassword({
        email:
          $('#email').value,

        password:
          $('#password').value
      });


  $('#authMsg')
    .textContent =
    error?.message ||
    'Logged in';


  if (!error) {
    show('overview');

    loadPortfolio();
  }
}


// Signup
async function signup() {
  if (!sb) {
    $('#authMsg')
      .textContent =
      'Supabase is not configured.';
    return;
  }


  const {
    error
  } =
    await sb.auth
      .signUp({
        email:
          $('#email').value,

        password:
          $('#password').value,

        options: {
          data: {
            full_name:
              $('#name').value
          },

          emailRedirectTo:
            location.origin
        }
      });


  $('#authMsg')
    .textContent =
    error?.message ||
    'Account created. Check your email if confirmation is enabled.';
}


// Password reset
async function reset() {
  const email =
    $('#email').value;


  if (!email) {
    $('#authMsg')
      .textContent =
      'Enter your email first.';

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


  $('#authMsg')
    .textContent =
    error?.message ||
    'Password reset email sent.';
}


// Load portfolio
async function loadPortfolio() {
  try {
    portfolio =
      await api(
        '/api/portfolio'
      );

    renderPortfolio();

  } catch (e) {
    toast(e.message);
  }
}


// Render portfolio
function renderPortfolio() {
  const t =
    portfolio.totals || {};


  const cards = [
    [
      'TOTAL INVESTED',
      money(t.invested)
    ],

    [
      'CURRENT VALUE',
      money(t.value)
    ],

    [
      'TOTAL P&L',
      money(t.pnl)
    ],

    [
      'P&L %',
      t.pnlPct == null
        ? '—'
        : `${num(t.pnlPct)}%`
    ],

    [
      'HOLDINGS',
      t.count ?? 0
    ]
  ];


  $('#kpis')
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
      .join('');


  const hs =
    portfolio.holdings || [];


  $('#holdingRows')
    .innerHTML =
    hs
      .map(
        h => `
          <tr>

            <td>
              <b>
                ${h.companyName || '—'}
              </b>

              <br>

              <small>
                ${h.symbol || ''}
              </small>

              ${
                h.bseCode
                  ? `<br><span class="bseTag">BSE ${h.bseCode}</span>`
                  : ''
              }
            </td>

            <td>
              ${h.quantity}
            </td>

            <td>
              ${money(
                h.averageBuyPrice
              )}
            </td>

            <td>
              ${money(
                h.currentPrice
              )}
            </td>

            <td>
              ${money(
                h.marketValue
              )}
            </td>

            <td class="${
              h.pnl >= 0
                ? 'positive'
                : 'negative'
            }">
              ${money(h.pnl)}
            </td>

            <td>
              ${
                h.pnlPct == null
                  ? '—'
                  : num(h.pnlPct) +
                    '%'
              }
            </td>

            <td>
              ${num(h.beta)}
            </td>

            <td>
              ${
                h.volatility == null
                  ? '—'
                  : num(
                      h.volatility
                    ) + '%'
              }
            </td>

            <td>
              ${
                h.maxDrawdown == null
                  ? '—'
                  : num(
                      h.maxDrawdown
                    ) + '%'
              }
            </td>

            <td>
              <span class="badge">
                ${
                  h.dataStatus ||
                  'unavailable'
                }
              </span>
            </td>

            <td>
              <button
                onclick="removeHolding('${h.id}')">
                Remove
              </button>
            </td>

          </tr>
        `
      )
      .join('')

    ||

    `
      <tr>
        <td colspan="12">
          No holdings yet.
        </td>
      </tr>
    `;


  $('#overviewRows')
    .innerHTML =
    hs
      .slice(0, 6)
      .map(
        h => `
          <div class="snapshot">

            <b>
              ${
                h.companyName ||
                h.symbol ||
                'Holding'
              }
            </b>

            <span>
              ${h.symbol || ''}
            </span>

            <div class="snapshotMeta">

              <span>
                ${money(
                  h.marketValue
                )}
              </span>

              <span class="${
                h.pnl >= 0
                  ? 'positive'
                  : 'negative'
              }">
                ${
                  h.pnlPct == null
                    ? '—'
                    : num(
                        h.pnlPct
                      ) + '%'
                }
              </span>

            </div>

          </div>
        `
      )
      .join('')

    ||

    `
      <div
        class="emptyState"
        style="
          position:static;
          align-items:flex-start;
          text-align:left
        ">

        <b>
          No holdings yet
        </b>

        <span>
          Go to Holdings to
          add your first company
          or import Excel.
        </span>

      </div>
    `;


  drawChart();
}


// Chart
function drawChart() {
  const hs =
    (portfolio.holdings || [])
      .filter(
        x =>
          Number(x.marketValue) > 0
      );


  if (chart) {
    chart.destroy();
    chart = null;
  }


  $('#emptyAllocation')
    .classList
    .toggle(
      'hidden',
      hs.length > 0
    );


  if (!hs.length) {
    return;
  }


  const cardColor =
    getComputedStyle(
      document.body
    )
      .getPropertyValue(
        '--card'
      )
      .trim();


  chart =
    new Chart(
      $('#allocation'),
      {
        type:
          'doughnut',

        data: {
          labels:
            hs.map(
              x =>
                x.symbol ||
                x.companyName
            ),

          datasets: [{
            data:
              hs.map(
                x =>
                  x.marketValue
              ),

            borderWidth: 2,

            borderColor:
              cardColor
          }]
        },

        options: {
          maintainAspectRatio:
            false,

          cutout:
            '68%',

          plugins: {
            legend: {
              position:
                'bottom',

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


// Manual resolve
async function resolve() {
  if (!session) {
    show('auth');
    return;
  }


  const body = {
    companyName:
      $('#company')
        .value
        .trim(),

    bseCode:
      $('#bseCode')
        .value
        .trim(),

    quantity:
      Number(
        $('#qty').value
      ),

    averageBuyPrice:
      Number(
        $('#avg').value
      )
  };


  $('#preview')
    .innerHTML =
    'Identifying company and retrieving market history…';


  try {
    const x =
      await api(
        '/api/resolve',
        {
          method:
            'POST',

          body:
            JSON.stringify(
              body
            )
        }
      );


    if (
      x.status ===
      'ambiguous'
    ) {
      $('#preview')
        .innerHTML = `
          <div class="preview">

            <b>
              Ambiguous company.
            </b>

            <p>
              ${
                (x.matches || [])
                  .map(
                    m =>
                      `${m.companyName} (${m.symbol})`
                  )
                  .join('<br>')
              }
            </p>

            Add the 6-digit
            BSE Code for exact
            identification.

          </div>
        `;

      return;
    }


    if (
      x.status !==
      'ready'
    ) {
      $('#preview')
        .innerHTML = `
          <div class="preview">
            ${
              x.error ||
              'Company not found.'
            }
          </div>
        `;

      return;
    }


    $('#preview')
      .innerHTML = `
        <div class="preview">

          <b>
            ${x.companyName}
            ·
            ${x.symbol}
          </b>

          ${
            x.bseCode
              ? `<p class="bseLine">BSE Code: ${x.bseCode}</p>`
              : ''
          }

          <p>
            Current:
            ${money(
              x.currentPrice
            )}
            ·
            P&L:
            ${money(x.pnl)}
            ·
            Beta:
            ${num(x.beta)}
            ·
            Volatility:
            ${
              x.volatility == null
                ? '—'
                : num(
                    x.volatility
                  ) + '%'
            }
          </p>

          <button
            class="primary"
            id="confirmAdd">
            Confirm Add
          </button>

        </div>
      `;


    $('#confirmAdd')
      .onclick =
      async () => {
        try {
          await api(
            '/api/holdings',
            {
              method:
                'POST',

              body:
                JSON.stringify(x)
            }
          );


          toast(
            'Holding added'
          );


          $('#preview')
            .innerHTML =
            '';


          $('#company')
            .value =
            '';

          $('#bseCode')
            .value =
            '';

          $('#qty')
            .value =
            '';

          $('#avg')
            .value =
            '';


          await loadPortfolio();

        } catch (e) {
          toast(e.message);
        }
      };

  } catch (e) {
    $('#preview')
      .textContent =
      e.message;
  }
}


// Remove holding
window.removeHolding =
  async id => {
    if (
      !confirm(
        'Remove this holding?'
      )
    ) {
      return;
    }


    try {
      await api(
        `/api/holdings/${id}`,
        {
          method:
            'DELETE'
        }
      );


      toast(
        'Holding removed'
      );


      await loadPortfolio();

    } catch (e) {
      toast(e.message);
    }
  };


// Clear import
function clearImport() {
  importRows = [];

  $('#excelFile')
    .value =
    '';

  $('#importPanel')
    .classList
    .add('hidden');

  $('#importRows')
    .innerHTML =
    '';

  $('#importProgress')
    .textContent =
    '';
}


// Read Excel
async function readExcel(e) {
  if (!session) {
    show('auth');
    return;
  }


  const file =
    e.target.files?.[0];


  if (!file) {
    return;
  }


  const allowed =
    /\.(xlsx|csv|xls)$/i
      .test(file.name);


  if (!allowed) {
    toast(
      'Please select an Excel file.'
    );
    return;
  }


  try {
    const data =
      await file.arrayBuffer();


    const wb =
      XLSX.read(
        data,
        {
          type:
            'array',

          cellFormula:
            false
        }
      );


    const ws =
      wb.Sheets[
        wb.SheetNames[0]
      ];


    const rows =
      XLSX.utils
        .sheet_to_json(
          ws,
          {
            defval:
              null,

            raw:
              true
          }
        );


    importRows =
      rows.map(
        (r, i) => {

          const companyName =
            String(
              r[
                'Company Name'
              ] ??
              ''
            )
              .trim();


          let bseCode =
            String(
              r[
                'BSE Code'
              ] ??
              ''
            )
              .trim()
              .replace(
                /\D/g,
                ''
              );


          /*
           * Excel may represent a
           * numeric BSE code without
           * leading zeros. BSE codes
           * are normally six digits.
           */
          if (
            bseCode &&
            bseCode.length < 6
          ) {
            bseCode =
              bseCode
                .padStart(
                  6,
                  '0'
                );
          }


          const quantity =
            Number(
              r['Quantity']
            );


          const averageBuyPrice =
            Number(
              r[
                'Average Buy Price'
              ]
            );


          let error =
            '';


          if (!companyName) {
            error =
              'Blank company name';

          } else if (
            bseCode &&
            !/^\d{6}$/
              .test(
                bseCode
              )
          ) {
            error =
              'BSE Code must contain 6 digits';

          } else if (
            !Number.isFinite(
              quantity
            ) ||
            quantity <= 0
          ) {
            error =
              'Quantity must be greater than 0';

          } else if (
            !Number.isFinite(
              averageBuyPrice
            ) ||
            averageBuyPrice <= 0
          ) {
            error =
              'Average Buy Price must be greater than 0';
          }


          return {
            row:
              i + 2,

            companyName,

            bseCode,

            quantity,

            averageBuyPrice,

            error
          };
        }
      );


    renderImportPreview();


    $('#importPanel')
      .classList
      .remove('hidden');

  } catch (err) {
    toast(
      'Could not read Excel file'
    );
  }
}


// Import preview
function renderImportPreview() {
  const valid =
    importRows
      .filter(
        r =>
          !r.error
      )
      .length;


  const bad =
    importRows.length -
    valid;


  $('#importSummary')
    .innerHTML = `
      <span>
        ${importRows.length}
        rows
      </span>

      <span class="import-ok">
        ${valid}
        ready
      </span>

      <span class="import-bad">
        ${bad}
        need attention
      </span>
    `;


  $('#importRows')
    .innerHTML =
    importRows
      .map(
        r => `
          <tr>

            <td>
              ${r.row}
            </td>

            <td>
              ${
                r.companyName ||
                '—'
              }
            </td>

            <td>
              ${
                r.bseCode ||
                '—'
              }
            </td>

            <td>
              ${
                Number.isFinite(
                  r.quantity
                )
                  ? r.quantity
                  : '—'
              }
            </td>

            <td>
              ${
                Number.isFinite(
                  r.averageBuyPrice
                )
                  ? money(
                      r.averageBuyPrice
                    )
                  : '—'
              }
            </td>

            <td class="${
              r.error
                ? 'import-bad'
                : 'import-ok'
            }">
              ${
                r.error ||
                'Ready'
              }
            </td>

          </tr>
        `
      )
      .join('');


  $('#confirmImport')
    .disabled =
    !valid;
}


// Confirm import
async function confirmImport() {
  const valid =
    importRows
      .filter(
        r =>
          !r.error
      );


  if (!valid.length) {
    return;
  }


  $('#confirmImport')
    .disabled =
    true;


  let added =
    0;

  let failed =
    0;


  for (
    let i = 0;
    i < valid.length;
    i++
  ) {
    const r =
      valid[i];


    $('#importProgress')
      .textContent =
      `Processing ${i + 1} of ${valid.length}: ${r.companyName}`;


    try {
      const x =
        await api(
          '/api/resolve',
          {
            method:
              'POST',

            body:
              JSON.stringify({
                companyName:
                  r.companyName,

                bseCode:
                  r.bseCode ||
                  null,

                quantity:
                  r.quantity,

                averageBuyPrice:
                  r.averageBuyPrice
              })
          }
        );


      if (
        x.status !==
        'ready'
      ) {
        r.error =
          x.status ===
          'ambiguous'
            ? 'Ambiguous — add BSE code or add manually'
            : x.error ||
              'Company not found';

        failed++;

        continue;
      }


      await api(
        '/api/holdings',
        {
          method:
            'POST',

          body:
            JSON.stringify(x)
        }
      );


      added++;

    } catch (e) {
      r.error =
        e.message;

      failed++;
    }
  }


  renderImportPreview();


  $('#importProgress')
    .textContent =
    `Imported ${added}. ${
      failed
        ? `${failed} need review.`
        : 'All rows imported.'
    }`;


  $('#confirmImport')
    .disabled =
    false;


  await loadPortfolio();


  if (!failed) {
    setTimeout(
      clearImport,
      1400
    );
  }
}


// Gemini
async function askAI() {
  if (!session) {
    show('auth');
    return;
  }


  if (
    !portfolio.holdings
      ?.length
  ) {
    $('#aiAnswer')
      .textContent =
      'Add at least one holding before requesting portfolio analysis.';

    return;
  }


  $('#aiAnswer')
    .textContent =
    'Analyzing your portfolio…';


  try {
    const r =
      await api(
        '/api/ai',
        {
          method:
            'POST',

          body:
            JSON.stringify({
              question:
                $('#aiPrompt')
                  .value
                  .trim() ||
                'Summarize my portfolio, its concentration and risk.',

              portfolio
            })
        }
      );


    $('#aiAnswer')
      .textContent =
      r.text;

  } catch (e) {
    $('#aiAnswer')
      .textContent =
      e.message;
  }
}


// Excel export
async function exportExcel() {
  if (!session) {
    show('auth');
    return;
  }


  try {
    const r =
      await api(
        '/api/export'
      );


    const b =
      await r.blob();


    const u =
      URL.createObjectURL(b);


    const a =
      document
        .createElement('a');


    a.href =
      u;

    a.download =
      'Growfolio_Portfolio.xlsx';


    document.body
      .appendChild(a);


    a.click();


    a.remove();


    URL.revokeObjectURL(
      u
    );

  } catch (e) {
    toast(e.message);
  }
}


init();
