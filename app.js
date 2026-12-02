import { esc, rowsFromMatrix, errorReportMatrix, MAX_IMPORT_BYTES } from "./import-utils.js";

let sb;
let session = null;
let portfolio = { holdings: [], totals: {} };
let importRows = [];
let importState = { fileName: "", busy: false, done: false };
let chart = null;
let loadPromise = null;

const $ = (selector) => document.querySelector(selector);

/* ------------------------------ formatting ------------------------------ */
const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
const money = (v) => (v == null || !Number.isFinite(Number(v)) ? "Data unavailable" : inr.format(Number(v)));
const signedMoney = (v) => (v == null || !Number.isFinite(Number(v)) ? "Data unavailable" : `${Number(v) > 0 ? "+" : ""}${inr.format(Number(v))}`);
const num = (v, digits = 2) => (v == null || !Number.isFinite(Number(v)) ? "—" : Number(v).toFixed(digits));
const pct = (v, digits = 2) => (v == null || !Number.isFinite(Number(v)) ? "—" : `${Number(v).toFixed(digits)}%`);
const signedPct = (v, digits = 2) => (v == null || !Number.isFinite(Number(v)) ? "—" : `${Number(v) > 0 ? "+" : ""}${Number(v).toFixed(digits)}%`);
/** Colour class only when a value exists; an unavailable value must not look like a gain. */
const tone = (v) => (v == null || !Number.isFinite(Number(v)) || Number(v) === 0 ? "" : Number(v) > 0 ? "positive" : "negative");

const STATUS = {
  latest_available: ["Latest available", "Most recent price the free source returned. Not a live quote."],
  delayed: ["Delayed", "Price is delayed."],
  verified: ["Verified", "Verified against the source."],
  stale: ["Stale", "Data is older than 24 hours or the market has not traded recently. Use Refresh."],
  unavailable: ["Data unavailable", "No reliable price could be retrieved."],
};
function badge(h) {
  const [label, hint] = STATUS[h.dataStatus] || STATUS.unavailable;
  const when = h.retrievedAt ? ` Retrieved ${new Date(h.retrievedAt).toLocaleString("en-IN")}.` : "";
  const src = h.source ? ` Source: ${h.source}.` : "";
  return `<span class="badge" title="${esc(hint + src + when)}">${esc(label)}</span>`;
}

let toastTimer;
function toast(message) {
  const el = $("#toast");
  el.textContent = message;
  el.style.display = "block";
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.style.display = "none"), 3500);
}

/* ------------------------------ API helper ------------------------------ */
async function api(path, options = {}) {
  const token = (await sb?.auth.getSession())?.data?.session?.access_token;
  let response;
  try {
    response = await fetch(path, {
      ...options,
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}), ...(options.headers || {}) },
    });
  } catch {
    throw new Error("Network error. Check your connection and try again.");
  }
  if (!response.ok) {
    let body = {};
    try {
      body = await response.json();
    } catch {
      /* non-JSON error body */
    }
    if (response.status === 401 && session) {
      // session expired on the server side
      session = null;
      renderAuth();
      show("auth");
    }
    throw Object.assign(new Error(body.error || `Request failed (${response.status})`), { status: response.status, body });
  }
  return (response.headers.get("content-type") || "").includes("application/json") ? response.json() : response;
}

/* --------------------------------- startup --------------------------------- */
async function init() {
  applyTheme(readTheme());
  bind();
  try {
    const config = await fetch("/api/config").then((r) => r.json());
    if (config.supabaseUrl && config.supabaseAnonKey && window.supabase) {
      sb = window.supabase.createClient(config.supabaseUrl, config.supabaseAnonKey);
      session = (await sb.auth.getSession()).data.session;
      sb.auth.onAuthStateChange((event, newSession) => {
        const changed = (newSession?.user?.id || null) !== (session?.user?.id || null);
        session = newSession;
        renderAuth();
        if (event === "SIGNED_OUT") resetState();
        else if (newSession && changed) loadPortfolio();
      });
    } else {
      $("#authMsg").textContent = "Supabase is not configured on the server.";
    }
  } catch {
    toast("Growfolio configuration failed.");
  }
  renderAuth();
  if (session) {
    show("overview");
    loadPortfolio();
  } else {
    show("auth");
  }
}

