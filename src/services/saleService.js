import { supabase } from "../supabase";

/* =====================================================================
   Clothify - Sale service
   All Supabase calls for bills (sales), bill items and payments.
   Functions that talk to the database THROW an Error with a friendly,
   ready-to-show message. In a page, use:
     try { ... } catch (error) { setMessage(error.message) }

   Bills are created ONLY by the database function create_sale(), and
   later payments are added ONLY by record_payment(). Nobody (not even
   the owner) can edit or delete a bill, a bill item or a payment.
   Prices, GST, discount limits, invoice numbers and stock are all
   decided inside the database, never in React.

   No payment gateway is used. A payment is recorded by hand after the
   cashier has confirmed that the money was received.
   ===================================================================== */

const MAX_ITEMS = 100; // same limit as create_sale()
const MAX_PAYMENTS = 10; // same limit as create_sale()
const MAX_QUANTITY = 100000; // same limit as create_sale()
const MAX_MONEY = 10000000; // same app rule as productService
const MAX_CUSTOMER_NAME = 100; // the database cuts longer text, so we warn instead
const MAX_CUSTOMER_PHONE = 20;
const MAX_NOTES = 500;
const MAX_REFERENCE_LENGTH = 100;
const MAX_PAGE_SIZE = 200;
const DEFAULT_PAGE_SIZE = 25;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GSTIN_PATTERN = /^[0-9]{2}[A-Z0-9]{13}$/;
const STATE_CODE_PATTERN = /^[0-9]{2}$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/* ---------------------------------------------------------------------
   Labels (for the screens)
   --------------------------------------------------------------------- */

// The three payment methods the database accepts.
export const PAYMENT_METHODS = ["cash", "upi", "card"];

export const PAYMENT_METHOD_LABELS = {
  cash: "Cash",
  upi: "UPI / GPay",
  card: "Card",
};

// The three payment statuses the database stores.
export const PAYMENT_STATUS_LABELS = {
  paid: "Paid",
  unpaid: "Unpaid",
  partially_paid: "Partially paid",
};

export function getPaymentStatusLabel(status) {
  return PAYMENT_STATUS_LABELS[status] ?? String(status ?? "");
}

