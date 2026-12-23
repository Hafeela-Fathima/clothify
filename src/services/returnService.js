import { supabase } from "../supabase";
import { PAYMENT_METHODS, getPaymentMethodLabel } from "./saleService";

/* =====================================================================
   Clothify - Return service
   All Supabase calls for sale returns, refunds and adjusted bill balances.
   Functions that talk to the database THROW an Error with a friendly,
   ready-to-show message. In a page, use:
     try { ... } catch (error) { setMessage(error.message) }

   Returns are created ONLY by the database function create_return(), and
   refunds are added ONLY by create_return() (together with the return) or
   record_refund() (later). Nobody can edit or delete a return, a returned
   item or a refund.
   Exchanges are created ONLY by the database function create_exchange().
   The database works out the value of the returned goods (GST included)
   from the saved bill, puts restocked items back in stock, and checks
   every refund:
     1. the refunds of one return cannot be more than that return's value
     2. all refunds of a bill cannot be more than the shop owes the customer
   Several part refunds on the same return are allowed.

   No payment gateway is used. A refund is recorded by hand after the
   cashier has given the money back.

   Needs 05_returns_upgrade.sql (the corrected version that also returns
   refundable_now).
   ===================================================================== */

const MAX_ITEMS = 100; // same limit as create_return()
const MAX_REFUNDS = 10; // same limit as create_return()
const MAX_QUANTITY = 100000; // same limit as create_return()
const MAX_MONEY = 10000000; // same app rule as saleService
const MAX_REASON_LENGTH = 200; // the database cuts longer text, so we warn instead
const MAX_REFERENCE_LENGTH = 100;
const MAX_PAGE_SIZE = 200;
const DEFAULT_PAGE_SIZE = 25;
const MAX_MATCHED_BILLS = 50; // bills looked up when searching by invoice number

const REMAINDER_ACTIONS = ["cash_refund", "store_credit"];

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/* ---------------------------------------------------------------------
   Labels (for the screens)
   --------------------------------------------------------------------- */

// The statuses of the sale_balances view (a bill's status AFTER returns and refunds).
export const ADJUSTED_STATUS_LABELS = {
  paid: "Paid",
  unpaid: "Unpaid",
  partially_paid: "Partially paid",
  refund_due: "Refund due",
  returned: "Returned",
};

export function getAdjustedStatusLabel(status) {
  return ADJUSTED_STATUS_LABELS[status] ?? String(status ?? "");
}

/* ---------------------------------------------------------------------
   Small helpers
   --------------------------------------------------------------------- */

function text(value) {
  return String(value ?? "").trim();
}

function isBlank(value) {
  return value === null || value === undefined || String(value).trim() === "";
}