function resetState() {
  portfolio = { holdings: [], totals: {} };
  clearImport();
  renderPortfolio();
}

/* ------------------------------ theme ------------------------------ */
function readTheme() {
  try {
    return localStorage.getItem("growfolio_theme") || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  } catch {
    return "light";
  }
}
function applyTheme(mode) {
  document.body.classList.toggle("dark", mode === "dark");
  try {
    localStorage.setItem("growfolio_theme", mode);
  } catch {
    /* storage unavailable */
  }
  if (portfolio.holdings?.length) drawChart();
}

/* ------------------------------ events ------------------------------ */
function bind() {
  document.querySelectorAll("[data-view]").forEach((button) => {
    button.onclick = (event) => {
      event.preventDefault();
      show(button.dataset.view);
    };
  });
  $("#theme").onclick = () => applyTheme(document.body.classList.contains("dark") ? "light" : "dark");
  $("#authBtn").onclick = async () => {
    if (session) {
      await sb?.auth.signOut();
      session = null;
      renderAuth();
      resetState();
    }
    show("auth");
  };
  $("#login").onclick = login;
  $("#signup").onclick = signup;
  $("#reset").onclick = reset;
  ["#email", "#password"].forEach((id) => $(id).addEventListener("keydown", (e) => e.key === "Enter" && login()));

  $("#resolve").onclick = () => resolve();
  ["#company", "#qty", "#avg"].forEach((id) => $(id).addEventListener("keydown", (e) => e.key === "Enter" && resolve()));
  $("#askAi").onclick = askAI;
  $("#exportBtn").onclick = exportExcel;
  $("#refreshAll").onclick = refreshAll;
  $("#importBtn").onclick = () => {
    if (!session) return show("auth");
    $("#excelFile").click();
  };
  $("#excelFile").onchange = readPortfolioFile;
  $("#cancelImport").onclick = clearImport;
  $("#confirmImport").onclick = confirmImport;
  $("#errorReport").onclick = downloadErrorReport;

  // table actions (delegated so re-rendering never loses handlers)
  $("#holdingRows").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-action]");
    if (!btn) return;
    const { action, id } = btn.dataset;
    if (action === "remove") removeHolding(id);
    if (action === "edit") openEdit(id);
    if (action === "refresh") refreshOne(id, btn);
  });
  $("#importRows").addEventListener("change", (e) => {
    const sel = e.target.closest("select[data-row]");
    if (!sel) return;
    const row = importRows.find((r) => String(r.row) === sel.dataset.row);
    if (row) {
      row.chosen = sel.value || null;
      renderImportPreview();
    }
  });
  $("#editForm").addEventListener("submit", saveEdit);
  $("#editCancel").onclick = () => $("#editDialog").close();
}

const PROTECTED = new Set(["overview", "holdings"]);

function show(id) {
  if (PROTECTED.has(id) && !session) {
    $("#authMsg").textContent = "Please log in to continue.";
    id = "auth";
  }
  document.querySelectorAll(".view,#auth").forEach((el) => el.classList.add("hidden"));
  $(`#${id}`)?.classList.remove("hidden");
  document.querySelectorAll("nav button[data-view]").forEach((b) => b.classList.toggle("active", b.dataset.view === id));
  window.scrollTo({ top: 0 });
  if (id === "overview" && portfolio.holdings?.length) drawChart(); // canvas was hidden while sized
}

function renderAuth() {
  $("#authBtn").textContent = session ? "Logout" : "Login";
}

/* ------------------------------ auth ------------------------------ */
async function login() {
  if (!sb) return void ($("#authMsg").textContent = "Supabase is not configured.");
  const email = $("#email").value.trim();
  const password = $("#password").value;
  if (!email || !password) return void ($("#authMsg").textContent = "Enter your email and password.");
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  $("#authMsg").textContent = error?.message || "Logged in";
  if (!error) {
    session = data.session;
    renderAuth();
    show("overview");
    await loadPortfolio();
  }
}

