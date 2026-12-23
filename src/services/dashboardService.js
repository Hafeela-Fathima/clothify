import { supabase } from "../supabase";
import { getLowStockSummary } from "./stockService";

/* =====================================================================
   Clothify - Dashboard service (read-only)

   loadDashboardSummary() gathers the numbers for the Dashboard cards.
   Each card loads on its own, so if one fails the others still show.

   - Sales and returns come from the sale_balances view. That view only
     shows the bills the logged-in person is allowed to see, so a cashier
     automatically gets only their own bills.
   - Returns are never added to sales. They are shown separately.
   - Low stock comes from the owner-only low_stock_variants view.
   ===================================================================== */

const PAGE_SIZE = 1000;
const LOW_STOCK_PREVIEW = 5;

// Money is added up in paise (whole numbers) so there are no rounding errors.
const toPaise = (value) => Math.round(Number(value || 0) * 100);

// Today's date in India as YYYY-MM-DD (bills are dated in India time).
export function getTodayInIndia() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

/* ---------------------------------------------------------------------
   Friendly error messages
   --------------------------------------------------------------------- */

function friendlyDashboardError(error) {
  const message = (error?.message || "").toLowerCase();
  const code = error?.code || "";

  if (message.includes("failed to fetch") || message.includes("network")) {
    return "Cannot reach the server. Please check your internet connection.";
  }
  if (code === "PGRST205" || code === "42P01") {
    return "A database table or view is missing. Please check that all migrations, up to 05_returns_upgrade.sql, have been run.";
  }
  if (code === "42501")
    return "You do not have permission to see this information.";

  return "Something went wrong while loading this card. Please try again.";
}

function fail(error) {
  console.error("[dashboardService]", error);
  const friendly = new Error(friendlyDashboardError(error));
  friendly.original = error;
  throw friendly;
}

/* ---------------------------------------------------------------------
   Sales and returns
   --------------------------------------------------------------------- */

// Reads every bill (only 4 small fields each), 1,000 at a time, and adds up:
//   today      bills dated today
//   total      all bills
//   returns    value of goods returned, and how many bills had returns
//   netSales   total sales minus returns
async function loadSalesSummary() {
  const today = getTodayInIndia();

  let todayPaise = 0;
  let todayBills = 0;
  let totalPaise = 0;
  let totalBills = 0;
  let returnedPaise = 0;
  let billsWithReturns = 0;

  // Each request continues after the last id received, until nothing is left,
  // so no row limit can cut the list short.
  let lastId = null;
  for (;;) {
    let query = supabase
      .from("sale_balances")
      .select("sale_id, invoice_date, total_amount, returned_total")
      .order("sale_id")
      .limit(PAGE_SIZE);

    if (lastId) query = query.gt("sale_id", lastId);

    const { data, error } = await query;
    if (error) fail(error);
    if (!data || data.length === 0) break;

    for (const row of data) {
      const total = toPaise(row.total_amount);
      const returned = toPaise(row.returned_total);

      totalPaise += total;
      totalBills += 1;
      returnedPaise += returned;
      if (returned > 0) billsWithReturns += 1;

      if (row.invoice_date === today) {
        todayPaise += total;
        todayBills += 1;
      }
    }

    lastId = data[data.length - 1].sale_id;
  }

  return {
    today: { amount: todayPaise / 100, bills: todayBills },
    total: { amount: totalPaise / 100, bills: totalBills },
    returns: { amount: returnedPaise / 100, bills: billsWithReturns },
    netSales: (totalPaise - returnedPaise) / 100,
  };
}

/* ---------------------------------------------------------------------
   Products
   --------------------------------------------------------------------- */

async function countProducts(onlyActive) {
  let query = supabase
    .from("products")
    .select("id", { count: "exact", head: true });
  if (onlyActive) query = query.eq("is_active", true);

  const { count, error } = await query;
  if (error) fail(error);
  return count ?? 0;
}

async function loadProductCounts() {
  const [active, all] = await Promise.all([
    countProducts(true),
    countProducts(false),
  ]);
  return { active, inactive: all - active, total: all };
}

/* ---------------------------------------------------------------------
   Low stock (owner only)
   --------------------------------------------------------------------- */

async function loadLowStock() {
  const [summary, preview] = await Promise.all([
    getLowStockSummary(), // { total, outOfStock, low }
    supabase
      .from("low_stock_variants")
      .select(
        "variant_id, product_name, sku, size, colour, stock_qty, low_stock_level, stock_status",
      )
      .order("stock_qty", { ascending: true })
      .order("product_name")
      .limit(LOW_STOCK_PREVIEW),
  ]);

  if (preview.error) fail(preview.error);

  return {
    total: summary.total,
    outOfStock: summary.outOfStock,
    low: summary.low,
    items: (preview.data ?? []).map((item) => ({
      ...item,
      stock_qty: Number(item.stock_qty),
      low_stock_level: Number(item.low_stock_level),
    })),
  };
}

/* ---------------------------------------------------------------------
   Everything for the Dashboard

   includeLowStock: true for the owner. Cashiers do not get low-stock alerts
   (the database keeps that list owner-only).

   Returns { today, sales, products, lowStock }. Each of the three parts is
   { data, error }: if "error" has text, that card failed and "data" is null.
   lowStock is null when includeLowStock is false.
   --------------------------------------------------------------------- */

function settle(result) {
  if (result.status === "fulfilled") return { data: result.value, error: "" };
  return {
    data: null,
    error: result.reason?.message || "Something went wrong. Please try again.",
  };
}

export async function loadDashboardSummary({ includeLowStock = false } = {}) {
  const [sales, products, lowStock] = await Promise.allSettled([
    loadSalesSummary(),
    loadProductCounts(),
    includeLowStock ? loadLowStock() : Promise.resolve(null),
  ]);

  return {
    today: getTodayInIndia(),
    sales: settle(sales),
    products: settle(products),
    lowStock: includeLowStock ? settle(lowStock) : null,
  };
}
