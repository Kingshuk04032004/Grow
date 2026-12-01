// Pure helpers shared by the browser (app.js) and the Node tests. No DOM access here.

export const MAX_IMPORT_ROWS = 500;
export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;

/** Escape text for safe use inside innerHTML (element text AND quoted attributes). */
export const esc = (x) =>
  String(x ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** Neutralise spreadsheet formula injection in cells we WRITE (error report): leading = + - @ get an apostrophe. */
export const safeCell = (v) => {
  if (v === null || v === undefined) return "";
  if (typeof v !== "string") return v;
  return /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
};

const compactName = (s) => String(s).toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]/g, "");

/** "₹2,450.50" | "2450" | 2450 -> number; anything else -> NaN. Blank is NaN, not 0. */
export function parseNumber(v) {
  if (typeof v === "number") return v;
  if (typeof v !== "string") return NaN;
  const t = v.replace(/[₹,\s]|rs\.?/gi, "");
  return /^[+-]?(\d+\.?\d*|\.\d+)$/.test(t) ? Number(t) : NaN;
}

const norm = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

/** Locate the three required columns from header text (case/spacing/BOM tolerant). */
export function findColumns(headers) {
  const h = headers.map(norm);
  const find = (...opts) => h.findIndex((x) => opts.includes(x));
  const name = find("companyname", "company", "name", "stock", "stockname");
  const qty = find("quantity", "qty", "shares", "noofshares");
  const price = find("averagebuyprice", "avgbuyprice", "averageprice", "avgprice", "buyprice", "avgcost", "averagecost");
  return name >= 0 && qty >= 0 && price >= 0 ? { name, qty, price } : null;
}

/**
 * Turn a sheet matrix (array of row arrays) into validated import rows.
 * `firstRowNumber` is the spreadsheet row number of matrix[0], so error messages cite the real row.
 * @returns {{rows: Array, fileError?: string}}
 */
export function rowsFromMatrix(matrix, firstRowNumber = 1) {
  const m = Array.isArray(matrix) ? matrix : [];
  let headerAt = -1;
  let cols = null;
  for (let i = 0; i < Math.min(m.length, 10); i++) {
    const c = findColumns((m[i] || []).map((x) => x ?? ""));
    if (c) {
      headerAt = i;
      cols = c;
      break;
    }
  }
  if (!cols) return { rows: [], fileError: "Could not find the required columns: Company Name, Quantity and Average Buy Price." };

  const rows = [];
  const seen = new Map();
  for (let i = headerAt + 1; i < m.length; i++) {
    const r = m[i] || [];
    const rawName = r[cols.name];
    const rawQty = r[cols.qty];
    const rawAvg = r[cols.price];
    const blank = (v) => v === null || v === undefined || String(v).trim() === "";
    if (blank(rawName) && blank(rawQty) && blank(rawAvg)) continue; // empty spreadsheet row
    if (rows.length >= MAX_IMPORT_ROWS) return { rows, fileError: `Too many rows. The limit is ${MAX_IMPORT_ROWS} holdings per import.` };

    const row = {
      row: firstRowNumber + i,
      companyName: String(rawName ?? "").replace(/[\u0000-\u001F]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120),
      quantity: parseNumber(rawQty),
      averageBuyPrice: parseNumber(rawAvg),
      rawQuantity: rawQty ?? "",
      rawAverageBuyPrice: rawAvg ?? "",
      error: "",
    };
    if (!row.companyName) row.error = "Company name is blank";
    else if (/^[=+\-@]/.test(row.companyName)) row.error = "Company name looks like a formula";
    else if (!Number.isFinite(row.quantity)) row.error = "Quantity is not a valid number";
    else if (row.quantity <= 0) row.error = "Quantity must be greater than 0";
    else if (!Number.isInteger(row.quantity)) row.error = "Quantity must be a whole number";
    else if (row.quantity > 1e9) row.error = "Quantity is unreasonably large";
    else if (!Number.isFinite(row.averageBuyPrice)) row.error = "Average Buy Price is not a valid number";
    else if (row.averageBuyPrice <= 0) row.error = "Average Buy Price must be greater than 0";
    else if (row.averageBuyPrice > 1e7) row.error = "Average Buy Price is unreasonably large";
    else {
      const key = compactName(row.companyName);
      if (seen.has(key)) row.error = `Duplicate of row ${seen.get(key)}; combine into one row`;
      else seen.set(key, row.row);
    }
    rows.push(row);
  }
  return { rows };
}

export const ERROR_REPORT_HEADERS = ["Row Number", "Company Name", "Quantity", "Average Buy Price", "Status", "Error Message"];

/** Rows for Growfolio_Import_Errors.xlsx. `problems` = [{row, companyName, rawQuantity, rawAverageBuyPrice, status, message}] */
export function errorReportMatrix(problems) {
  return [
    ERROR_REPORT_HEADERS,
    ...problems.map((p) => [p.row, safeCell(p.companyName), safeCell(p.rawQuantity), safeCell(p.rawAverageBuyPrice), p.status, safeCell(p.message)]),
  ];
}