async function signup() {
  if (!sb) return void ($("#authMsg").textContent = "Supabase is not configured.");
  const email = $("#email").value.trim();
  const password = $("#password").value;
  const fullName = $("#name").value.trim();
  if (!email || !password) return void ($("#authMsg").textContent = "Email and password are required.");
  const { error } = await sb.auth.signUp({ email, password, options: { data: { full_name: fullName }, emailRedirectTo: location.origin } });
  $("#authMsg").textContent = error?.message || "Account created. Check your email if confirmation is enabled.";
}

async function reset() {
  if (!sb) return;
  const email = $("#email").value.trim();
  if (!email) return void ($("#authMsg").textContent = "Enter your email first.");
  const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin });
  $("#authMsg").textContent = error?.message || "Password reset email sent.";
}

/* ------------------------------ portfolio ------------------------------ */
function loadPortfolio() {
  if (loadPromise) return loadPromise; // de-duplicate overlapping loads (login + auth event)
  loadPromise = (async () => {
    try {
      portfolio = await api("/api/portfolio");
      renderPortfolio();
    } catch (error) {
      toast(error.message);
      const note = $("#dataNote"); // persistent, so a server/database problem is not missed
      note.textContent = error.message;
      note.classList.remove("hidden");
    } finally {
      loadPromise = null;
    }
  })();
  return loadPromise;
}

function renderPortfolio() {
  const t = portfolio.totals || {};
  const holdings = portfolio.holdings || [];
  const has = holdings.length > 0;

  const cards = [
    ["TOTAL INVESTED", has ? money(t.invested) : "—", ""],
    ["CURRENT VALUE", has ? money(t.value) : "—", ""],
    ["TOTAL P&L", has ? signedMoney(t.pnl) : "—", tone(t.pnl)],
    ["P&L %", has ? signedPct(t.pnlPct) : "—", tone(t.pnlPct)],
    ["TODAY'S CHANGE", has ? (t.todayChange == null ? "Data unavailable" : `${signedMoney(t.todayChange)} (${signedPct(t.todayChangePct)})`) : "—", tone(t.todayChange)],
    ["HOLDINGS", t.count ?? 0, ""],
    ["PORTFOLIO BETA", has ? num(t.beta) : "—", ""],
    ["LARGEST POSITION", has && t.largest != null ? `${esc(t.largestSymbol)} · ${pct(t.largest, 1)}` : "—", ""],
    ["TOP 3 CONCENTRATION", has ? pct(t.top3, 1) : "—", ""],
  ];
  $("#kpis").innerHTML = cards
    .map(([label, value, cls]) => `<div class="kpi"><small>${label}</small><b class="${cls}">${value}</b></div>`)
    .join("");

  const note = $("#dataNote");
  if (has && !t.complete) {
    const missing = t.count - (t.pricedCount || 0);
    note.textContent = missing === t.count
      ? "Prices are unavailable for every holding right now, so value and P&L are not shown. Try Refresh in Holdings."
      : `Prices are unavailable for ${missing} of ${t.count} holdings. Current value and P&L cover the priced holdings only.`;
    note.classList.remove("hidden");
  } else if (has && t.beta == null && t.betaCoverage < 60) {
    note.textContent = "Portfolio beta needs reliable beta for holdings covering at least 60% of portfolio value.";
    note.classList.remove("hidden");
  } else {
    note.classList.add("hidden");
  }

  $("#holdingRows").innerHTML =
    holdings
      .map((h) => {
        const betaCell = h.beta == null ? `<span title="${esc(h.betaNote || "Beta unavailable")}">—</span>` : num(h.beta);
        return `<tr>
          <td><b>${esc(h.companyName || "—")}</b><br><small>${esc(h.symbol || "")}${h.exchange ? ` · ${esc(h.exchange)}` : ""}</small></td>
          <td>${esc(h.quantity)}</td>
          <td>${money(h.averageBuyPrice)}</td>
          <td>${money(h.currentPrice)}</td>
          <td>${money(h.marketValue)}${h.weightPct != null ? `<br><small>${pct(h.weightPct, 1)} of portfolio</small>` : ""}</td>
          <td class="${tone(h.pnl)}">${signedMoney(h.pnl)}</td>
          <td class="${tone(h.pnlPct)}">${signedPct(h.pnlPct)}</td>
          <td>${betaCell}</td>
          <td>${pct(h.volatility)}</td>
          <td>${pct(h.maxDrawdown)}</td>
          <td>${badge(h)}</td>
          <td class="rowActions">
            <button data-action="refresh" data-id="${esc(h.id)}" title="Refresh market data">↻</button>
            <button data-action="edit" data-id="${esc(h.id)}">Edit</button>
            <button data-action="remove" data-id="${esc(h.id)}">Remove</button>
          </td>
        </tr>`;
      })
      .join("") || `<tr><td colspan="12" class="emptycell">No holdings yet. Add one below or import an Excel/CSV file.</td></tr>`;

  $("#overviewRows").innerHTML =
    holdings
      .slice(0, 6)
      .map(
        (h) => `<div class="snapshot"><b>${esc(h.companyName || h.symbol || "Holding")}</b>
          <span>${esc(h.symbol || "")}${h.exchange ? ` · ${esc(h.exchange)}` : ""}</span>
          <div class="snapshotMeta"><span>${money(h.marketValue)}</span><span class="${tone(h.pnlPct)}">${signedPct(h.pnlPct)}</span></div></div>`,
      )
      .join("") ||
    `<div class="emptyState" style="position:static;align-items:flex-start;text-align:left"><b>No holdings yet</b><span>Add your first holding manually or import Excel/CSV.</span></div>`;

  drawChart();
}

