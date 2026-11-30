let sb,
    session,
    portfolio = { holdings: [], totals: {} },
    importRows = [];

const $ = s => document.querySelector(s);

const money = n =>
  n == null
    ? 'Data unavailable'
    : new Intl.NumberFormat('en-IN', {
        style: 'currency',
        currency: 'INR',
        maximumFractionDigits: 0
      }).format(n);

const num = (n, d = 2) =>
  n == null ? '—' : Number(n).toFixed(d);

const toast = m => {
  const t = $('#toast');
  t.textContent = m;
  t.style.display = 'block';

  setTimeout(() => {
    t.style.display = 'none';
  }, 2500);
};


async function api(path, opt = {}) {

  const token =
    (await sb?.auth.getSession())
      ?.data?.session?.access_token;

  const r = await fetch(path, {
    ...opt,

    headers: {
      'content-type': 'application/json',

      ...(token
        ? { authorization: `Bearer ${token}` }
        : {}),

      ...(opt.headers || {})
    }
  });


  if (!r.ok) {

    let e = {};

    try {
      e = await r.json();
    } catch {}

    throw new Error(
      e.error || `Request failed ${r.status}`
    );
  }


  return r.headers
    .get('content-type')
    ?.includes('json')
      ? r.json()
      : r;
}


async function init() {

  const c =
    await fetch('/api/config')
      .then(r => r.json());


  if (c.supabaseUrl &&
      c.supabaseAnonKey) {

    sb = window.supabase.createClient(
      c.supabaseUrl,
      c.supabaseAnonKey
    );


    session =
      (await sb.auth.getSession())
        .data.session;


    sb.auth.onAuthStateChange(
      (_e, s) => {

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

    loadPortfolio();

  } else {

    show('auth');

  }
}


function bind() {

  document
    .querySelectorAll('[data-view]')
    .forEach(b => {

      b.onclick = e => {

        e.preventDefault();

        show(b.dataset.view);

      };

    });


  $('#theme').onclick = () =>
    document.body.classList.toggle('dark');


  $('#authBtn').onclick =
    async () => {

      if (session) {

        await sb.auth.signOut();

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


  $('#login').onclick = login;

  $('#signup').onclick = signup;

  $('#reset').onclick = reset;

  $('#resolve').onclick = resolve;

  $('#askAi').onclick = askAI;

  $('#exportBtn').onclick = exportExcel;


  $('#importBtn').onclick =
    () => $('#excelFile').click();


  $('#excelFile').onchange =
    readExcel;


  $('#cancelImport').onclick =
    clearImport;


  $('#confirmImport').onclick =
    confirmImport;
}


function show(id) {

  document
    .querySelectorAll('.view,#auth')
    .forEach(x =>
      x.classList.add('hidden')
    );


  $(`#${id}`)
    ?.classList.remove('hidden');
}


function renderAuth() {

  $('#authBtn').textContent =
    session ? 'Logout' : 'Login';

}


async function login() {

  const { error } =
    await sb.auth.signInWithPassword({

      email: $('#email').value,

      password: $('#password').value

    });


  $('#authMsg').textContent =
    error?.message || 'Logged in';


  if (!error) {

    show('overview');

    loadPortfolio();

  }
}


async function signup() {

  const { error } =
    await sb.auth.signUp({

      email: $('#email').value,

      password: $('#password').value,

      options: {

        data: {
          full_name: $('#name').value
        },

        emailRedirectTo:
          location.origin

      }

    });


  $('#authMsg').textContent =
    error?.message ||
    'Account created. Check your email if confirmation is enabled.';
}


async function reset() {

  const email =
    $('#email').value;


  if (!email) {

    return $('#authMsg').textContent =
      'Enter your email first.';

  }


  const { error } =
    await sb.auth.resetPasswordForEmail(
      email,
      {
        redirectTo:
          location.origin
      }
    );


  $('#authMsg').textContent =
    error?.message ||
    'Password reset email sent.';
}


async function loadPortfolio() {

  try {

    portfolio =
      await api('/api/portfolio');

    renderPortfolio();

  } catch (e) {

    toast(e.message);

  }
}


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


  $('#kpis').innerHTML =
    cards
      .map(([a, b]) =>
        `
        <div class="kpi">
          <small>${a}</small>
          <b>${b}</b>
        </div>
        `
      )
      .join('');


  const hs =
    portfolio.holdings || [];


  $('#holdingRows').innerHTML =

    hs.map(h => `

      <tr>

        <td>
          <b>${h.companyName || '—'}</b>
          <br>
          <small>${h.symbol || ''}</small>
        </td>

        <td>${h.quantity}</td>

        <td>
          ${money(h.averageBuyPrice)}
        </td>

        <td>
          ${money(h.currentPrice)}
        </td>

        <td>
          ${money(h.marketValue)}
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
              : num(h.pnlPct) + '%'
          }
        </td>

        <td>
          ${num(h.beta)}
        </td>

        <td>
          ${
            h.volatility == null
              ? '—'
              : num(h.volatility) + '%'
          }
        </td>

        <td>
          ${
            h.maxDrawdown == null
              ? '—'
              : num(h.maxDrawdown) + '%'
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

    `).join('') ||

    `
    <tr>
      <td colspan="12">
        No holdings yet.
      </td>
    </tr>
    `;


  /* PORTFOLIO ON OVERVIEW */

  $('#overviewRows').innerHTML =

    hs
      .slice(0, 6)
      .map(h => `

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
              ${money(h.marketValue)}
            </span>

            <span class="${
              h.pnl >= 0
                ? 'positive'
                : 'negative'
            }">

              ${
                h.pnlPct == null
                  ? '—'
                  : num(h.pnlPct) + '%'
              }

            </span>

          </div>

        </div>

      `)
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

      <b>No holdings yet</b>

      <span>
        Go to Holdings to add
        your first company or
        import Excel.
      </span>

    </div>
    `;


  drawChart();
}


let chart;


function drawChart() {

  const hs =
    (portfolio.holdings || [])
      .filter(x =>
        x.marketValue > 0
      );


  chart?.destroy();


  $('#emptyAllocation')
    .classList
    .toggle(
      'hidden',
      hs.length > 0
    );


  if (!hs.length) {
    return;
  }


  chart =
    new Chart(
      $('#allocation'),
      {

        type: 'doughnut',

        data: {

          labels:
            hs.map(x =>
              x.symbol ||
              x.companyName
            ),

          datasets: [{

            data:
              hs.map(x =>
                x.marketValue
              ),

            borderWidth: 2,

            borderColor:
              getComputedStyle(
                document.body
              )
              .getPropertyValue(
                '--card'
              )

          }]

        },


        options: {

          maintainAspectRatio:
            false,

          cutout: '68%',

          plugins: {

            legend: {

              position:
                'bottom',

              labels: {

                usePointStyle:
                  true,

                boxWidth: 8,

                padding: 18

              }

            }

          }

        }

      }
    );
}


async function resolve() {

  const body = {

    companyName:
      $('#company').value,

    quantity:
      Number($('#qty').value),

    averageBuyPrice:
      Number($('#avg').value)

  };


  $('#preview').innerHTML =
    'Identifying company and retrieving market history…';


  try {

    const x =
      await api(
        '/api/resolve',
        {
          method: 'POST',

          body:
            JSON.stringify(body)
        }
      );


    if (x.status ===
        'ambiguous') {

      return $('#preview').innerHTML = `

        <div class="preview">

          <b>
            Ambiguous company.
          </b>

          <p>
            ${
              x.matches
                .map(m =>
                  `${m.companyName} (${m.symbol})`
                )
                .join('<br>')
            }
          </p>

          Please enter a more
          specific company name.

        </div>

      `;

    }


    if (x.status !==
        'ready') {

      return $('#preview').innerHTML =
        `
        <div class="preview">
          Company not found.
        </div>
        `;

    }


    $('#preview').innerHTML = `

      <div class="preview">

        <b>
          ${x.companyName}
          ·
          ${x.symbol}
        </b>

        <p>
          Current:
          ${money(x.currentPrice)}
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
              : num(x.volatility) + '%'
          }
        </p>

        <button
          class="primary"
          id="confirmAdd">
          Confirm Add
        </button>

      </div>
    `;


    $('#confirmAdd').onclick =
      async () => {

        await api(
          '/api/holdings',
          {
            method: 'POST',

            body:
              JSON.stringify(x)
          }
        );


        toast(
          'Holding added'
        );


        $('#preview')
          .innerHTML = '';


        loadPortfolio();

      };


  } catch (e) {

    $('#preview')
      .textContent =
      e.message;

  }
}


window.removeHolding =
  async id => {

    if (!confirm(
      'Remove this holding?'
    )) {
      return;
    }


    await api(
      `/api/holdings/${id}`,
      {
        method: 'DELETE'
      }
    );


    loadPortfolio();
  };


function clearImport() {

  importRows = [];

  $('#excelFile').value = '';

  $('#importPanel')
    .classList
    .add('hidden');

  $('#importRows')
    .innerHTML = '';

  $('#importProgress')
    .textContent = '';
}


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


  try {

    const data =
      await file.arrayBuffer();


    const wb =
      XLSX.read(
        data,
        {
          type: 'array',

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
            defval: null,
            raw: true
          }
        );


    importRows =
      rows.map((r, i) => {

        const companyName =
          String(
            r['Company Name'] ??
            ''
          ).trim();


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


        let error = '';


        if (!companyName) {

          error =
            'Blank company name';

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

          quantity,

          averageBuyPrice,

          error

        };

      });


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


function renderImportPreview() {

  const valid =
    importRows
      .filter(r =>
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
        ${valid} valid
      </span>

      <span class="import-bad">
        ${bad} need attention
      </span>

    `;


  $('#importRows')
    .innerHTML =

    importRows
      .map(r => `

        <tr>

          <td>
            ${r.row}
          </td>

          <td>
            ${r.companyName || '—'}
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

      `)
      .join('');


  $('#confirmImport')
    .disabled =
    !valid;
}


async function confirmImport() {

  const valid =
    importRows
      .filter(r =>
        !r.error
      );


  if (!valid.length) {
    return;
  }


  $('#confirmImport')
    .disabled = true;


  let added = 0;

  let failed = 0;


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

            method: 'POST',

            body:
              JSON.stringify({

                companyName:
                  r.companyName,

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

            ? 'Ambiguous company — add manually'

            : 'Company not found';


        failed++;

        continue;
      }


      await api(
        '/api/holdings',
        {

          method: 'POST',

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

    `Imported ${added}. ` +

    (
      failed

        ? `${failed} need review.`

        : 'All rows imported.'
    );


  $('#confirmImport')
    .disabled = false;


  await loadPortfolio();


  if (!failed) {

    setTimeout(
      clearImport,
      1200
    );

  }
}


async function askAI() {

  if (!session) {

    return show('auth');

  }


  $('#aiAnswer')
    .textContent =
    'Analyzing…';


  try {

    const r =
      await api(
        '/api/ai',
        {

          method: 'POST',

          body:
            JSON.stringify({

              question:
                $('#aiPrompt')
                  .value,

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


async function exportExcel() {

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


    a.href = u;

    a.download =
      'Growfolio_Portfolio.xlsx';


    a.click();


    URL.revokeObjectURL(u);


  } catch (e) {

    toast(e.message);

  }
}


init();
