import { useEffect, useState } from "react";
import { supabase } from "../supabase";
import { useAuth } from "../context/AuthContext";
import { listSaleBalances } from "../services/returnService";

/* =====================================================================
   Reports page (owner only)
   Daily and monthly sales totals and best-selling products for a date
   range, by invoice date.
   Read-only: bills come from listSaleBalances() (the sale_balances view, so
   returns and refunds are already counted), sold items from sale_items.
   Returns are counted on the invoice date of the bill they came from.
   ===================================================================== */

const PAGE_SIZE = 200; // the most listSaleBalances() returns at once
const ITEM_PAGE_SIZE = 1000;
const TOP_PRODUCTS = 10;

const money = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
});
const show = (paise) => money.format(paise / 100);
const toPaise = (value) => Math.round(value * 100);

// Today in India as 'YYYY-MM-DD' (the database dates bills in India time).
function todayInIndia() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function presetRange(preset) {
  const today = todayInIndia();
  const [year, month] = today.split("-").map(Number);
  if (preset === "today") return { fromDate: today, toDate: today };
  if (preset === "year") {
    // Financial year: April to March
    const startYear = month >= 4 ? year : year - 1;
    return { fromDate: `${startYear}-04-01`, toDate: today };
  }
  return { fromDate: `${today.slice(0, 7)}-01`, toDate: today };
}

const PRESETS = [
  { value: "today", label: "Today" },
  { value: "month", label: "This month" },
  { value: "year", label: "Financial year" },
];

const showDay = (value) => value.split("-").reverse().join("-");

const showMonth = (value) =>
  new Date(`${value}-01T00:00:00Z`).toLocaleDateString("en-IN", {
    timeZone: "UTC",
    month: "long",
    year: "numeric",
  });

// Loads every bill in the range with its figures after returns and refunds,
// one page at a time.
async function loadAllSales(range) {
  const byId = new Map(); // a bill saved while loading can appear on two pages
  let page = 1;
  let totalPages = 1;
  do {
    const result = await listSaleBalances({
      ...range,
      page,
      pageSize: PAGE_SIZE,
    });
    result.balances.forEach((sale) => byId.set(sale.sale_id, sale));
    totalPages = result.totalPages;
    page += 1;
  } while (page <= totalPages);
  return [...byId.values()];
}

function emptyTotals() {
  return {
    bills: 0,
    sales: 0,
    returns: 0,
    net: 0,
    paid: 0,
    pending: 0,
    refundDue: 0,
  };
}

// sales = original bill totals, returns = value of goods returned,
// net = sales minus returns, paid = money received minus refunds given,
// pending = what customers still owe, refundDue = what the shop still owes customers.
function addSale(totals, sale) {
  totals.bills += 1;
  totals.sales += toPaise(sale.total_amount);
  totals.returns += toPaise(sale.returned_total);
  totals.net += toPaise(sale.net_total);
  totals.paid += toPaise(sale.net_paid);
  totals.pending += toPaise(sale.balance_due);
  totals.refundDue += toPaise(sale.refund_due);
}

// Totals per day or per month, newest first.
function groupSales(sales, view) {
  const groups = new Map();
  sales.forEach((sale) => {
    const key =
      view === "daily" ? sale.invoice_date : sale.invoice_date.slice(0, 7);
    if (!groups.has(key)) groups.set(key, { key, ...emptyTotals() });
    addSale(groups.get(key), sale);
  });
  return [...groups.values()].sort((a, b) => b.key.localeCompare(a.key));
}

// Loads every item sold in the range. Each request continues after the last
// id received, until nothing is left, so no row limit can cut the list short.
async function loadSoldItems({ fromDate, toDate }) {
  const items = [];
  let lastId = null;

  for (;;) {
    let query = supabase
      .from("sale_items")
      .select(
        "id, quantity, product_code, product_name, variant_id, product_variants(product_id), sales!inner(invoice_date, created_at), sale_return_items(quantity)",
      )
      .order("id", { ascending: true })
      .limit(ITEM_PAGE_SIZE);
    if (fromDate) query = query.gte("sales.invoice_date", fromDate);
    if (toDate) query = query.lte("sales.invoice_date", toDate);
    if (lastId) query = query.gt("id", lastId);

    const { data, error } = await query;
    if (error) {
      console.error("[Reports] sale_items", error);
      throw new Error(
        "Could not load the best-selling products. Please try again.",
      );
    }
    if (data.length === 0) return items;

    items.push(...data);
    lastId = data[data.length - 1].id;
  }
}