const PALETTE = ["#4c2c72", "#bd8d31", "#684093", "#18794e", "#8a5a2b", "#8e6bb8", "#c9a35a", "#3f7358", "#9a4c55", "#5f6f9a"];

function drawChart() {
  const items = (portfolio.holdings || []).filter((h) => Number(h.marketValue) > 0);
  if (chart) {
    chart.destroy();
    chart = null;
  }
  $("#emptyAllocation").classList.toggle("hidden", items.length > 0);
  if (!items.length) {
    const empty = $("#emptyAllocation");
    if (portfolio.holdings?.length) empty.querySelector("b").textContent = "No prices available yet";
    else empty.querySelector("b").textContent = "No portfolio yet";
    return;
  }
  if (typeof Chart === "undefined") return; // chart library blocked/offline: the table still works
  const style = getComputedStyle(document.body);
  const total = items.reduce((s, h) => s + Number(h.marketValue), 0);
  chart = new Chart($("#allocation"), {
    type: "doughnut",
    data: {
      labels: items.map((h) => h.symbol || h.companyName),
      datasets: [{ data: items.map((h) => h.marketValue), backgroundColor: items.map((_, i) => PALETTE[i % PALETTE.length]), borderWidth: 2, borderColor: style.getPropertyValue("--card").trim() }],
    },
    options: {
      maintainAspectRatio: false,
      cutout: "68%",
      plugins: {
        legend: { position: "bottom", labels: { usePointStyle: true, boxWidth: 8, padding: 18, color: style.getPropertyValue("--ink").trim() } },
        tooltip: { callbacks: { label: (c) => ` ${c.label}: ${money(c.parsed)} (${((c.parsed / total) * 100).toFixed(1)}%)` } },
      },
    },
  });
}

/* ------------------------------ manual entry ------------------------------ */
function readManualFields() {
  const companyName = $("#company").value.trim();
  const qtyText = $("#qty").value.trim();
  const avgText = $("#avg").value.trim();
  const quantity = Number(qtyText);
  const averageBuyPrice = Number(avgText);
  if (!companyName) return { error: "Enter a company name." };
  if (!qtyText || !Number.isFinite(quantity) || quantity <= 0) return { error: "Enter a quantity greater than 0." };
  if (!Number.isInteger(quantity)) return { error: "Quantity must be a whole number of shares." };
  if (!avgText || !Number.isFinite(averageBuyPrice) || averageBuyPrice <= 0) return { error: "Enter an average buy price greater than 0." };
  return { companyName, quantity, averageBuyPrice };
}

const previewBox = (html) => ($("#preview").innerHTML = html);