function roundMoney(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

function toCents(value) {
  return Math.round(Number(value) * 100);
}

function rupees(value) {
  return `\u20B9${Number(value).toFixed(2)}`;
}

function num(value) {
  return Number(value ?? 0);
}

/* ---------------------------------------------------------------------
   Friendly error messages
   context: 'create' (new return), 'refund' (later refund),
            'exchange' (new exchange) or '' (reading)
   --------------------------------------------------------------------- */

function friendlyReturnError(error, context = "") {
  const message = error?.message || "";
  const lower = message.toLowerCase();
  const code = error?.code || "";

  if (lower.includes("failed to fetch") || lower.includes("network")) {
    if (context === "create") {
      return "Cannot reach the server. The return may or may not have been saved. Press Save again: the same return will not be created twice.";
    }
    if (context === "refund") {
      return "Cannot reach the server. The refund may or may not have been saved. Please open the return and check its refunds before trying again.";
    }
    if (context === "exchange") {
      return "Cannot reach the server. The exchange may or may not have been saved. Please check the Returns list and Sales History before trying again.";
    }
    return "Cannot reach the server. Please check your internet connection.";
  }
  if (code === "PGRST301" || lower.includes("jwt expired")) {
    return "Your session has expired. Please sign in again.";
  }
  // The database functions are missing: the migration has not been run.
  if (code === "PGRST202") {
    if (context === "exchange") {
      return "The exchange function was not found in the database, or its parameters do not match.";
    }
    return "The returns functions are missing in the database. Please run supabase/05_returns_upgrade.sql first.";
  }
  if (code === "PGRST205" || code === "42P01") {
    return "A returns table is missing in the database. Please run supabase/05_returns_upgrade.sql first.";
  }
  if (code === "PGRST103") return "That page of results does not exist.";
  if (code === "23505") {
    if (message.includes("client_token")) {
      return context === "exchange"
        ? "This exchange has already been saved."
        : "This return has already been saved.";
    }
    if (message.includes("return_number")) {
      return "That return number is already used. Please try saving the return again.";
    }
    return "This record already exists.";
  }
  if (code === "23503")
    return "The bill or one of its items no longer exists. Please refresh the page.";
  if (code === "23514") {
    if (message.includes("reason"))
      return "Please give a reason for the return.";
    if (message.includes("quantity")) return "Quantity must be at least 1.";
    if (message.includes("sale_refunds_amount"))
      return "Every refund must be more than 0.";
    return "One of the values is not allowed. Please check the return.";
  }
  if (code === "22003") return "One of the numbers is too large.";
  if (code === "22P02")
    return "One of the values is not valid. Please refresh the page and try again.";
  if (code === "22007" || code === "22008")
    return "One of the dates is not valid.";
  if (code === "40001" || code === "40P01") {
    return "The system was busy with another bill. Please try again.";
  }
  if (code === "42501") return "You do not have permission to do this.";
  // Messages we wrote ourselves inside the database functions and triggers,
  // for example "Cannot return 3 of Shirt (SKU): only 1 left to return".
  if (code === "P0001") {
    if (message === "Bill not found") {
      return "This bill could not be found, or you do not have access to it.";
    }
    if (message === "Return not found") {
      return "This return could not be found, or you do not have access to it.";
    }
    return message;
  }
  return "Something went wrong. Please try again.";
}

function fail(error, context = "") {
  console.error("[returnService]", error);
  const friendly = new Error(friendlyReturnError(error, context));
  friendly.original = error;
  throw friendly;
}

function invalid(message) {
  const error = new Error(message);
  error.validationErrors = [message];
  throw error;
}

/* ---------------------------------------------------------------------
   Client token (stops double returns)
   One random token is made for each return. If the same token reaches the
   database twice (double-click, slow network, retry, page refresh), the
   database returns the return it already saved instead of making a second.

   createReturn() handles this for you:
     - it makes a token the first time it is called for a bill,
     - it KEEPS the token if saving fails, so pressing Save again is safe,
     - it throws the token away once the return is saved.
   Every bill has its OWN pending token, so going to another bill and coming
   back (for example after a network error) still uses the same token and can
   never create a second copy of a return that was already saved.
   Call resetReturnToken(saleId) when the cashier cancels a return on purpose
   (resetReturnToken() with no bill forgets all pending tokens, for example on
   sign-out). Tokens are also kept in sessionStorage, so a page refresh during
   a bad network does not lose them.
   --------------------------------------------------------------------- */

const TOKEN_STORAGE_KEY = "clothify.pendingReturnTokens";
const MAX_PENDING_TOKENS = 20; // oldest ones are forgotten beyond this
let pendingTokens = null; // { [saleId in lower case]: token }

function makeUuid() {
  const c = typeof globalThis !== "undefined" ? globalThis.crypto : undefined;
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  // randomUUID only exists on HTTPS and localhost, so keep a fallback.
  const bytes = new Uint8Array(16);
  if (c && typeof c.getRandomValues === "function") {
    c.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1)
      bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40; // version 4
  bytes[8] = (bytes[8] & 0x3f) | 0x80; // variant
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(
    "",
  );
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function readStoredTokens() {
  const tokens = {};
  try {
    const raw = globalThis.sessionStorage?.getItem(TOKEN_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      Object.entries(parsed).forEach(([saleId, token]) => {
        if (UUID_PATTERN.test(saleId) && UUID_PATTERN.test(String(token)))
          tokens[saleId] = String(token);
      });
    }
  } catch {
    // storage can be blocked or hold old text, the in-memory tokens still work
  }
  return tokens;
}

function writeStoredTokens(tokens) {
  try {
    if (Object.keys(tokens).length > 0) {
      globalThis.sessionStorage?.setItem(
        TOKEN_STORAGE_KEY,
        JSON.stringify(tokens),
      );
    } else {
      globalThis.sessionStorage?.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // ignore: the in-memory tokens still work
  }
}

function loadTokens() {
  if (!pendingTokens) pendingTokens = readStoredTokens();
  return pendingTokens;
}

// Returns the token for the return being made on this bill (creates it the first time).
export function getReturnToken(saleId) {
  const id = text(saleId).toLowerCase();
  const tokens = loadTokens();
  if (!tokens[id]) {
    tokens[id] = makeUuid();
    const ids = Object.keys(tokens);
    if (ids.length > MAX_PENDING_TOKENS) delete tokens[ids[0]]; // forget the oldest
    writeStoredTokens(tokens);
  }
  return tokens[id];
}

// Forgets the pending token of one bill (so its next return gets a new token),
// or of ALL bills when no saleId is given.
export function resetReturnToken(saleId = null) {
  const tokens = loadTokens();
  if (isBlank(saleId)) {
    Object.keys(tokens).forEach((id) => delete tokens[id]);
  } else {
    delete tokens[text(saleId).toLowerCase()];
  }
  writeStoredTokens(tokens);
}

/* ---------------------------------------------------------------------
   Checking what the person typed (same rules as the database, so the
   cashier gets a clear message before anything is sent)
   --------------------------------------------------------------------- */

function normalizePaymentMethod(value) {
  const method = text(value).toLowerCase();
  return method === "gpay" ? "upi" : method;
}

function cleanRefund(refund, label) {
  const method = normalizePaymentMethod(refund?.method);
  if (!PAYMENT_METHODS.includes(method)) {
    invalid(`${label}: choose Cash, UPI or Card.`);
  }
  const amount = Number(refund?.amount);
  if (
    isBlank(refund?.amount) ||
    !Number.isFinite(amount) ||
    amount <= 0 ||
    amount > MAX_MONEY
  ) {
    invalid(`${label}: enter an amount more than 0.`);
  }
  const reference = text(refund?.reference);
  if (reference.length > MAX_REFERENCE_LENGTH) {
    invalid(
      `${label}: the reference is too long (maximum ${MAX_REFERENCE_LENGTH} characters).`,
    );
  }
  const rounded = roundMoney(amount);
  if (rounded <= 0) invalid(`${label}: enter an amount more than 0.`);
  return { method, amount: rounded, reference };
}

function cleanRefunds(refunds) {
  const list = refunds ?? [];
  if (!Array.isArray(list)) invalid("Refunds must be a list.");
  if (list.length > MAX_REFUNDS) {
    invalid(`A return can have at most ${MAX_REFUNDS} refunds.`);
  }
  return list.map((refund, index) =>
    cleanRefund(refund, `Refund ${index + 1}`),
  );
}

function cleanItems(items) {
  if (!Array.isArray(items) || items.length === 0)
    invalid("Choose at least one item to return.");
  if (items.length > MAX_ITEMS) {
    invalid(`A return can have at most ${MAX_ITEMS} different items.`);
  }
  const seen = new Set();
  return items.map((item, index) => {
    const label = `Item ${index + 1}`;
    const saleItemId = text(item?.saleItemId);
    if (!UUID_PATTERN.test(saleItemId))
      invalid(`${label}: please choose the item from the bill again.`);
    const quantity = Number(item?.quantity);
    if (
      isBlank(item?.quantity) ||
      !Number.isInteger(quantity) ||
      quantity < 1 ||
      quantity > MAX_QUANTITY
    ) {
      invalid(`${label}: quantity must be a whole number from 1 to 100,000.`);
    }
    const key = saleItemId.toLowerCase();
    if (seen.has(key)) {
      invalid(
        "The same item appears twice in the return. Combine it into one line.",
      );
    }
    seen.add(key);
    // restock: true = put the item back in stock, false = damaged, do not restock
    return {
      sale_item_id: saleItemId,
      quantity,
      restock: item?.restock !== false,
    };
  });
}

/* ---------------------------------------------------------------------
   Result shapes
   --------------------------------------------------------------------- */

// create_return() and record_refund() both return a short summary of the return.
function normalizeReturnResult(data) {
  if (!data || !data.return_id) {
    throw new Error(
      "The server did not send back the return. Please check the Returns list before trying again.",
    );
  }
  const total = num(data.total_amount);
  const refundTotal = num(data.refund_total);
  return {
    return_id: data.return_id,
    return_number: data.return_number,
    return_date: data.return_date,
    sale_id: data.sale_id,
    invoice_number: data.invoice_number,
    taxable_amount: num(data.taxable_amount),
    cgst_amount: num(data.cgst_amount),
    sgst_amount: num(data.sgst_amount),
    igst_amount: num(data.igst_amount),
    tax_total: num(data.tax_total),
    total_amount: total, // value of the goods returned, GST included
    refund_total: refundTotal, // refunds given so far against THIS return
    refund_remaining: Math.max(0, roundMoney(total - refundTotal)), // what is left on this return
    // The most that can be refunded on this return right now (also limited by what
    // the shop owes for the whole bill). null if the database did not send it.
    refundable_now:
      data.refundable_now === undefined ? null : num(data.refundable_now),
    sale_net_total: num(data.sale_net_total), // bill total after all returns
    sale_balance_due: num(data.sale_balance_due), // the customer still owes this
    sale_refund_due: num(data.sale_refund_due), // the shop still owes the customer this
    // true means this return was ALREADY saved earlier (double-click or retry)
    // and no new return was made. Show that return instead of an error.
    duplicate: data.duplicate === true,
  };
}

/* ---------------------------------------------------------------------
   Creating a return
   --------------------------------------------------------------------- */

const returnsInFlight = new Map(); // token -> the request that is running

async function submitReturn(rpcParams, token, managed) {
  const billKey = rpcParams.p_sale_id.toLowerCase();
  const { data, error } = await supabase.rpc("create_return", {
    ...rpcParams,
    p_client_token: token,
  });
  if (error) {
    // Very rare: this token belongs to another return. Use a fresh one next time.
    if (managed && /token has already been used/i.test(error.message || "")) {
      if (loadTokens()[billKey] === token) resetReturnToken(billKey);
    }
    fail(error, "create");
  }
  const result = normalizeReturnResult(data);
  // The return is saved (or was already saved), so the next return on this bill needs a new token.
  if (managed && loadTokens()[billKey] === token) resetReturnToken(billKey);
  return result;
}

// Creates a return in ONE database transaction: the return, its items, the
// stock going back (only for items marked restock) and any refunds are all
// saved, or nothing is.
//
//   saleId     the bill the goods came from
//   items      [{ saleItemId, quantity, restock? }]
//              saleItemId = the id of the line on the bill (sale_items.id).
//              restock: true (default) puts the item back in stock,
//              false = damaged, NOT put back in stock.
//   reason     why the goods came back (required, up to 200 characters)
//   refunds    [{ method: 'cash' | 'upi' | 'card', amount, reference? }]
//              Optional. Money the cashier has just given back. Leave empty
//              to refund later with recordRefund().
//   clientToken  optional. Normally leave it out: the service makes one for
//              this bill, keeps it while saving fails (even if the cashier opens
//              another bill meanwhile), and renews it after success.
//
// Returns { return_id, return_number, return_date, sale_id, invoice_number,
//   taxable_amount, cgst_amount, sgst_amount, igst_amount, tax_total,
//   total_amount, refund_total, refund_remaining, refundable_now,
//   sale_net_total, sale_balance_due, sale_refund_due, duplicate }
export async function createReturn({
  saleId,
  items,
  reason,
  refunds = [],
  clientToken = null,
} = {}) {
  const id = text(saleId);
  if (!UUID_PATTERN.test(id)) invalid("Please choose a bill.");

  const cleanReason = text(reason);
  if (!cleanReason) invalid("Please give a reason for the return.");
  if (cleanReason.length > MAX_REASON_LENGTH) {
    invalid(
      `The reason is too long (maximum ${MAX_REASON_LENGTH} characters).`,
    );
  }

  const rpcParams = {
    p_sale_id: id,
    p_items: cleanItems(items),
    p_reason: cleanReason,
    p_refunds: cleanRefunds(refunds),
  };

  const managed = isBlank(clientToken);
  if (!managed && !UUID_PATTERN.test(text(clientToken))) {
    invalid("The return token is not valid.");
  }
  const token = managed ? getReturnToken(id) : text(clientToken);

  // A second click while the first request is still running joins the same request.
  const running = returnsInFlight.get(token);
  if (running) return running;

  const request = submitReturn(rpcParams, token, managed).finally(() => {
    returnsInFlight.delete(token);
  });
  returnsInFlight.set(token, request);
  return request;
}

/* ---------------------------------------------------------------------
   Items of a bill that can still be returned
   (for the "choose items to return" screen)
   --------------------------------------------------------------------- */

const RETURNABLE_ITEM_SELECT = `
  id, line_no, variant_id, product_name, sku, size, colour, hsn_code,
  quantity, unit_price, gst_rate, line_total
`;

// Loads the lines of a bill with how many were sold, how many were already
// returned and how many can still be returned. Pass each line's sale_item_id
// to createReturn(). The database checks the limits again when saving.
export async function getReturnableItems(saleId) {
  const id = text(saleId);
  if (!UUID_PATTERN.test(id)) invalid("Please choose a bill.");

  const [itemsResult, returnsResult] = await Promise.all([
    supabase
      .from("sale_items")
      .select(RETURNABLE_ITEM_SELECT)
      .eq("sale_id", id)
      .order("line_no", { ascending: true }),
    supabase.from("sale_returns").select("id").eq("sale_id", id),
  ]);
  if (itemsResult.error) fail(itemsResult.error);
  if (returnsResult.error) fail(returnsResult.error);
  if ((itemsResult.data ?? []).length === 0) {
    throw new Error(
      "This bill could not be found, or you do not have access to it.",
    );
  }

  const returnedByItem = new Map();
  const returnIds = (returnsResult.data ?? []).map((row) => row.id);
  if (returnIds.length > 0) {
    const { data, error } = await supabase
      .from("sale_return_items")
      .select("sale_item_id, quantity")
      .in("return_id", returnIds);
    if (error) fail(error);
    (data ?? []).forEach((row) => {
      returnedByItem.set(
        row.sale_item_id,
        (returnedByItem.get(row.sale_item_id) ?? 0) + Number(row.quantity),
      );
    });
  }

  return itemsResult.data.map((row) => {
    const sold = Number(row.quantity);
    const returned = returnedByItem.get(row.id) ?? 0;
    return {
      sale_item_id: row.id,
      line_no: Number(row.line_no),
      variant_id: row.variant_id,
      product_name: row.product_name,
      sku: row.sku,
      size: row.size ?? "",
      colour: row.colour ?? "",
      hsn_code: row.hsn_code ?? "",
      unit_price: num(row.unit_price),
      gst_rate: num(row.gst_rate),
      line_total: num(row.line_total),
      sold_quantity: sold,
      returned_quantity: returned,
      returnable_quantity: Math.max(0, sold - returned),
    };
  });
}

/* ---------------------------------------------------------------------
   Adjusted balances (a bill AFTER its returns and refunds)
   Cashiers see only their own bills, the owner sees all: this is
   enforced by the database.
   --------------------------------------------------------------------- */

const BALANCE_SELECT = `
  sale_id, invoice_number, invoice_date, total_amount, amount_paid,
  returned_total, refunded_total, net_total, net_paid,
  balance_due, refund_due, adjusted_status
`;

function normalizeBalance(row) {
  const balanceDue = num(row.balance_due);
  const refundDue = num(row.refund_due);
  return {
    sale_id: row.sale_id,
    invoice_number: row.invoice_number,
    invoice_date: row.invoice_date,
    total_amount: num(row.total_amount), // original bill total
    amount_paid: num(row.amount_paid), // all payments received
    returned_total: num(row.returned_total), // value of all returns
    refunded_total: num(row.refunded_total), // money given back
    net_total: num(row.net_total), // bill total after returns
    net_paid: num(row.net_paid), // payments received minus refunds given
    balance_due: balanceDue, // the customer still owes this
    refund_due: refundDue, // the shop still owes the customer this
    adjusted_status: row.adjusted_status,
    adjusted_status_label: getAdjustedStatusLabel(row.adjusted_status),
    has_balance: balanceDue > 0,
    has_refund_due: refundDue > 0,
  };
}

// The adjusted balance of ONE bill.
export async function getSaleBalance(saleId) {
  const id = text(saleId);
  if (!UUID_PATTERN.test(id)) invalid("Please choose a bill.");
  const { data, error } = await supabase
    .from("sale_balances")
    .select(BALANCE_SELECT)
    .eq("sale_id", id)
    .maybeSingle();
  if (error) fail(error);
  if (!data)
    throw new Error(
      "This bill could not be found, or you do not have access to it.",
    );
  return normalizeBalance(data);
}

// The adjusted balances of several bills at once (for example the bills on
// one page of Sales History). Returns an object keyed by sale_id.
export async function getSaleBalances(saleIds) {
  const ids = [...new Set((saleIds ?? []).map(text).filter(Boolean))];
  if (ids.length === 0) return {};
  if (ids.length > MAX_PAGE_SIZE)
    invalid(`Please ask for at most ${MAX_PAGE_SIZE} bills at a time.`);
  if (ids.some((id) => !UUID_PATTERN.test(id)))
    invalid("One of the bills is not valid.");
  const { data, error } = await supabase
    .from("sale_balances")
    .select(BALANCE_SELECT)
    .in("sale_id", ids);
  if (error) fail(error);
  const result = {};
  (data ?? []).forEach((row) => {
    result[row.sale_id] = normalizeBalance(row);
  });
  return result;
}

function checkDate(value, label) {
  const clean = text(value);
  if (!clean) return "";
  if (
    !DATE_PATTERN.test(clean) ||
    Number.isNaN(new Date(`${clean}T00:00:00`).getTime())
  ) {
    invalid(`${label} is not a valid date.`);
  }
  return clean;
}

// Makes the search text safe to use inside a filter (removes characters
// that have a special meaning there).
function cleanSearch(value) {
  return text(value)
    .replace(/[,()%*\\"]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function pageNumbers(page, pageSize) {
  const safePage = Math.max(1, Math.floor(Number(page)) || 1);
  const safeSize = Math.min(
    MAX_PAGE_SIZE,
    Math.max(1, Math.floor(Number(pageSize)) || DEFAULT_PAGE_SIZE),
  );
  const start = (safePage - 1) * safeSize;
  return { safePage, safeSize, start, end: start + safeSize - 1 };
}

// Loads one page of bills with their adjusted balance, newest first.
//   search     part of the invoice number
//   status     'all' | 'paid' | 'unpaid' | 'partially_paid' | 'refund_due' | 'returned'
//              | 'due' ('due' = unpaid + partially paid: money still to collect)
//   fromDate, toDate   'YYYY-MM-DD' strings from a date input (invoice date)
//   page, pageSize     pageSize is 1 to 200 (default 25)
// Returns { balances, total, page, pageSize, totalPages }
export async function listSaleBalances({
  search = "",
  status = "all",
  fromDate = "",
  toDate = "",
  page = 1,
  pageSize = DEFAULT_PAGE_SIZE,
} = {}) {
  const from = checkDate(fromDate, 'The "from" date');
  const to = checkDate(toDate, 'The "to" date');
  if (from && to && from > to)
    invalid('The "from" date is after the "to" date.');

  let query = supabase
    .from("sale_balances")
    .select(BALANCE_SELECT, { count: "exact" });

  if (status === "due") {
    query = query.in("adjusted_status", ["unpaid", "partially_paid"]);
  } else if (ADJUSTED_STATUS_LABELS[status]) {
    query = query.eq("adjusted_status", status);
  }
  if (from) query = query.gte("invoice_date", from);
  if (to) query = query.lte("invoice_date", to);
  const term = cleanSearch(search);
  if (term) query = query.ilike("invoice_number", `%${term}%`);

  const { safePage, safeSize, start, end } = pageNumbers(page, pageSize);
  const { data, error, count } = await query
    .order("invoice_date", { ascending: false })
    .order("invoice_number", { ascending: false })
    .range(start, end);
  if (error) fail(error);

  const total = count ?? 0;
  return {
    balances: (data ?? []).map(normalizeBalance),
    total,
    page: safePage,
    pageSize: safeSize,
    totalPages: Math.max(1, Math.ceil(total / safeSize)),
  };
}

/* ---------------------------------------------------------------------
   Exchanges linked to returns
   --------------------------------------------------------------------- */

const EXCHANGE_SELECT = `
  id, return_id, original_sale_id, replacement_sale_id, credit_used,
  created_at, created_by
`;

// The exchanges of the given returns, keyed by return id.
async function loadExchanges(returnIds) {
  const byReturn = new Map();
  if (returnIds.length === 0) return byReturn;
  const { data, error } = await supabase
    .from("sale_exchanges")
    .select(EXCHANGE_SELECT)
    .in("return_id", returnIds);
  if (error) fail(error);
  (data ?? []).forEach((row) => {
    const list = byReturn.get(row.return_id) ?? [];
    list.push({ ...row, credit_used: num(row.credit_used) });
    byReturn.set(row.return_id, list);
  });
  return byReturn;
}

function creditInCents(exchanges) {
  return exchanges.reduce((sum, row) => sum + toCents(row.credit_used), 0);
}

/* ---------------------------------------------------------------------
   Store credit issued for returns (redeemed credit is not counted here)
   --------------------------------------------------------------------- */

// Issued store credit of the given returns, in cents, keyed by return id.
async function loadIssuedCredit(returnIds) {
  const byReturn = new Map();
  if (returnIds.length === 0) return byReturn;
  const { data, error } = await supabase
    .from("store_credit_transactions")
    .select("return_id, amount")
    .eq("transaction_type", "issued")
    .in("return_id", returnIds);
  if (error) fail(error);
  (data ?? []).forEach((row) => {
    byReturn.set(
      row.return_id,
      (byReturn.get(row.return_id) ?? 0) + toCents(row.amount),
    );
  });
  return byReturn;
}

/* ---------------------------------------------------------------------
   Returns list
   --------------------------------------------------------------------- */

const RETURN_LIST_SELECT = `
  id, return_number, return_date, sale_id, reason, tax_total, total_amount,
  created_by, created_by_name, created_at
`;

// Loads one page of returns, newest first.
//   search     part of the return number, the reason or the bill's invoice number
//   saleId     only the returns of this bill
//   fromDate, toDate   'YYYY-MM-DD' strings from a date input (return date)
//   page, pageSize     pageSize is 1 to 200 (default 25)
// Returns { returns, total, page, pageSize, totalPages }
// Each return has invoice_number, customer_name, refunded_total and
// refund_remaining (what is left to refund on THIS return; the bill as a
// whole may allow less, see getReturn().refundable_now).
export async function listReturns({
  search = "",
  saleId = "",
  fromDate = "",
  toDate = "",
  page = 1,
  pageSize = DEFAULT_PAGE_SIZE,
} = {}) {
  const from = checkDate(fromDate, 'The "from" date');
  const to = checkDate(toDate, 'The "to" date');
  if (from && to && from > to)
    invalid('The "from" date is after the "to" date.');
  const billId = text(saleId);
  if (billId && !UUID_PATTERN.test(billId)) invalid("Please choose a bill.");

  let query = supabase
    .from("sale_returns")
    .select(RETURN_LIST_SELECT, { count: "exact" });

  if (billId) query = query.eq("sale_id", billId);
  if (from) query = query.gte("return_date", from);
  if (to) query = query.lte("return_date", to);

  const term = cleanSearch(search);
  if (term) {
    // Also find returns by the invoice number of their bill.
    const { data: matchedBills, error: billError } = await supabase
      .from("sales")
      .select("id")
      .ilike("invoice_number", `%${term}%`)
      .limit(MAX_MATCHED_BILLS);
    if (billError) fail(billError);
    const billIds = (matchedBills ?? []).map((row) => row.id);
    const parts = [`return_number.ilike.*${term}*`, `reason.ilike.*${term}*`];
    if (billIds.length > 0) parts.push(`sale_id.in.(${billIds.join(",")})`);
    query = query.or(parts.join(","));
  }

  const { safePage, safeSize, start, end } = pageNumbers(page, pageSize);
  const { data, error, count } = await query
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(start, end);
  if (error) fail(error);

  const rows = data ?? [];
  const returnIds = rows.map((row) => row.id);
  const saleIds = [...new Set(rows.map((row) => row.sale_id))];

  // Invoice numbers and the money already refunded for the returns on this page
  const [salesResult, refundsResult, exchangesByReturn, issuedByReturn] =
    await Promise.all([
      saleIds.length > 0
        ? supabase
            .from("sales")
            .select("id, invoice_number, customer_name")
            .in("id", saleIds)
        : Promise.resolve({ data: [], error: null }),
      returnIds.length > 0
        ? supabase
            .from("sale_refunds")
            .select("return_id, amount")
            .in("return_id", returnIds)
        : Promise.resolve({ data: [], error: null }),
      loadExchanges(returnIds),
      loadIssuedCredit(returnIds),
    ]);
  if (salesResult.error) fail(salesResult.error);
  if (refundsResult.error) fail(refundsResult.error);

  const billById = new Map(
    (salesResult.data ?? []).map((row) => [row.id, row]),
  );
  const refundedByReturn = new Map();
  (refundsResult.data ?? []).forEach((row) => {
    refundedByReturn.set(
      row.return_id,
      (refundedByReturn.get(row.return_id) ?? 0) + toCents(row.amount),
    );
  });

  const total = count ?? 0;
  return {
    returns: rows.map((row) => {
      const bill = billById.get(row.sale_id);
      const returnTotal = num(row.total_amount);
      const refunded = (refundedByReturn.get(row.id) ?? 0) / 100;
      const exchanges = exchangesByReturn.get(row.id) ?? [];
      const creditUsed = creditInCents(exchanges) / 100;
      const storeCredit = (issuedByReturn.get(row.id) ?? 0) / 100;
      return {
        id: row.id,
        return_number: row.return_number,
        return_date: row.return_date,
        sale_id: row.sale_id,
        invoice_number: bill?.invoice_number ?? "",
        customer_name: bill?.customer_name ?? "",
        reason: row.reason ?? "",
        tax_total: num(row.tax_total),
        total_amount: returnTotal,
        refunded_total: refunded,
        refund_remaining: Math.max(
          0,
          roundMoney(returnTotal - refunded - creditUsed - storeCredit),
        ),
        exchange: exchanges[0] ?? null,
        exchange_credit_used: creditUsed,
        store_credit_issued: storeCredit,
        created_by: row.created_by,
        created_by_name: row.created_by_name ?? "",
        created_at: row.created_at,
      };
    }),
    total,
    page: safePage,
    pageSize: safeSize,
    totalPages: Math.max(1, Math.ceil(total / safeSize)),
  };
}

/* ---------------------------------------------------------------------
   One return in full (details, returned items, refunds, the bill's balance)
   --------------------------------------------------------------------- */

const RETURN_SELECT = `
  id, return_number, return_date, sale_id, reason,
  taxable_amount, cgst_amount, sgst_amount, igst_amount, tax_total, total_amount,
  created_by, created_by_name, created_at
`;

const RETURN_ITEM_SELECT = `
  id, line_no, sale_item_id, variant_id, product_name, sku, size, colour,
  hsn_code, gst_rate, quantity, restock,
  taxable_amount, cgst_amount, sgst_amount, igst_amount, line_total
`;

const REFUND_SELECT = `
  id, return_id, sale_id, method, amount, reference, refunded_at,
  created_by, created_by_name
`;

function normalizeReturnItem(row) {
  return {
    id: row.id,
    line_no: Number(row.line_no),
    sale_item_id: row.sale_item_id,
    variant_id: row.variant_id,
    product_name: row.product_name,
    sku: row.sku,
    size: row.size ?? "",
    colour: row.colour ?? "",
    hsn_code: row.hsn_code ?? "",
    gst_rate: num(row.gst_rate),
    quantity: Number(row.quantity),
    restock: row.restock === true,
    taxable_amount: num(row.taxable_amount),
    cgst_amount: num(row.cgst_amount),
    sgst_amount: num(row.sgst_amount),
    igst_amount: num(row.igst_amount),
    line_total: num(row.line_total),
  };
}

function normalizeRefund(row) {
  return {
    id: row.id,
    return_id: row.return_id,
    sale_id: row.sale_id,
    method: row.method,
    method_label: getPaymentMethodLabel(row.method),
    amount: num(row.amount),
    reference: row.reference ?? "",
    refunded_at: row.refunded_at,
    created_by: row.created_by,
    created_by_name: row.created_by_name ?? "",
  };
}

// Loads ONE return with its items, its refunds (oldest first), the bill it
// came from and the bill's adjusted balance. Cashiers can only open returns
// of their own bills.
//
// refund_remaining  what is left to refund on this return
// refundable_now    the most that can be refunded on this return right now
//                   (also limited by what the shop owes for the whole bill).
//                   Pass it to recordRefund() as refundableNow. It is only a
//                   guide for the screen: the database decides when saving.
export async function getReturn(returnId) {
  const id = text(returnId);
  if (!UUID_PATTERN.test(id)) invalid("Please choose a return.");

  const [returnResult, itemsResult, refundsResult] = await Promise.all([
    supabase
      .from("sale_returns")
      .select(RETURN_SELECT)
      .eq("id", id)
      .maybeSingle(),
    supabase
      .from("sale_return_items")
      .select(RETURN_ITEM_SELECT)
      .eq("return_id", id)
      .order("line_no", { ascending: true }),
    supabase
      .from("sale_refunds")
      .select(REFUND_SELECT)
      .eq("return_id", id)
      .order("refunded_at", { ascending: true })
      .order("id", { ascending: true }),
  ]);
  if (returnResult.error) fail(returnResult.error);
  if (itemsResult.error) fail(itemsResult.error);
  if (refundsResult.error) fail(refundsResult.error);
  if (!returnResult.data) {
    throw new Error(
      "This return could not be found, or you do not have access to it.",
    );
  }

  const row = returnResult.data;
  const [billResult, balance, exchangesByReturn, issuedByReturn] =
    await Promise.all([
      supabase
        .from("sales")
        .select(
          "id, invoice_number, invoice_date, customer_name, customer_phone, is_gst_bill",
        )
        .eq("id", row.sale_id)
        .maybeSingle(),
      getSaleBalance(row.sale_id),
      loadExchanges([row.id]),
      loadIssuedCredit([row.id]),
    ]);
  if (billResult.error) fail(billResult.error);
  const bill = billResult.data;

  const items = (itemsResult.data ?? []).map(normalizeReturnItem);
  const refunds = (refundsResult.data ?? []).map(normalizeRefund);

  const refundedCents = refunds.reduce(
    (sum, refund) => sum + toCents(refund.amount),
    0,
  );
  const exchanges = exchangesByReturn.get(row.id) ?? [];
  const creditCents = creditInCents(exchanges);
  const issuedCents = issuedByReturn.get(row.id) ?? 0;
  let exchange = exchanges[0] ?? null;
  if (exchange) {
    const { data, error } = await supabase
      .from("sales")
      .select("invoice_number")
      .eq("id", exchange.replacement_sale_id)
      .maybeSingle();
    if (error) fail(error);
    exchange = {
      ...exchange,
      replacement_invoice_number: data?.invoice_number ?? "",
    };
  }

  const returnTotal = num(row.total_amount);
  const refundRemaining = Math.max(
    0,
    roundMoney(returnTotal - (refundedCents + creditCents + issuedCents) / 100),
  );
  const refundableNow = Math.min(refundRemaining, balance.refund_due);

  const refundedByMethod = { cash: 0, upi: 0, card: 0 };
  refunds.forEach((refund) => {
    if (refund.method in refundedByMethod) {
      refundedByMethod[refund.method] = roundMoney(
        refundedByMethod[refund.method] + refund.amount,
      );
    }
  });

  return {
    id: row.id,
    return_number: row.return_number,
    return_date: row.return_date,
    sale_id: row.sale_id,
    invoice_number: bill?.invoice_number ?? balance.invoice_number,
    invoice_date: bill?.invoice_date ?? balance.invoice_date,
    customer_name: bill?.customer_name ?? "",
    customer_phone: bill?.customer_phone ?? "",
    is_gst_bill: bill?.is_gst_bill === true,
    reason: row.reason ?? "",
    taxable_amount: num(row.taxable_amount),
    cgst_amount: num(row.cgst_amount),
    sgst_amount: num(row.sgst_amount),
    igst_amount: num(row.igst_amount),
    tax_total: num(row.tax_total),
    total_amount: returnTotal,
    created_by: row.created_by,
    created_by_name: row.created_by_name ?? "",
    created_at: row.created_at,
    items,
    refunds,
    item_count: items.length,
    total_quantity: items.reduce((sum, item) => sum + item.quantity, 0),
    refunded_total: refundedCents / 100,
    refunded_by_method: refundedByMethod,
    exchange, // null when this return was not exchanged
    exchange_credit_used: creditCents / 100,
    store_credit_issued: issuedCents / 100,
    refund_remaining: refundRemaining,
    refundable_now: refundableNow,
    can_record_refund: refundableNow > 0,
    balance, // the bill's adjusted balance (see getSaleBalance)
  };
}

/* ---------------------------------------------------------------------
   Recording a refund (money given back to the customer)
   --------------------------------------------------------------------- */

const refundsInFlight = new Map(); // same refund typed twice at once -> one request

// Records one refund after the cashier has given the money back. Part
// refunds are allowed: call it again later for the rest. The database refuses
// a refund above what is left on this return, or above what the shop owes
// the customer for the bill.
//
//   returnId       the return's id
//   method         'cash' | 'upi' | 'card'
//   amount         the amount given back
//   reference      optional: UPI transaction id, card last 4 digits, etc.
//   refundableNow  optional: the amount shown on screen as refundable (from
//                  getReturn() or the last result). If given, a refund above
//                  it is stopped here with a clear message.
//
// Returns the same summary as createReturn() (with the new refund total).
// Call getReturn() afterwards to refresh the full return.
//
// There is no token for refunds, so after a network error do NOT press the
// button again straight away: open the return with getReturn() and check its
// refunds first.
export async function recordRefund({
  returnId,
  method,
  amount,
  reference = "",
  refundableNow = null,
} = {}) {
  const id = text(returnId);
  if (!UUID_PATTERN.test(id)) invalid("Please choose a return.");

  const refund = cleanRefund({ method, amount, reference }, "Refund");

  if (!isBlank(refundableNow) && Number.isFinite(Number(refundableNow))) {
    const limitCents = toCents(refundableNow);
    if (limitCents <= 0)
      invalid("There is nothing left to refund on this return.");
    if (toCents(refund.amount) > limitCents) {
      invalid(
        `This refund (${rupees(refund.amount)}) is more than the amount that can be refunded (${rupees(refundableNow)}).`,
      );
    }
  }

  const key = `${id}|${refund.method}|${toCents(refund.amount)}|${refund.reference}`;
  const running = refundsInFlight.get(key);
  if (running) return running;

  const request = (async () => {
    const { data, error } = await supabase.rpc("record_refund", {
      p_return_id: id,
      p_method: refund.method,
      p_amount: refund.amount,
      p_reference: refund.reference,
    });
    if (error) fail(error, "refund");
    return normalizeReturnResult(data);
  })().finally(() => {
    refundsInFlight.delete(key);
  });
  refundsInFlight.set(key, request);
  return request;
}

/* ---------------------------------------------------------------------
   Creating an exchange
   Uses its own tokens, so it never touches the pending return tokens.
   --------------------------------------------------------------------- */

const EXCHANGE_TOKEN_PREFIX = "clothify.pendingExchangeToken.";
const exchangeTokens = new Map(); // saleId -> token
const exchangesInFlight = new Map(); // token -> the request that is running

function getExchangeToken(saleId) {
  const key = saleId.toLowerCase();
  let token = exchangeTokens.get(key);
  if (!token) {
    try {
      token = globalThis.sessionStorage?.getItem(EXCHANGE_TOKEN_PREFIX + key);
    } catch {
      // storage can be blocked, the in-memory token still works
    }
    if (!token || !UUID_PATTERN.test(token)) token = makeUuid();
    exchangeTokens.set(key, token);
    try {
      globalThis.sessionStorage?.setItem(EXCHANGE_TOKEN_PREFIX + key, token);
    } catch {
      // ignore
    }
  }
  return token;
}

// Call when the cashier cancels an exchange on purpose.
export function resetExchangeToken(saleId) {
  const key = text(saleId).toLowerCase();
  exchangeTokens.delete(key);
  try {
    globalThis.sessionStorage?.removeItem(EXCHANGE_TOKEN_PREFIX + key);
  } catch {
    // ignore
  }
}

function cleanReplacementItems(items) {
  if (!Array.isArray(items) || items.length === 0)
    invalid("Choose at least one replacement item.");
  if (items.length > MAX_ITEMS) {
    invalid(`A bill can have at most ${MAX_ITEMS} different items.`);
  }
  const seen = new Set();
  return items.map((item, index) => {
    const label = `Replacement item ${index + 1}`;
    const variantId = text(item?.variantId);
    if (!UUID_PATTERN.test(variantId))
      invalid(`${label}: please choose the item again.`);
    const quantity = Number(item?.quantity);
    if (
      !Number.isInteger(quantity) ||
      quantity < 1 ||
      quantity > MAX_QUANTITY
    ) {
      invalid(`${label}: quantity must be a whole number from 1 to 100,000.`);
    }
    const discount = cleanAmount(item?.discountAmount, `${label}: discount`);
    const key = variantId.toLowerCase();
    if (seen.has(key)) {
      invalid("The same replacement item appears twice. Combine it.");
    }
    seen.add(key);
    return { variant_id: variantId, quantity, discount_amount: discount };
  });
}

// An amount of money, 0 or more. Blank counts as 0.
function cleanAmount(value, label) {
  if (isBlank(value)) return 0;
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0 || amount > MAX_MONEY) {
    invalid(`${label} must be 0 or more.`);
  }
  return roundMoney(amount);
}

// Creates an exchange with the database function create_exchange().
//
//   saleId               the original bill
//   returnItems          [{ saleItemId, quantity, restock? }]
//   reason               required, up to 200 characters
//   replacementItems     [{ variantId, quantity, discountAmount? }]
//   replacementPayments  [{ method, amount, reference? }]
//   exchangeCredit       amount of return value used on the new bill
//   remainderAction      'cash_refund' or 'store_credit'
//   remainderRefundMethod  'cash' | 'upi' | 'card', or blank
//
// Returns what create_exchange() sends back, unchanged.
export async function createExchange({
  saleId,
  returnItems,
  reason,
  replacementItems,
  replacementPayments = [],
  exchangeCredit,
  remainderAction,
  remainderRefundMethod = null,
  billDiscount = 0,
  customerName = "",
  customerPhone = "",
  customerGstin = "",
  customerStateCode = "",
  notes = "",
} = {}) {
  const id = text(saleId);
  if (!UUID_PATTERN.test(id)) invalid("Please choose a bill.");

  const cleanReason = text(reason);
  if (!cleanReason) invalid("Please give a reason for the exchange.");
  if (cleanReason.length > MAX_REASON_LENGTH) {
    invalid(
      `The reason is too long (maximum ${MAX_REASON_LENGTH} characters).`,
    );
  }

  if (!Array.isArray(replacementPayments)) invalid("Payments must be a list.");
  if (isBlank(exchangeCredit)) invalid("The exchange credit is missing.");
  const action = text(remainderAction);
  if (!REMAINDER_ACTIONS.includes(action)) {
    invalid("Choose cash refund or store credit for the remaining amount.");
  }

  const refundMethod = normalizePaymentMethod(remainderRefundMethod);
  if (refundMethod && !PAYMENT_METHODS.includes(refundMethod)) {
    invalid("Refund method: choose Cash, UPI or Card.");
  }

  const rpcParams = {
    p_sale_id: id,
    p_return_items: cleanItems(returnItems),
    p_reason: cleanReason,
    p_replacement_items: cleanReplacementItems(replacementItems),
    p_replacement_payments: replacementPayments.map((payment, index) =>
      cleanRefund(payment, `Payment ${index + 1}`),
    ),
    p_exchange_credit: cleanAmount(exchangeCredit, "Exchange credit"),
    p_remainder_action: action,
    p_bill_discount: cleanAmount(billDiscount, "The bill discount"),
    p_customer_name: text(customerName),
    p_customer_phone: text(customerPhone),
    p_customer_gstin: text(customerGstin).toUpperCase(),
    p_customer_state_code: text(customerStateCode),
    p_remainder_refund_method: refundMethod || "cash",
    p_notes: text(notes),
  };

  const token = getExchangeToken(id);
  // A second click while the first request is still running joins the same request.
  const running = exchangesInFlight.get(token);
  if (running) return running;

  const request = (async () => {
    const { data, error } = await supabase.rpc("create_exchange", {
      ...rpcParams,
      p_client_token: token,
    });
    if (error) {
      if (/token has already been used/i.test(error.message || "")) {
        resetExchangeToken(id);
      }
      fail(error, "exchange");
    }
    if (!data) {
      throw new Error(
        "The server did not send back the exchange. Please check the Returns list before trying again.",
      );
    }
    resetExchangeToken(id);
    return data;
  })().finally(() => {
    exchangesInFlight.delete(token);
  });
  exchangesInFlight.set(token, request);
  return request;
}

/* ---------------------------------------------------------------------
   Secure Exchange Details and History
   These RPCs allow the database to enforce cross-cashier access.
   --------------------------------------------------------------------- */

// Loads one exchange with its returned items and replacement bill.
export async function getExchangeDetails(returnId) {
  const id = text(returnId);

  if (!UUID_PATTERN.test(id)) {
    invalid("Please choose an exchange.");
  }

  const { data, error } = await supabase.rpc("get_exchange_details", {
    p_return_id: id,
  });

  if (error) fail(error, "exchange");

  if (!data || !data.exchange) {
    throw new Error("Exchange details could not be found.");
  }

  const refunded = num(data.refunded_total);
  const creditUsed = num(data.exchange.credit_used);
  const storeCredit = num(data.store_credit_issued);
  const total = num(data.total_amount);

  return {
    ...data,
    id: data.return_id,
    return_id: data.return_id,
    refunded_total: refunded,
    exchange_credit_used: creditUsed,
    store_credit_issued: storeCredit,
    refund_remaining: Math.max(
      0,
      roundMoney(total - refunded - creditUsed - storeCredit),
    ),
    replacement_sale: data.replacement_sale ?? null,
  };
}

// Loads exchanges the current user is allowed to see.
export async function listExchanges({
  page = 1,
  pageSize = DEFAULT_PAGE_SIZE,
} = {}) {
  const { safePage, safeSize } = pageNumbers(page, pageSize);

  const { data, error } = await supabase.rpc("list_exchanges_for_staff", {
    p_page: safePage,
    p_page_size: safeSize,
  });

  if (error) fail(error, "exchange");

  const exchanges = Array.isArray(data) ? data : [];

  return {
    returns: exchanges.map((row) => ({
      ...row,
      id: row.return_id,
      exchange: row.exchange ?? null,
      total_amount: num(row.total_amount),
    })),
    total: exchanges.length,
    page: safePage,
    pageSize: safeSize,
    totalPages: 1,
  };
}

// Securely finds one original bill for an exchange.
export async function findSaleForExchange(invoiceNumber) {
  const invoice = text(invoiceNumber);

  if (!invoice) {
    invalid("Enter the original invoice number.");
  }

  const { data, error } = await supabase.rpc("find_sale_for_exchange", {
    p_invoice_number: invoice,
  });

  if (error) fail(error, "exchange");

  if (!data || !data.sale) {
    throw new Error("No bill found with that invoice number.");
  }

  return {
    sale: data.sale,
    items: Array.isArray(data.items) ? data.items : [],
    balance: data.balance ?? {},
  };
}