// Adds up quantities per product (all sizes and colours together), after
// taking off the quantities that were returned.
function findBestSellers(items) {
  const products = new Map();
  items.forEach((item) => {
    const key = item.product_variants?.product_id ?? item.product_name;
    const soldAt = item.sales.created_at;
    const product = products.get(key) ?? { key, quantity: 0, soldAt: "" };
    const returned = (item.sale_return_items ?? []).reduce(
      (sum, row) => sum + Number(row.quantity),
      0,
    );
    product.quantity += Number(item.quantity) - returned;
    // Show the name and product ID used on the most recent sale.
    if (soldAt > product.soldAt) {
      product.soldAt = soldAt;
      product.name = item.product_name;
      product.code = item.product_code;
    }
    products.set(key, product);
  });
  return [...products.values()]
    .filter((product) => product.quantity > 0)
    .sort((a, b) => b.quantity - a.quantity || a.name.localeCompare(b.name))
    .slice(0, TOP_PRODUCTS);
}

function OwnerReports() {
  const [range, setRange] = useState(() => presetRange("month"));
  const [view, setView] = useState("daily");
  const [reloadCount, setReloadCount] = useState(0);
  const [result, setResult] = useState({ key: "", sales: [], error: "" });

  const [sold, setSold] = useState({ key: "", products: [], error: "" });

  const requestKey = JSON.stringify([range, reloadCount]);
  const loading = result.key !== requestKey;
  const soldLoading = sold.key !== requestKey;

  useEffect(() => {
    let active = true; // ignores a slow answer for an older range
    loadAllSales(range)
      .then((sales) => {
        if (active) setResult({ key: requestKey, sales, error: "" });
      })
      .catch((err) => {
        if (active)
          setResult({ key: requestKey, sales: [], error: err.message });
      });
    return () => {
      active = false;
    };
  }, [range, requestKey]);

  // Loaded separately, so a failure here does not hide the sales totals.
  useEffect(() => {
    let active = true;
    loadSoldItems(range)
      .then((items) => {
        if (active)
          setSold({
            key: requestKey,
            products: findBestSellers(items),
            error: "",
          });
      })
      .catch((err) => {
        if (active)
          setSold({ key: requestKey, products: [], error: err.message });
      });
    return () => {
      active = false;
    };
  }, [range, requestKey]);

  const totals = emptyTotals();
  result.sales.forEach((sale) => addSale(totals, sale));
  const rows = groupSales(result.sales, view);

  const cards = [
    { label: "Total sales", value: show(totals.sales) },
    { label: "Returns", value: show(totals.returns) },
    { label: "Net sales (after returns)", value: show(totals.net) },
    { label: "Number of bills", value: totals.bills },
    { label: "Paid on these bills (after refunds)", value: show(totals.paid) },
    { label: "Pending balance", value: show(totals.pending) },
  ];

  return (
    <>
      <div className="page-header page-header-row">
        <div>
          <h1>Reports</h1>
          <p>Daily and monthly sales.</p>
        </div>
        <button
          type="button"
          className="btn btn-outline"
          disabled={loading}
          onClick={() => setReloadCount((count) => count + 1)}
        >
          Refresh
        </button>
      </div>

      <div className="toolbar">
        <div className="segmented" role="group" aria-label="Quick date ranges">
          {PRESETS.map((preset) => {
            const dates = presetRange(preset.value);
            const active =
              dates.fromDate === range.fromDate &&
              dates.toDate === range.toDate;
            return (
              <button
                key={preset.value}
                type="button"
                className={`segment ${active ? "segment-active" : ""}`}
                aria-pressed={active}
                onClick={() => setRange(dates)}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="quick-add" style={{ marginBottom: 16 }}>
        <div className="field" style={{ flex: "1 1 160px" }}>
          <label htmlFor="report-from">From date</label>
          <input
            id="report-from"
            type="date"
            value={range.fromDate}
            onChange={(e) =>
              setRange((current) => ({ ...current, fromDate: e.target.value }))
            }
          />
        </div>
        <div className="field" style={{ flex: "1 1 160px" }}>
          <label htmlFor="report-to">To date</label>
          <input
            id="report-to"
            type="date"
            value={range.toDate}
            onChange={(e) =>
              setRange((current) => ({ ...current, toDate: e.target.value }))
            }
          />
        </div>
      </div>

      {loading ? (
        <div className="state-card" role="status">
          <span className="spinner spinner-dark" />
          <p>Loading report...</p>
        </div>
      ) : result.error ? (
        <div className="state-card">
          <div className="alert alert-error" role="alert">
            {result.error}
          </div>
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => setReloadCount((count) => count + 1)}
          >
            Try again
          </button>
        </div>
      ) : result.sales.length === 0 ? (
        <div className="state-card">
          <h2>No sales found</h2>
          <p>There are no bills between these dates.</p>
        </div>
      ) : (
        <>
          <div className="quick-grid" style={{ marginBottom: 24 }}>
            {cards.map((card) => (
              <div className="form-card" key={card.label}>
                <p className="section-note">{card.label}</p>
                <h2>{card.value}</h2>
              </div>
            ))}
          </div>

          {totals.refundDue > 0 && (
            <p className="section-note" style={{ marginBottom: 16 }}>
              The shop still owes customers {show(totals.refundDue)} in refunds
              on these bills.
            </p>
          )}

          <div className="toolbar">
            <div className="segmented" role="group" aria-label="Report type">
              {["daily", "monthly"].map((value) => (
                <button
                  key={value}
                  type="button"
                  className={`segment ${view === value ? "segment-active" : ""}`}
                  aria-pressed={view === value}
                  onClick={() => setView(value)}
                >
                  {value === "daily" ? "Daily" : "Monthly"}
                </button>
              ))}
            </div>
          </div>

          <div className="table-card">
            <div className="table-scroll">
              <table className="data-table products-table">
                <thead>
                  <tr>
                    <th>{view === "daily" ? "Date" : "Month"}</th>
                    <th className="num">Bills</th>
                    <th className="num">Sales</th>
                    <th className="num">Returns</th>
                    <th className="num">Net sales</th>
                    <th className="num">Paid</th>
                    <th className="num">Pending</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.key}>
                      <td data-label={view === "daily" ? "Date" : "Month"}>
                        {view === "daily"
                          ? showDay(row.key)
                          : showMonth(row.key)}
                      </td>
                      <td data-label="Bills" className="num">
                        {row.bills}
                      </td>
                      <td data-label="Sales" className="num">
                        {show(row.sales)}
                      </td>
                      <td data-label="Returns" className="num">
                        {show(row.returns)}
                      </td>
                      <td data-label="Net sales" className="num">
                        {show(row.net)}
                      </td>
                      <td data-label="Paid" className="num">
                        {show(row.paid)}
                      </td>
                      <td data-label="Pending" className="num">
                        {show(row.pending)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <h3 style={{ margin: "28px 0 12px" }}>Best-selling products</h3>
          {soldLoading ? (
            <div className="state-card" role="status">
              <span className="spinner spinner-dark" />
              <p>Loading best sellers...</p>
            </div>
          ) : sold.error ? (
            <div className="state-card">
              <div className="alert alert-error" role="alert">
                {sold.error}
              </div>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => setReloadCount((count) => count + 1)}
              >
                Try again
              </button>
            </div>
          ) : sold.products.length === 0 ? (
            <div className="state-card">
              <p>No items were sold between these dates, after returns.</p>
            </div>
          ) : (
            <div className="table-card">
              <div className="table-scroll">
                <table className="data-table products-table">
                  <thead>
                    <tr>
                      <th>Rank</th>
                      <th>Product</th>
                      <th>Product ID</th>
                      <th className="num">Sold (after returns)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sold.products.map((product, index) => (
                      <tr key={product.key}>
                        <td data-label="Rank">{index + 1}</td>
                        <td data-label="Product">
                          <div className="cell-title">{product.name}</div>
                        </td>
                        <td data-label="Product ID">
                          <span className="mono">{product.code || "-"}</span>
                        </td>
                        <td data-label="Sold" className="num">
                          {product.quantity}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}
    </>
  );
}

export default function Reports() {
  const { isOwner } = useAuth();

  if (!isOwner) {
    return (
      <div className="state-card">
        <h2>Owner only</h2>
        <p>Reports are available to the shop owner.</p>
      </div>
    );
  }

  return <OwnerReports />;
}