async function resolve(symbol) {
  if (!session) return show("auth");
  const fields = readManualFields();
  if (fields.error) return previewBox(`<div class="preview">${esc(fields.error)}</div>`);
  const button = $("#resolve");
  button.disabled = true;
  previewBox(`<div class="preview">Identifying company and retrieving market history…</div>`);
  try {
    const result = await api("/api/resolve", { method: "POST", body: JSON.stringify({ ...fields, symbol }) });

    if (result.status === "ambiguous") {
      // never guess: let the user pick
      const options = (result.matches || [])
        .map(
          (m) => `<button type="button" class="candidate" data-symbol="${esc(m.symbol)}"><b>${esc(m.companyName)}</b><small>${esc(m.symbol)} · ${esc(m.exchange)}${m.sector ? ` · ${esc(m.sector)}` : ""}</small></button>`,
        )
        .join("");
      previewBox(`<div class="preview"><b>Which company did you mean?</b><div class="candidates">${options || "No matches"}</div></div>`);
      document.querySelectorAll("#preview .candidate").forEach((b) => (b.onclick = () => resolve(b.dataset.symbol)));
      return;
    }
    if (result.status !== "ready") {
      previewBox(`<div class="preview">Company could not be identified. Try the full company name or an exact symbol such as RELIANCE.NS.</div>`);
      return;
    }

    const when = result.retrievedAt ? new Date(result.retrievedAt).toLocaleString("en-IN") : "";
    const warn = (result.warnings || []).length ? `<p class="muted">${esc(result.warnings.join(" · "))}</p>` : "";
    const dup = result.existingId ? `<p class="negative">${esc(result.companyName)} is already in your portfolio. Use Edit in the table to change it.</p>` : "";
    previewBox(`<div class="preview">
      <b>${esc(result.companyName)} · ${esc(result.symbol)}</b>
      <p>${esc(result.exchange)}${result.sector ? ` · ${esc(result.sector)}` : ""} · ${esc((STATUS[result.dataStatus] || STATUS.unavailable)[0])} · ${esc(result.source || "")}${when ? ` · ${esc(when)}` : ""}</p>
      <p>Price: ${money(result.currentPrice)} · Invested: ${money(result.investedAmount)} · Value: ${money(result.marketValue)} · P&amp;L: <span class="${tone(result.pnl)}">${signedMoney(result.pnl)}</span> (${signedPct(result.pnlPct)})</p>
      <p>Beta: ${result.beta == null ? esc(result.betaNote || "unavailable") : num(result.beta)} · Volatility: ${pct(result.volatility)} · Max drawdown: ${pct(result.maxDrawdown)}</p>
      ${warn}${dup}
      <button class="primary" id="confirmAdd" ${result.existingId ? "disabled" : ""}>Confirm Add</button></div>`);
    $("#confirmAdd").onclick = async (event) => {
      const confirm = event.currentTarget;
      confirm.disabled = true; // prevents double-submit
      try {
        await api("/api/holdings", { method: "POST", body: JSON.stringify({ ...fields, symbol: result.symbol }) });
        toast("Holding added");
        ["#company", "#qty", "#avg"].forEach((id) => ($(id).value = ""));
        previewBox("");
        await loadPortfolio();
      } catch (error) {
        confirm.disabled = false;
        toast(error.message);
      }
    };
  } catch (error) {
    previewBox(`<div class="preview">${esc(error.message)}</div>`);
  } finally {
    button.disabled = false;
  }
}

/* ------------------------------ row actions ------------------------------ */
async function removeHolding(id) {
  const h = portfolio.holdings.find((x) => x.id === id);
  if (!confirm(`Remove ${h?.companyName || "this holding"} from your portfolio?`)) return;
  try {
    await api(`/api/holdings/${encodeURIComponent(id)}`, { method: "DELETE" });
    toast("Holding removed");
    await loadPortfolio();
  } catch (error) {
    toast(error.message);
  }
}

function openEdit(id) {
  const h = portfolio.holdings.find((x) => x.id === id);
  if (!h) return;
  $("#editTitle").textContent = h.companyName || h.symbol;
  $("#editId").value = id;
  $("#editQty").value = h.quantity;
  $("#editAvg").value = h.averageBuyPrice;
  $("#editMsg").textContent = "";
  $("#editDialog").showModal();
}