export function getPaymentMethodLabel(method) {
  return PAYMENT_METHOD_LABELS[method] ?? String(method ?? "");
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
   context: 'create' (new bill), 'payment' (later payment) or '' (reading)
   --------------------------------------------------------------------- */

function friendlySaleError(error, context = "") {
  const message = error?.message || "";
  const lower = message.toLowerCase();
  const code = error?.code || "";

  if (lower.includes("failed to fetch") || lower.includes("network")) {
    if (context === "create") {
      return "Cannot reach the server. The bill may or may not have been saved. Press Save again: the same bill will not be created twice.";
    }
    if (context === "payment") {
      return "Cannot reach the server. The payment may or may not have been saved. Please open the bill and check its payments before trying again.";
    }
    return "Cannot reach the server. Please check your internet connection.";
  }
  if (code === "PGRST301" || lower.includes("jwt expired")) {
    return "Your session has expired. Please sign in again.";
  }
  // The database functions are missing: the migration has not been run.
  if (code === "PGRST202") {
    return "The billing functions are missing in the database. Please run supabase/04_sales_upgrade.sql first.";
  }
  if (code === "PGRST205" || code === "42P01") {
    return "A billing table is missing in the database. Please run supabase/04_sales_upgrade.sql first.";
  }
  if (code === "PGRST103") return "That page of results does not exist.";
  if (code === "23505") {
    if (message.includes("client_token"))
      return "This bill has already been saved.";
    if (message.includes("invoice_number")) {
      return "That invoice number is already used. Please try saving the bill again.";
    }
    return "This record already exists.";
  }
  if (code === "23514") {
    if (message.includes("sales_paid_check")) {
      return "The payments do not match the bill total. Please check the payment amounts.";
    }
    if (message.includes("discount"))
      return "The discount is more than the price. Please check the discounts.";
    if (message.includes("quantity")) return "Quantity must be at least 1.";
    if (message.includes("payments_amount"))
      return "Every payment must be more than 0.";
    if (message.includes("payments_method"))
      return "The payment method must be cash, UPI or card.";
    return "One of the values is not allowed. Please check the bill.";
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
  // for example "Not enough stock for Shirt (P-0001-M-BLU): 3 available, 5 requested".
  if (code === "P0001") {
    if (message === "Bill not found") {
      return "This bill could not be found, or you do not have access to it.";
    }
    return message;
  }
  return "Something went wrong. Please try again.";
}

function fail(error, context = "") {
  console.error("[saleService]", error);
  const friendly = new Error(friendlySaleError(error, context));
  friendly.original = error;
  throw friendly;
}

function invalid(message) {
  const error = new Error(message);
  error.validationErrors = [message];
  throw error;
}

/* ---------------------------------------------------------------------
   Client token (stops double bills)
   One random token is made for each bill. If the same token reaches the
   database twice (double-click, slow network, retry, page refresh), the
   database returns the bill it already saved instead of making a second.

   createSale() handles this for you:
     - it makes a token the first time it is called for a bill,
     - it KEEPS the token if saving fails, so pressing Save again is safe,
     - it throws the token away once a bill is saved.
   Call resetBillToken() when the cashier clears the cart or starts a new
   bill on purpose. The token is also kept in sessionStorage, so a page
   refresh during a bad network does not lose it.
   --------------------------------------------------------------------- */

const TOKEN_STORAGE_KEY = "clothify.pendingBillToken";
let currentToken = null;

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

function readStoredToken() {
  try {
    return globalThis.sessionStorage?.getItem(TOKEN_STORAGE_KEY) ?? null;
  } catch {
    return null; // storage can be blocked, the in-memory token still works
  }
}

function writeStoredToken(token) {
  try {
    if (token) globalThis.sessionStorage?.setItem(TOKEN_STORAGE_KEY, token);
    else globalThis.sessionStorage?.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // ignore: the in-memory token still works
  }
}

// Returns the token for the bill being made (creates it the first time).
export function getBillToken() {
  if (!currentToken) {
    const stored = readStoredToken();
    currentToken = stored && UUID_PATTERN.test(stored) ? stored : makeUuid();
    writeStoredToken(currentToken);
  }
  return currentToken;
}

// Forgets the token. The next bill will get a new one.
export function resetBillToken() {
  currentToken = null;
  writeStoredToken(null);
}

/* ---------------------------------------------------------------------
   Checking what the person typed (same rules as the database, so the
   cashier gets a clear message before anything is sent)
   --------------------------------------------------------------------- */

// Reads an amount of money. Blank counts as 0.
function readAmount(value, label) {
  if (isBlank(value)) return 0;
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0 || number > MAX_MONEY) {
    invalid(`${label} must be 0 or more.`);
  }
  return roundMoney(number);
}

function normalizePaymentMethod(value) {
  const method = text(value).toLowerCase();
  return method === "gpay" ? "upi" : method;
}

function cleanPayment(payment, label) {
  const method = normalizePaymentMethod(payment?.method);
  if (!PAYMENT_METHODS.includes(method)) {
    invalid(`${label}: choose Cash, UPI or Card.`);
  }
  const amount = Number(payment?.amount);
  if (
    isBlank(payment?.amount) ||
    !Number.isFinite(amount) ||
    amount <= 0 ||
    amount > MAX_MONEY
  ) {
    invalid(`${label}: enter an amount more than 0.`);
  }
  const reference = text(payment?.reference);
  if (reference.length > MAX_REFERENCE_LENGTH) {
    invalid(
      `${label}: the reference is too long (maximum ${MAX_REFERENCE_LENGTH} characters).`,
    );
  }
  const rounded = roundMoney(amount);
  if (rounded <= 0) invalid(`${label}: enter an amount more than 0.`);
  return { method, amount: rounded, reference };
}

function cleanPayments(payments) {
  const list = payments ?? [];
  if (!Array.isArray(list)) invalid("Payments must be a list.");
  if (list.length > MAX_PAYMENTS) {
    invalid(`A bill can have at most ${MAX_PAYMENTS} payments.`);
  }
  return list.map((payment, index) =>
    cleanPayment(payment, `Payment ${index + 1}`),
  );
}

function cleanItems(items) {
  if (!Array.isArray(items) || items.length === 0)
    invalid("Add at least one item to the bill.");
  if (items.length > MAX_ITEMS) {
    invalid(`A bill can have at most ${MAX_ITEMS} different items.`);
  }
  const seen = new Set();
  return items.map((item, index) => {
    const label = `Item ${index + 1}`;
    const variantId = text(item?.variantId);
    if (!UUID_PATTERN.test(variantId))
      invalid(`${label}: please choose the item again.`);
    const quantity = Number(item?.quantity);
    if (
      isBlank(item?.quantity) ||
      !Number.isInteger(quantity) ||
      quantity < 1 ||
      quantity > MAX_QUANTITY
    ) {
      invalid(`${label}: quantity must be a whole number from 1 to 100,000.`);
    }
    const discount = readAmount(item?.discountAmount, `${label}: the discount`);
    const key = variantId.toLowerCase();
    if (seen.has(key)) {
      invalid(
        "The same item appears twice on the bill. Combine it into one line.",
      );
    }
    seen.add(key);
    return { variant_id: variantId, quantity, discount_amount: discount };
  });
}

function cleanCustomer({
  customerName,
  customerPhone,
  customerGstin,
  customerStateCode,
  notes,
}) {
  const name = text(customerName);
  if (name.length > MAX_CUSTOMER_NAME) {
    invalid(
      `The customer name is too long (maximum ${MAX_CUSTOMER_NAME} characters).`,
    );
  }
  const phone = text(customerPhone);
  if (phone.length > MAX_CUSTOMER_PHONE) {
    invalid(
      `The customer phone is too long (maximum ${MAX_CUSTOMER_PHONE} characters).`,
    );
  }
  const gstin = text(customerGstin).toUpperCase();
  if (gstin && !GSTIN_PATTERN.test(gstin)) {
    invalid("The customer GSTIN is not valid (it must have 15 characters).");
  }
  const stateCode = text(customerStateCode);
  if (stateCode && !STATE_CODE_PATTERN.test(stateCode)) {
    invalid("The customer state code must be 2 digits.");
  }
  const cleanNotes = text(notes);
  if (cleanNotes.length > MAX_NOTES) {
    invalid(`The notes are too long (maximum ${MAX_NOTES} characters).`);
  }
  return {
    p_customer_name: name,
    p_customer_phone: phone,
    p_customer_gstin: gstin,
    p_customer_state_code: stateCode,
    p_notes: cleanNotes,
  };
}

/* ---------------------------------------------------------------------
   Result shapes
   --------------------------------------------------------------------- */

// create_sale() and record_payment() both return a short summary of the bill.
function normalizeSaleResult(data) {
  if (!data || !data.sale_id) {
    throw new Error(
      "The server did not send back the bill. Please check Sales History before trying again.",
    );
  }
  return {
    sale_id: data.sale_id,
    invoice_number: data.invoice_number,
    invoice_date: data.invoice_date,
    is_gst_bill: data.is_gst_bill === true,
    subtotal: num(data.subtotal),
    discount_total: num(data.discount_total),
    taxable_amount: num(data.taxable_amount),
    cgst_amount: num(data.cgst_amount),
    sgst_amount: num(data.sgst_amount),
    igst_amount: num(data.igst_amount),
    tax_total: num(data.tax_total),
    total_amount: num(data.total_amount),
    amount_paid: num(data.amount_paid),
    balance_due: num(data.balance_due),
    payment_status: data.payment_status,
    payment_status_label: getPaymentStatusLabel(data.payment_status),
    // true when the same client token was sent before and the EXISTING bill came back
    duplicate: data.duplicate === true,
  };
}

/* ---------------------------------------------------------------------
   Creating a bill
   --------------------------------------------------------------------- */

const salesInFlight = new Map(); // token -> the request that is running

async function submitSale(rpcParams, token, managed) {
  const { data, error } = await supabase.rpc("create_sale", {
    ...rpcParams,
    p_client_token: token,
  });
  if (error) {
    // Very rare: this token belongs to another cashier's bill. Use a fresh one next time.
    if (managed && /token has already been used/i.test(error.message || "")) {
      if (currentToken === token) resetBillToken();
    }
    fail(error, "create");
  }
  const sale = normalizeSaleResult(data);
  // The bill is saved (or was already saved), so the next bill needs a new token.
  if (managed && currentToken === token) resetBillToken();
  return sale;
}

// Creates a bill in ONE database transaction: bill, items, stock deduction,
// stock history and payments are all saved, or nothing is.
//
//   items          [{ variantId, quantity, discountAmount? }]
//                  discountAmount = total discount for that item line.
//                  Prices are NOT sent: the database uses its own prices.
//   payments       [{ method: 'cash' | 'upi' | 'card', amount, reference? }]
//                  Only the amount applied to this bill (not change given back).
//                  Leave empty for an unpaid bill.
//   billDiscount   extra discount on the whole bill
//   customerName, customerPhone, customerGstin, customerStateCode, notes
//   clientToken    optional. Normally leave it out: the service makes one,
//                  keeps it while saving fails, and renews it after success.
//
// Returns { sale_id, invoice_number, invoice_date, is_gst_bill, subtotal,
//   discount_total, taxable_amount, cgst_amount, sgst_amount, igst_amount,
//   tax_total, total_amount, amount_paid, balance_due, payment_status,
//   payment_status_label, duplicate }
//
// duplicate: true means this bill was ALREADY saved earlier (double-click or
// retry) and no new bill was made. Show that bill instead of an error.
export async function createSale({
  items,
  payments = [],
  billDiscount = 0,
  customerName = "",
  customerPhone = "",
  customerGstin = "",
  customerStateCode = "",
  notes = "",
  clientToken = null,
} = {}) {
  const rpcParams = {
    p_items: cleanItems(items),
    p_payments: cleanPayments(payments),
    p_bill_discount: readAmount(billDiscount, "The bill discount"),
    ...cleanCustomer({
      customerName,
      customerPhone,
      customerGstin,
      customerStateCode,
      notes,
    }),
  };

  const managed = isBlank(clientToken);
  if (!managed && !UUID_PATTERN.test(text(clientToken))) {
    invalid("The bill token is not valid.");
  }
  const token = managed ? getBillToken() : text(clientToken);

  // A second click while the first request is still running joins the same request.
  const running = salesInFlight.get(token);
  if (running) return running;

  const request = submitSale(rpcParams, token, managed).finally(() => {
    salesInFlight.delete(token);
  });
  salesInFlight.set(token, request);
  return request;
}

/* ---------------------------------------------------------------------
   Sales history (cashiers see only their own bills, the owner sees all:
   this is enforced by the database)
   --------------------------------------------------------------------- */

const SALE_LIST_SELECT = `
  id, invoice_number, invoice_date, customer_name, customer_phone,
  is_gst_bill, subtotal, discount_total, total_amount, amount_paid,
  balance_due, payment_status, created_by, created_by_name, created_at
`;

function normalizeSaleListRow(row) {
  const balanceDue = num(row.balance_due);
  return {
    id: row.id,
    invoice_number: row.invoice_number,
    invoice_date: row.invoice_date,
    customer_name: row.customer_name ?? "",
    customer_phone: row.customer_phone ?? "",
    is_gst_bill: row.is_gst_bill === true,
    subtotal: num(row.subtotal),
    discount_total: num(row.discount_total),
    total_amount: num(row.total_amount),
    amount_paid: num(row.amount_paid),
    balance_due: balanceDue,
    payment_status: row.payment_status,
    payment_status_label: getPaymentStatusLabel(row.payment_status),
    has_balance: balanceDue > 0,
    created_by: row.created_by,
    created_by_name: row.created_by_name ?? "",
    created_at: row.created_at,
  };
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

// Loads one page of bills, newest first.
//   search     part of the invoice number, customer name or customer phone
//   status     'all' | 'paid' | 'unpaid' | 'partially_paid' | 'due'
//              ('due' = unpaid + partially paid, i.e. money still to collect)
//   method     'all' | 'cash' | 'upi' | 'card' (bills that have a payment by this method)
//   gstType    'all' | 'gst' | 'non_gst'
//   fromDate, toDate   'YYYY-MM-DD' strings from a date input (invoice date)
//   page, pageSize     pageSize is 1 to 200 (default 25)
// Returns { sales, total, page, pageSize, totalPages }
export async function listSales({
  search = "",
  status = "all",
  method = "all",
  gstType = "all",
  fromDate = "",
  toDate = "",
  page = 1,
  pageSize = DEFAULT_PAGE_SIZE,
} = {}) {
  const from = checkDate(fromDate, 'The "from" date');
  const to = checkDate(toDate, 'The "to" date');
  if (from && to && from > to)
    invalid('The "from" date is after the "to" date.');

  const paymentMethod = normalizePaymentMethod(method);
  const filterByMethod = PAYMENT_METHODS.includes(paymentMethod);

  // payments!inner keeps only the bills that have a payment by this method.
  const select = filterByMethod
    ? `${SALE_LIST_SELECT}, payments!inner(method)`
    : SALE_LIST_SELECT;
  let query = supabase.from("sales").select(select, { count: "exact" });

  if (filterByMethod) query = query.eq("payments.method", paymentMethod);

  if (status === "due") {
    query = query.in("payment_status", ["unpaid", "partially_paid"]);
  } else if (PAYMENT_STATUS_LABELS[status]) {
    query = query.eq("payment_status", status);
  }

  if (gstType === "gst") query = query.eq("is_gst_bill", true);
  if (gstType === "non_gst") query = query.eq("is_gst_bill", false);

  if (from) query = query.gte("invoice_date", from);
  if (to) query = query.lte("invoice_date", to);

  const term = cleanSearch(search);
  if (term) {
    query = query.or(
      `invoice_number.ilike.*${term}*,customer_name.ilike.*${term}*,customer_phone.ilike.*${term}*`,
    );
  }

  const safePage = Math.max(1, Math.floor(Number(page)) || 1);
  const safeSize = Math.min(
    MAX_PAGE_SIZE,
    Math.max(1, Math.floor(Number(pageSize)) || DEFAULT_PAGE_SIZE),
  );
  const start = (safePage - 1) * safeSize;

  const { data, error, count } = await query
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(start, start + safeSize - 1);
  if (error) fail(error);

  const total = count ?? 0;
  return {
    sales: (data ?? []).map(normalizeSaleListRow),
    total,
    page: safePage,
    pageSize: safeSize,
    totalPages: Math.max(1, Math.ceil(total / safeSize)),
  };
}

/* ---------------------------------------------------------------------
   One bill in full (bill details, items and payments)
   --------------------------------------------------------------------- */

const SALE_SELECT = `
  id, invoice_number, invoice_date,
  customer_name, customer_phone, customer_gstin, customer_state_code,
  is_gst_bill, prices_include_gst, is_interstate,
  shop_name, shop_address, shop_phone, shop_gstin, shop_state_code,
  subtotal, discount_total, bill_discount,
  taxable_amount, cgst_amount, sgst_amount, igst_amount, tax_total,
  total_amount, amount_paid, balance_due, payment_status,
  notes, created_by, created_by_name, created_at
`;

const SALE_ITEM_SELECT = `
  id, line_no, variant_id, product_code, product_name, sku, size, colour,
  hsn_code, quantity, unit_price, gross_amount, discount_amount,
  bill_discount_share, taxable_amount, gst_rate,
  cgst_amount, sgst_amount, igst_amount, line_total
`;

const PAYMENT_SELECT = `
  id, method, amount, reference, received_at, created_by, created_by_name
`;

function normalizeSaleItem(row) {
  const discount = num(row.discount_amount);
  const billShare = num(row.bill_discount_share);
  return {
    id: row.id,
    line_no: Number(row.line_no),
    variant_id: row.variant_id,
    product_code: row.product_code ?? "",
    product_name: row.product_name,
    sku: row.sku,
    size: row.size ?? "",
    colour: row.colour ?? "",
    hsn_code: row.hsn_code ?? "",
    quantity: Number(row.quantity),
    unit_price: num(row.unit_price),
    gross_amount: num(row.gross_amount),
    discount_amount: discount,
    bill_discount_share: billShare,
    total_discount: roundMoney(discount + billShare), // item discount + share of bill discount
    taxable_amount: num(row.taxable_amount),
    gst_rate: num(row.gst_rate),
    cgst_amount: num(row.cgst_amount),
    sgst_amount: num(row.sgst_amount),
    igst_amount: num(row.igst_amount),
    line_total: num(row.line_total),
  };
}

function normalizePayment(row) {
  return {
    id: row.id,
    method: row.method,
    method_label: getPaymentMethodLabel(row.method),
    amount: num(row.amount),
    reference: row.reference ?? "",
    received_at: row.received_at,
    created_by: row.created_by,
    created_by_name: row.created_by_name ?? "",
  };
}

// Loads ONE bill with its items and payments (items in bill order, payments
// oldest first). Cashiers can only open their own bills.
export async function getSale(saleId) {
  const id = text(saleId);
  if (!UUID_PATTERN.test(id)) invalid("Please choose a bill.");

  const [saleResult, itemsResult, paymentsResult] = await Promise.all([
    supabase.from("sales").select(SALE_SELECT).eq("id", id).maybeSingle(),
    supabase
      .from("sale_items")
      .select(SALE_ITEM_SELECT)
      .eq("sale_id", id)
      .order("line_no", { ascending: true }),
    supabase
      .from("payments")
      .select(PAYMENT_SELECT)
      .eq("sale_id", id)
      .order("received_at", { ascending: true })
      .order("id", { ascending: true }),
  ]);
  if (saleResult.error) fail(saleResult.error);
  if (itemsResult.error) fail(itemsResult.error);
  if (paymentsResult.error) fail(paymentsResult.error);
  if (!saleResult.data) {
    throw new Error(
      "This bill could not be found, or you do not have access to it.",
    );
  }

  const row = saleResult.data;
  const items = (itemsResult.data ?? []).map(normalizeSaleItem);
  const payments = (paymentsResult.data ?? []).map(normalizePayment);

  const paidByMethod = { cash: 0, upi: 0, card: 0 };
  payments.forEach((payment) => {
    if (payment.method in paidByMethod) {
      paidByMethod[payment.method] = roundMoney(
        paidByMethod[payment.method] + payment.amount,
      );
    }
  });

  const balanceDue = num(row.balance_due);
  return {
    id: row.id,
    invoice_number: row.invoice_number,
    invoice_date: row.invoice_date,
    customer_name: row.customer_name ?? "",
    customer_phone: row.customer_phone ?? "",
    customer_gstin: row.customer_gstin ?? "",
    customer_state_code: row.customer_state_code ?? "",
    is_gst_bill: row.is_gst_bill === true,
    prices_include_gst: row.prices_include_gst === true,
    is_interstate: row.is_interstate === true,
    // Shop details as they were on the day of the sale (reprints stay correct)
    shop_name: row.shop_name ?? "",
    shop_address: row.shop_address ?? "",
    shop_phone: row.shop_phone ?? "",
    shop_gstin: row.shop_gstin ?? "",
    shop_state_code: row.shop_state_code ?? "",
    subtotal: num(row.subtotal),
    discount_total: num(row.discount_total),
    bill_discount: num(row.bill_discount),
    taxable_amount: num(row.taxable_amount),
    cgst_amount: num(row.cgst_amount),
    sgst_amount: num(row.sgst_amount),
    igst_amount: num(row.igst_amount),
    tax_total: num(row.tax_total),
    total_amount: num(row.total_amount),
    amount_paid: num(row.amount_paid),
    balance_due: balanceDue,
    payment_status: row.payment_status,
    payment_status_label: getPaymentStatusLabel(row.payment_status),
    is_paid: row.payment_status === "paid",
    is_unpaid: row.payment_status === "unpaid",
    is_partially_paid: row.payment_status === "partially_paid",
    can_record_payment: balanceDue > 0, // false once the bill is fully paid
    notes: row.notes ?? "",
    created_by: row.created_by,
    created_by_name: row.created_by_name ?? "",
    created_at: row.created_at,
    items,
    payments,
    item_count: items.length,
    total_quantity: items.reduce((sum, item) => sum + item.quantity, 0),
    paid_by_method: paidByMethod,
  };
}

/* ---------------------------------------------------------------------
   Recording a later payment on an unpaid or partly paid bill
   --------------------------------------------------------------------- */

const paymentsInFlight = new Map(); // same payment typed twice at once -> one request

// Records one payment received later (after the cashier has confirmed the
// money was received). The database updates the bill's paid amount and its
// status (partially paid, then paid) and refuses a payment above the balance.
//
//   saleId      the bill's id
//   method      'cash' | 'upi' | 'card'
//   amount      the amount received
//   reference   optional: UPI transaction id, card last 4 digits, etc.
//   balanceDue  optional: the balance shown on screen. If given, a payment
//               above it is stopped here with a clear message.
//
// Returns the same summary as createSale() (with the new paid amount, balance
// and status). Call getSale() afterwards to refresh the full bill.
//
// There is no token for payments, so after a network error do NOT press the
// button again straight away: open the bill with getSale() and check its
// payments first.
export async function recordPayment({
  saleId,
  method,
  amount,
  reference = "",
  balanceDue = null,
} = {}) {
  const id = text(saleId);
  if (!UUID_PATTERN.test(id)) invalid("Please choose a bill.");

  const payment = cleanPayment({ method, amount, reference }, "Payment");

  if (!isBlank(balanceDue) && Number.isFinite(Number(balanceDue))) {
    const balanceCents = toCents(balanceDue);
    if (balanceCents <= 0) invalid("This bill is already fully paid.");
    if (toCents(payment.amount) > balanceCents) {
      invalid(
        `This payment (${rupees(payment.amount)}) is more than the balance due (${rupees(balanceDue)}).`,
      );
    }
  }

  const key = `${id}|${payment.method}|${toCents(payment.amount)}|${payment.reference}`;
  const running = paymentsInFlight.get(key);
  if (running) return running;

  const request = (async () => {
    const { data, error } = await supabase.rpc("record_payment", {
      p_sale_id: id,
      p_method: payment.method,
      p_amount: payment.amount,
      p_reference: payment.reference,
    });
    if (error) fail(error, "payment");
    return normalizeSaleResult(data);
  })().finally(() => {
    paymentsInFlight.delete(key);
  });
  paymentsInFlight.set(key, request);
  return request;
}