async function saveEdit(event) {
  event.preventDefault();
  const quantity = Number($("#editQty").value);
  const averageBuyPrice = Number($("#editAvg").value);
  const msg = $("#editMsg");
  if (!Number.isInteger(quantity) || quantity <= 0) return void (msg.textContent = "Quantity must be a whole number greater than 0.");
  if (!Number.isFinite(averageBuyPrice) || averageBuyPrice <= 0) return void (msg.textContent = "Average buy price must be greater than 0.");
  const submit = $("#editSave");
  submit.disabled = true;
  try {
    await api(`/api/holdings/${encodeURIComponent($("#editId").value)}`, { method: "PATCH", body: JSON.stringify({ quantity, averageBuyPrice }) });
    $("#editDialog").close();
    toast("Holding updated");
    await loadPortfolio();
  } catch (error) {
    msg.textContent = error.message;
  } finally {
    submit.disabled = false;
  }
}

async function refreshOne(id, btn) {
  btn.disabled = true;
  btn.textContent = "…";
  try {
    await api(`/api/holdings/${encodeURIComponent(id)}/refresh`, { method: "POST" });
    toast("Market data refreshed");
    await loadPortfolio();
  } catch (error) {
    toast(error.message);
    btn.disabled = false;
    btn.textContent = "↻";
  }
}

async function refreshAll() {
  if (!session) return show("auth");
  if (!portfolio.holdings?.length) return toast("Add a holding first");
  const btn = $("#refreshAll");
  btn.disabled = true;
  btn.textContent = "Refreshing…";
  try {
    const result = await api("/api/refresh", { method: "POST" });
    portfolio = { holdings: result.holdings, totals: result.totals };
    renderPortfolio();
    toast(result.failed ? `Refreshed ${result.refreshed}. ${result.failed} could not be refreshed and keep their last data.` : `Refreshed ${result.refreshed} holdings`);
  } catch (error) {
    toast(error.message);
  } finally {
    btn.disabled = false;
    btn.textContent = "↻ Refresh prices";
  }
}

/* ------------------------------ Excel / CSV import ------------------------------ */
function clearImport() {
  importRows = [];
  importState = { fileName: "", busy: false, done: false };
  $("#excelFile").value = "";
  $("#importPanel").classList.add("hidden");
  $("#importRows").innerHTML = "";
  $("#importSummary").innerHTML = "";
  $("#importProgress").textContent = "";
  $("#errorReport").classList.add("hidden");
}

const symbolsInPortfolio = () => new Set((portfolio.holdings || []).map((h) => String(h.symbol || "").toUpperCase()));

/** Everything the preview/confirm steps need to know about one row. */
function rowInfo(row, taken) {
  if (row.imported) return { state: "imported", label: "Imported", cls: "import-ok" };
  if (row.error) return { state: "invalid", label: row.error, cls: "import-bad", problem: "Rejected" };
  if (row.importError) return { state: "failed", label: row.importError, cls: "import-bad", problem: "Failed" };
  const res = row.resolution;
  if (!res) return { state: "pending", label: "Identifying company…", cls: "" };
  let company = null;
  if (res.status === "resolved") company = res.company;
  else if (res.status === "ambiguous") {
    company = res.matches.find((m) => m.symbol === row.chosen) || null;
    if (!company) return { state: "choose", label: "Choose the correct company", cls: "import-bad", problem: "Needs review" };
  } else if (res.status === "error") return { state: "failed", label: "Market data source unavailable. Try again later.", cls: "import-bad", problem: "Needs review" };
  else return { state: "notfound", label: "Company not found", cls: "import-bad", problem: "Needs review" };

  const sym = company.symbol.toUpperCase();
  if (symbolsInPortfolio().has(sym)) return { state: "existing", company, label: "Already in portfolio. Use Edit to change it.", cls: "import-bad", problem: "Skipped" };
  if (taken.has(sym)) return { state: "duplicate", company, label: `Same company as row ${taken.get(sym)}`, cls: "import-bad", problem: "Rejected" };
  taken.set(sym, row.row);
  return { state: "ready", company, label: "Ready", cls: "import-ok" };
}

function evaluateRows() {
  const taken = new Map();
  return importRows.map((row) => ({ row, info: rowInfo(row, taken) }));
}

async function readPortfolioFile(event) {
  if (!session) return show("auth");
  const file = event.target.files?.[0];
  if (!file) return;
  if (!/\.(xlsx|xls|csv)$/i.test(file.name)) return void toast("Please select an Excel (.xlsx) or CSV file.");
  if (file.size > MAX_IMPORT_BYTES) return void toast("File is too large. The limit is 2 MB.");
  if (typeof XLSX === "undefined") return void toast("The spreadsheet reader could not be loaded. Check your connection and reload.");

  try {
    const data = await file.arrayBuffer();
    // cellFormula:false => formulas are never evaluated or kept; we only read plain values
    const workbook = XLSX.read(data, { type: "array", cellFormula: false, cellHTML: false, codepage: 65001, sheetRows: 600 });
    const worksheet = workbook.Sheets[workbook.SheetNames[0]];
    if (!worksheet) return void toast("The file has no sheets.");
    const matrix = XLSX.utils.sheet_to_json(worksheet, { header: 1, defval: null, raw: true, blankrows: true });
    const firstRow = worksheet["!ref"] ? XLSX.utils.decode_range(worksheet["!ref"]).s.r + 1 : 1;
    const { rows, fileError } = rowsFromMatrix(matrix, firstRow);
    if (fileError && !rows.length) return void toast(fileError);
    if (!rows.length) return void toast("No holdings found in the file.");
    if (fileError) toast(fileError);

    importRows = rows;
    importState = { fileName: file.name, busy: true, done: false };
    renderImportPreview();
    $("#importPanel").classList.remove("hidden");

    // identify companies (cheap search only; nothing is saved yet)
    const names = importRows.filter((r) => !r.error).map((r) => r.companyName);
    const todo = importRows.filter((r) => !r.error);
    $("#importProgress").textContent = "Identifying companies…";
    for (let i = 0; i < names.length; i += 100) {
      const slice = todo.slice(i, i + 100);
      try {
        const { results } = await api("/api/resolve-batch", { method: "POST", body: JSON.stringify({ names: names.slice(i, i + 100) }) });
        slice.forEach((row, k) => (row.resolution = results[k] || { status: "error" }));
      } catch (error) {
        slice.forEach((row) => (row.resolution = { status: "error" }));
        toast(error.message);
      }
      renderImportPreview();
    }
    importState.busy = false;
    $("#importProgress").textContent = "";
    renderImportPreview();
  } catch (error) {
    console.error(error);
    importState.busy = false;
    toast("Could not read the portfolio file.");
  }
}

function renderImportPreview() {
  const evald = evaluateRows();
  const count = (s) => evald.filter((x) => x.info.state === s).length;
  const ready = count("ready");
  const imported = count("imported");
  const attention = evald.filter((x) => !["ready", "imported", "pending"].includes(x.info.state)).length;
  const pending = count("pending");

  $("#importSummary").innerHTML = `<span>${importRows.length} rows</span><span class="import-ok">${imported ? `${imported} imported` : `${ready} ready`}</span><span class="import-bad">${attention} need attention</span>${pending ? `<span>${pending} identifying…</span>` : ""}`;

  $("#importRows").innerHTML = evald
    .map(({ row, info }) => {
      const res = row.resolution;
      let resolved = "—";
      if (info.company) resolved = esc(info.company.companyName);
      else if (res?.status === "ambiguous") {
        resolved = `<select data-row="${esc(row.row)}"><option value="">Choose company…</option>${res.matches
          .map((m) => `<option value="${esc(m.symbol)}" ${row.chosen === m.symbol ? "selected" : ""}>${esc(m.companyName)} — ${esc(m.symbol)}</option>`)
          .join("")}</select>`;
      }
      const sym = info.company ? `${esc(info.company.symbol)} · ${esc(info.company.exchange)}` : "—";
      return `<tr>
        <td>${esc(row.row)}</td>
        <td>${esc(row.companyName || "—")}</td>
        <td>${resolved}</td>
        <td>${sym}</td>
        <td>${Number.isFinite(row.quantity) ? esc(row.quantity) : "—"}</td>
        <td>${Number.isFinite(row.averageBuyPrice) ? money(row.averageBuyPrice) : "—"}</td>
        <td class="${info.cls}">${esc(info.label)}</td></tr>`;
    })
    .join("");

  const confirmBtn = $("#confirmImport");
  confirmBtn.textContent = ready ? `Confirm Import (${ready})` : "Confirm Import";
  confirmBtn.disabled = importState.busy || importState.done || ready === 0;
  $("#errorReport").classList.toggle("hidden", !evald.some((x) => x.info.problem));
}

async function confirmImport() {
  if (importState.busy || importState.done) return;
  const todo = evaluateRows().filter((x) => x.info.state === "ready");
  if (!todo.length) return;
  importState.busy = true;
  renderImportPreview();

  let added = 0;
  for (let i = 0; i < todo.length; i++) {
    const { row, info } = todo[i];
    $("#importProgress").textContent = `Importing ${i + 1} of ${todo.length}: ${info.company.companyName}`;
    try {
      // the server re-resolves, retrieves prices and calculates everything; we send only the 3 user fields + chosen symbol
      await api("/api/holdings", {
        method: "POST",
        body: JSON.stringify({ companyName: row.companyName, quantity: row.quantity, averageBuyPrice: row.averageBuyPrice, symbol: info.company.symbol }),
      });
      row.imported = true;
      added++;
    } catch (error) {
      row.importError = error.message;
    }
    renderImportPreview();
  }

  importState.busy = false;
  importState.done = true;
  const failed = todo.length - added;
  const total = importRows.length;
  $("#importProgress").textContent = failed || added < total
    ? `Imported ${added} of ${total} rows. Download the error report for the rest.`
    : `Successfully imported ${added} holdings.`;
  renderImportPreview();
  api("/api/imports", {
    method: "POST",
    body: JSON.stringify({ fileName: importState.fileName, rowCount: total, validCount: todo.length, errorCount: total - added, importedCount: added }),
  }).catch(() => {});
  await loadPortfolio();
  if (added === total) {
    // everything imported: show the dashboard and run the AI analysis straight away
    setTimeout(clearImport, 1800);
    show("overview");
    askAI();
  }
}

function downloadErrorReport() {
  if (typeof XLSX === "undefined") return toast("The spreadsheet writer could not be loaded.");
  const problems = evaluateRows()
    .filter((x) => x.info.problem)
    .map(({ row, info }) => ({
      row: row.row,
      companyName: row.companyName,
      rawQuantity: row.rawQuantity,
      rawAverageBuyPrice: row.rawAverageBuyPrice,
      status: info.problem,
      message: info.label,
    }));
  if (!problems.length) return toast("No errors to report");
  const sheet = XLSX.utils.aoa_to_sheet(errorReportMatrix(problems));
  sheet["!cols"] = [{ wch: 12 }, { wch: 32 }, { wch: 12 }, { wch: 18 }, { wch: 14 }, { wch: 56 }];
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, "Import Errors");
  XLSX.writeFile(book, "Growfolio_Import_Errors.xlsx");
}

/* ------------------------------ Growfolio AI ------------------------------ */
async function askAI() {
  if (!session) return show("auth");
  const out = $("#aiAnswer");
  if (!portfolio.holdings?.length) return void (out.textContent = "Add at least one holding before requesting portfolio analysis.");
  const button = $("#askAi");
  button.disabled = true;
  out.textContent = "Analyzing your portfolio…";
  try {
    // only the question is sent; the server loads your saved portfolio itself
    const result = await api("/api/ai", {
      method: "POST",
      body: JSON.stringify({ question: $("#aiPrompt").value.trim() || "Summarize my portfolio, concentration, gains, losses and historical risk." }),
    });
    out.textContent = result.text;
  } catch (error) {
    out.textContent = error.message;
  } finally {
    button.disabled = false;
  }
}

/* ------------------------------ export ------------------------------ */
async function exportExcel() {
  if (!session) return show("auth");
  const button = $("#exportBtn");
  button.disabled = true;
  try {
    const response = await api("/api/export");
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement("a");
    link.href = url;
    link.download = "Growfolio_Portfolio.xlsx";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  } catch (error) {
    toast(error.message);
  } finally {
    button.disabled = false;
  }
}

init();
