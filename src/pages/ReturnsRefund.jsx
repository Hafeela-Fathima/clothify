import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "../context/AuthContext";
import ExchangeDetails from "../components/ExchangeDetails";
import {
  PAYMENT_METHODS,
  PAYMENT_METHOD_LABELS,
  getSale,
  listSales,
} from "../services/saleService";
import {
  createReturn,
  getReturn,
  getReturnableItems,
  getSaleBalance,
  listReturns,
  recordRefund,
} from "../services/returnService";

/* =====================================================================
   Clothify - Returns page

   Tabs:   Overview | New return | History
   - Overview:   totals, and the most recent returns.
   - New return: find the original bill by invoice number, choose the items
                 and quantities, say whether each item goes back in stock,
                 give a reason, and save.
   - History:    search, filter by date, open any return.
   Opening a return shows its items, amounts, refund history and the refund
   form (Cash / UPI / Card, full or part refunds).

   Rules this page follows
   - The original bill and invoice are never changed (the page only reads them).
   - A return is saved ONLY with createReturn(), a later refund ONLY with
     recordRefund() (both from returnService.js). There are no direct
     database writes in this file.
   - Every amount that is saved, and every limit, is decided by the database.
     The value shown BEFORE saving is an estimate worked out from the bill's
     saved line totals. After saving, the exact amounts come from the database.
   - Cashiers only ever see the bills (and returns) they created, and the
     owner sees all: this is enforced by the database, not by this page.
   - No payment gateway. A refund is recorded by hand after the cashier has
     given the money back.

   Refunds are recorded on the return AFTER it is saved (the page opens the
   saved return straight away), so the maximum refundable amount shown is
   always the exact figure from the database.
   ===================================================================== */

const RECENT_COUNT = 5; // recent returns on the overview
const HISTORY_PAGE_SIZE = 20;
const TOTALS_PAGE_SIZE = 50; // small pages keep each database request short
const TOTALS_MAX_PAGES = 10; // totals look at the latest 500 returns at most
const MAX_REASON_LENGTH = 200; // same limit as the database
const SEARCH_DELAY_MS = 400;

const QUICK_REASONS = [
  "Wrong size",
  "Defective item",
  "Customer changed mind",
  "Wrong item given",
];

const PERIODS = [
  { value: "today", label: "Today" },
  { value: "30", label: "Last 30 days" },
  { value: "all", label: "All time" },
];

/* ---------------------------------------------------------------------
   Small helpers
   --------------------------------------------------------------------- */

// ==== PURE-START
function text(value) {
  return String(value ?? "").trim();
}

function roundMoney(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

function pad2(number) {
  return String(number).padStart(2, "0");
}

// 'YYYY-MM-DD' in the cashier's own time zone (for the date filters)
function dateString(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function todayString() {
  return dateString(new Date());
}

function daysAgoString(days) {
  const date = new Date();
  date.setDate(date.getDate() - days);
  return dateString(date);
}

// True when we do not know whether the refund was saved. A real answer from the
// database always has an error code. When the connection fails, the browser
// gives a message such as "Failed to fetch" (Chrome), "Load failed" (Safari) or
// "NetworkError..." (Firefox), and there is no code. Checking for the missing
// code covers all of them. Errors this page raised itself (validationErrors) are
// never uncertain: nothing was sent.
function isUncertainError(error) {
  if (error?.validationErrors) return false;
  return !error?.original?.code;
}

// What one bill line is worth when `quantity` of it come back, worked out from
// the bill's saved line total (GST included) and GST rate. This is only an
// estimate for the screen: the database works out the exact amounts.
function estimateLine(item, quantity, isGstBill) {
  if (!(quantity > 0) || !(item.sold_quantity > 0)) return { value: 0, tax: 0 };
  const value = roundMoney((item.line_total * quantity) / item.sold_quantity);
  const tax = isGstBill
    ? roundMoney((value * item.gst_rate) / (100 + item.gst_rate))
    : 0;
  return { value, tax };
}

// Adds up the returns of a period. There is no totals function in
// returnService, so this reads the list page by page (newest first).
async function loadTotals(period, fetchPage) {
  const range =
    period === "today"
      ? { fromDate: todayString() }
      : period === "30"
        ? { fromDate: daysAgoString(29) }
        : {};
  let valueCents = 0;
  let refundedCents = 0;
  let seen = 0;
  let total = 0;
  for (let page = 1; page <= TOTALS_MAX_PAGES; page += 1) {
    const data = await fetchPage({
      ...range,
      page,
      pageSize: TOTALS_PAGE_SIZE,
    });
    total = data.total;
    data.returns.forEach((row) => {
      valueCents += Math.round(row.total_amount * 100);
      refundedCents += Math.round(row.refunded_total * 100);
      seen += 1;
    });
    if (page >= data.totalPages) break;
  }
  return {
    count: total,
    value: valueCents / 100,
    refunded: refundedCents / 100,
    capped: total > seen,
  };
}
// ==== PURE-END

function formatMoney(value) {
  return `₹${Number(value || 0).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

// 'YYYY-MM-DD' -> 'DD/MM/YYYY'
function formatDate(isoDate) {
  const [year, month, day] = String(isoDate ?? "").split("-");
  return year && month && day
    ? `${day}/${month}/${year}`
    : String(isoDate ?? "");
}

function formatDateTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

/* ---------------------------------------------------------------------
   Styles used only by this page
   --------------------------------------------------------------------- */

const RETURNS_CSS = `
.ret-stats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; margin-bottom: 20px; }
.ret-stat { display: grid; gap: 4px; padding: 18px; background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); }
.ret-stat > span { color: var(--muted); font-size: 13.5px; }
.ret-stat > strong { font-size: 26px; color: var(--ink); }
.ret-panel { display: grid; gap: 14px; min-width: 0; padding: 18px; background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); }
.ret-panel h2 { font-size: 17px; color: var(--ink); }
.ret-panel-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.ret-stack { display: grid; gap: 20px; min-width: 0; }
.ret-grid { display: grid; grid-template-columns: minmax(0, 1.6fr) minmax(300px, 1fr); gap: 20px; align-items: start; }
.ret-facts { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 14px; }
.ret-fact > span { display: block; color: var(--muted); font-size: 12.5px; }
.ret-fact > strong { display: block; color: var(--ink); font-size: 15px; word-break: break-word; }
.ret-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 4px 0; font-size: 14px; }
.ret-row > span:first-child { color: var(--muted); }
.ret-row-total { margin-top: 6px; padding-top: 10px; border-top: 1px solid var(--border); font-size: 18px; font-weight: 700; color: var(--ink); }
.ret-row-total > span:first-child { color: var(--ink); }
.ret-note { margin: 0; color: var(--muted); font-size: 13px; line-height: 1.45; }
.ret-warn { margin-top: 4px; color: #8a5a00; font-size: 12.5px; }
.ret-chips { display: flex; flex-wrap: wrap; gap: 8px; }
.ret-check { display: inline-flex; align-items: center; gap: 8px; font-size: 13.5px; cursor: pointer; }
.ret-check input { width: 18px; height: 18px; }
.ret-qty { display: flex; align-items: center; gap: 8px; }
.ret-qty .cell-input { width: 70px; min-width: 0; text-align: center; }
.ret-reason { max-width: 240px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ret-filters { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 12px; margin-bottom: 16px; }
.ret-filters .field { min-width: 150px; margin: 0; }
.ret-pager { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 12px; margin-top: 16px; }
.ret-methods { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
.ret-save { height: 52px; font-size: 16px; }
.ret-search { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
.ret-search .search-box { max-width: 520px; }
@media (max-width: 1000px) {
  .ret-grid { grid-template-columns: minmax(0, 1fr); }
}
@media (max-width: 760px) {
  .ret-stats { grid-template-columns: minmax(0, 1fr); }
  .ret-panel { padding: 14px; }
  .ret-reason { max-width: none; white-space: normal; }
  .ret-search .btn { flex: 1; }
}
`;

/* ---------------------------------------------------------------------
   Small shared pieces
   --------------------------------------------------------------------- */

function RefundBadge({ row }) {
  if (row.refund_remaining <= 0)
    return <span className="badge badge-ok">Fully refunded</span>;
  if (row.refunded_total > 0)
    return <span className="badge badge-warn">Part refunded</span>;
  return <span className="badge badge-muted">No refund yet</span>;
}

function LoadingCard({ children = "Loading..." }) {
  return (
    <div className="state-card" role="status">
      <span className="spinner spinner-dark" />
      <p>{children}</p>
    </div>
  );
}

function ReturnsTable({ rows, onOpen }) {
  return (
    <div className="table-card">
      <div className="table-scroll">
        <table className="data-table products-table">
          <thead>
            <tr>
              <th>Return</th>
              <th>Date</th>
              <th>Bill</th>
              <th className="num">Value</th>
              <th>Refund</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td data-label="Return">
                  <div className="cell-title mono">{row.return_number}</div>
                  <div className="cell-sub ret-reason" title={row.reason}>
                    {row.reason}
                  </div>
                </td>
                <td data-label="Date">{formatDate(row.return_date)}</td>
                <td data-label="Bill">
                  <div className="cell-title mono">{row.invoice_number}</div>
                  {row.customer_name && (
                    <div className="cell-sub">{row.customer_name}</div>
                  )}
                </td>
                <td data-label="Value" className="num">
                  {formatMoney(row.total_amount)}
                </td>
                <td data-label="Refund">
                  <div>{formatMoney(row.refunded_total)}</div>
                  <RefundBadge row={row} />
                </td>
                <td className="row-actions">
                  <button
                    type="button"
                    className="btn btn-outline btn-small"
                    onClick={() => onOpen(row.id)}
                  >
                    View
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------------
   Overview tab: totals and recent returns
   --------------------------------------------------------------------- */

function Overview({ refreshKey, onOpen, onNewReturn }) {
  const { isOwner } = useAuth();
  const [period, setPeriod] = useState("30");
  const [state, setState] = useState({
    loading: true,
    error: "",
    totals: null,
    recent: [],
  });
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setState((previous) => ({ ...previous, loading: true, error: "" }));
    Promise.all([
      loadTotals(period, listReturns),
      listReturns({ page: 1, pageSize: RECENT_COUNT }),
    ])
      .then(([totals, recent]) => {
        if (!cancelled)
          setState({
            loading: false,
            error: "",
            totals,
            recent: recent.returns,
          });
      })
      .catch((error) => {
        if (!cancelled)
          setState({
            loading: false,
            error: error.message,
            totals: null,
            recent: [],
          });
      });
    return () => {
      cancelled = true;
    };
  }, [period, refreshKey, retry]);

  const { loading, error, totals, recent } = state;

  return (
    <div className="ret-stack">
      <div className="toolbar" style={{ marginBottom: 0 }}>
        <span className="ret-note">
          {isOwner
            ? "All returns in the shop"
            : "Returns on the bills you created"}
        </span>
        <div className="segmented" role="group" aria-label="Choose a period">
          {PERIODS.map((entry) => (
            <button
              key={entry.value}
              type="button"
              className={
                period === entry.value ? "segment segment-active" : "segment"
              }
              onClick={() => setPeriod(entry.value)}
              aria-pressed={period === entry.value}
            >
              {entry.label}
            </button>
          ))}
        </div>
      </div>

      {error ? (
        <div className="state-card">
          <div className="alert alert-error" role="alert">
            {error}
          </div>
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => setRetry((n) => n + 1)}
          >
            Try again
          </button>
        </div>
      ) : (
        <>
          <div className="ret-stats">
            <div className="ret-stat">
              <span>Returns</span>
              <strong>{loading || !totals ? "…" : totals.count}</strong>
            </div>
            <div className="ret-stat">
              <span>Returned value (GST included)</span>
              <strong>
                {loading || !totals ? "…" : formatMoney(totals.value)}
              </strong>
            </div>
            <div className="ret-stat">
              <span>Refunds given</span>
              <strong>
                {loading || !totals ? "…" : formatMoney(totals.refunded)}
              </strong>
            </div>
          </div>
          {totals?.capped && (
            <p className="ret-note">
              There are more than {TOTALS_PAGE_SIZE * TOTALS_MAX_PAGES} returns
              in this period. The value and refund totals count the latest{" "}
              {TOTALS_PAGE_SIZE * TOTALS_MAX_PAGES}. Choose a shorter period for
              exact totals.
            </p>
          )}

          <section className="ret-panel" aria-label="Recent returns">
            <div className="ret-panel-head">
              <h2>Recent returns</h2>
              <button
                type="button"
                className="btn btn-primary btn-small"
                onClick={onNewReturn}
              >
                New return
              </button>
            </div>
            {loading ? (
              <LoadingCard>Loading returns...</LoadingCard>
            ) : recent.length === 0 ? (
              <p className="ret-note">
                No returns yet. When a customer brings something back, tap New
                return.
              </p>
            ) : (
              <ReturnsTable rows={recent} onOpen={onOpen} />
            )}
          </section>
        </>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------------
   History tab: search, date filter, pages
   --------------------------------------------------------------------- */

function History({ refreshKey, onOpen }) {
  const [search, setSearch] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [page, setPage] = useState(1);
  const [state, setState] = useState({ loading: true, error: "", data: null });
  const [retry, setRetry] = useState(0);

  // Wait a moment after typing before searching
  useEffect(() => {
    const timer = setTimeout(() => {
      setAppliedSearch(search.trim());
      setPage(1);
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    let cancelled = false;
    setState((previous) => ({ ...previous, loading: true, error: "" }));
    listReturns({
      search: appliedSearch,
      fromDate,
      toDate,
      page,
      pageSize: HISTORY_PAGE_SIZE,
    })
      .then((data) => {
        if (!cancelled) setState({ loading: false, error: "", data });
      })
      .catch((error) => {
        if (!cancelled)
          setState({ loading: false, error: error.message, data: null });
      });
    return () => {
      cancelled = true;
    };
  }, [appliedSearch, fromDate, toDate, page, refreshKey, retry]);

  const { loading, error, data } = state;
  const hasFilters = Boolean(search || fromDate || toDate);

  function clearFilters() {
    setSearch("");
    setAppliedSearch("");
    setFromDate("");
    setToDate("");
    setPage(1);
  }

  return (
    <div>
      <div className="ret-filters">
        <div className="search-box" style={{ flex: "1 1 260px" }}>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search return number, reason or invoice number"
            aria-label="Search returns"
            autoComplete="off"
          />
          {search && (
            <button
              type="button"
              className="link-button"
              onClick={() => setSearch("")}
            >
              Clear
            </button>
          )}
        </div>
        <div className="field">
          <label htmlFor="ret-from">From</label>
          <input
            id="ret-from"
            type="date"
            value={fromDate}
            onChange={(e) => {
              setFromDate(e.target.value);
              setPage(1);
            }}
          />
        </div>
        <div className="field">
          <label htmlFor="ret-to">To</label>
          <input
            id="ret-to"
            type="date"
            value={toDate}
            onChange={(e) => {
              setToDate(e.target.value);
              setPage(1);
            }}
          />
        </div>
        {hasFilters && (
          <button
            type="button"
            className="btn btn-outline btn-small"
            onClick={clearFilters}
          >
            Clear filters
          </button>
        )}
      </div>

      {error ? (
        <div className="state-card">
          <div className="alert alert-error" role="alert">
            {error}
          </div>
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => setRetry((n) => n + 1)}
          >
            Try again
          </button>
        </div>
      ) : loading && !data ? (
        <LoadingCard>Loading returns...</LoadingCard>
      ) : data && data.returns.length === 0 ? (
        <div className="state-card">
          <h2>{hasFilters ? "No returns match" : "No returns yet"}</h2>
          <p>
            {hasFilters
              ? "Try a different search or dates."
              : "Returns you save will be listed here."}
          </p>
          {hasFilters && (
            <button
              type="button"
              className="btn btn-outline"
              onClick={clearFilters}
            >
              Clear filters
            </button>
          )}
        </div>
      ) : (
        data && (
          <>
            <p className="result-count">
              {data.total} {data.total === 1 ? "return" : "returns"}
              {loading ? " · updating…" : ""}
            </p>
            <ReturnsTable rows={data.returns} onOpen={onOpen} />
            {data.totalPages > 1 && (
              <div className="ret-pager">
                <button
                  type="button"
                  className="btn btn-outline btn-small"
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={data.page <= 1 || loading}
                >
                  Previous
                </button>
                <span className="ret-note">
                  Page {data.page} of {data.totalPages}
                </span>
                <button
                  type="button"
                  className="btn btn-outline btn-small"
                  onClick={() =>
                    setPage((p) => Math.min(data.totalPages, p + 1))
                  }
                  disabled={data.page >= data.totalPages || loading}
                >
                  Next
                </button>
              </div>
            )}
          </>
        )
      )}
    </div>
  );
}

/* ---------------------------------------------------------------------
   One return: items, amounts, refunds, and the refund form
   --------------------------------------------------------------------- */

function ReturnDetail({ returnId, flash, onBack, onChanged }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [message, setMessage] = useState(flash);

  const [method, setMethod] = useState(PAYMENT_METHODS[0]);
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");
  const [saving, setSaving] = useState(false);
  const [refundError, setRefundError] = useState("");
  const [mustCheck, setMustCheck] = useState(false);
  const savingRef = useRef(false); // stops a second click in the same moment

  // Loads (or reloads) the return. Returns true when it worked.
  const load = useCallback(async () => {
    try {
      setData(await getReturn(returnId));
      setLoadError("");
      return true;
    } catch (error) {
      setLoadError(error.message);
      return false;
    } finally {
      setLoading(false);
    }
  }, [returnId]);

  useEffect(() => {
    load();
  }, [load]);

  // Exchange only: load the saved replacement bill and its items
  const [replacement, setReplacement] = useState(null);
  const [replacementLoading, setReplacementLoading] = useState(false);
  const [replacementError, setReplacementError] = useState("");
  const replacementSaleId = data?.exchange?.replacement_sale_id ?? null;

  async function handleRefund() {
    if (savingRef.current || !data) return;

    // Ask before recording, like a payment. (An amount that is not a valid
    // number skips the question, so recordRefund() can explain what is wrong.)
    const value = Number(amount);
    if (Number.isFinite(value) && value > 0) {
      const question = `Record a refund of ${formatMoney(value)} by ${PAYMENT_METHOD_LABELS[method] ?? method} for return ${data.return_number}? A refund cannot be edited or deleted.`;
      if (!window.confirm(question)) return;
    }

    savingRef.current = true;
    setSaving(true);
    setRefundError("");
    setMessage(null);
    try {
      const result = await recordRefund({
        returnId: data.id,
        method,
        amount,
        reference,
        refundableNow: data.refundable_now, // stops a too-large refund early
      });
      const given = Number(amount);
      setAmount("");
      setReference("");
      const refreshed = await load(); // refresh the return after the refund
      onChanged();
      setMessage({
        kind: "success",
        text: refreshed
          ? `Refund of ${formatMoney(given)} recorded.${
              result.refundable_now === null
                ? ""
                : result.refundable_now > 0
                  ? ` Up to ${formatMoney(result.refundable_now)} can still be refunded.`
                  : " Nothing more can be refunded on this return."
            }`
          : `Refund of ${formatMoney(given)} recorded, but the screen could not refresh. Please press Reload.`,
      });
    } catch (error) {
      if (isUncertainError(error)) {
        // We do not know if the refund was saved. Clear what was typed, so it has
        // to be entered again on purpose, and make the cashier look first.
        setRefundError(
          "We did not get a clear answer from the server, so the refund may or may not have been saved. Press “Check refunds” and look at the refund history before recording it again.",
        );
        setAmount("");
        setReference("");
        setMustCheck(true);
      } else {
        setRefundError(error.message);
        if (!error.validationErrors) {
          await load(); // the database refused: show the latest figures
        }
      }
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  async function handleCheck() {
    const ok = await load();
    if (ok) {
      setMustCheck(false);
      setRefundError("");
      setMessage({
        kind: "success",
        text: "The refunds below are up to date. Record the refund again only if it is not listed.",
      });
    }
  }

  if (loading) return <LoadingCard>Loading return...</LoadingCard>;

  if (!data) {
    return (
      <div className="state-card">
        <div className="alert alert-error" role="alert">
          {loadError || "This return could not be loaded."}
        </div>
        <div
          style={{
            display: "flex",
            gap: 10,
            flexWrap: "wrap",
            justifyContent: "center",
          }}
        >
          <button type="button" className="btn btn-outline" onClick={onBack}>
            Back to returns
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setLoading(true);
              load();
            }}
          >
            Try again
          </button>
        </div>
      </div>
    );
  }

  const gst = data.is_gst_bill;
  const balance = data.balance;
  const inter = data.igst_amount > 0;

  return (
    <div className="ret-stack">
      <div className="page-header page-header-row" style={{ marginBottom: 0 }}>
        <div>
          <h1>Return {data.return_number}</h1>
          <p>
            {formatDate(data.return_date)} · Bill {data.invoice_number}
            {data.customer_name ? ` · ${data.customer_name}` : ""}
          </p>
        </div>
        <button type="button" className="btn btn-outline" onClick={onBack}>
          Back to returns
        </button>
      </div>

      {message && (
        <div
          className={
            message.kind === "success"
              ? "alert alert-success"
              : "alert alert-error"
          }
          role={message.kind === "success" ? "status" : "alert"}
        >
          {message.text}
        </div>
      )}
      {loadError && (
        <div className="alert alert-error" role="alert">
          {loadError} The figures below may be out of date.{" "}
          <button type="button" className="link-button" onClick={load}>
            Reload
          </button>
        </div>
      )}

      <div className="ret-grid">
        <div className="ret-stack">
          <section className="ret-panel" aria-label="Return details">
            <h2>Details</h2>
            <div className="ret-facts">
              <div className="ret-fact">
                <span>Bill</span>
                <strong className="mono">{data.invoice_number}</strong>
              </div>
              <div className="ret-fact">
                <span>Bill date</span>
                <strong>{formatDate(data.invoice_date)}</strong>
              </div>
              <div className="ret-fact">
                <span>Customer</span>
                <strong>{data.customer_name || "-"}</strong>
              </div>
              <div className="ret-fact">
                <span>Phone</span>
                <strong>{data.customer_phone || "-"}</strong>
              </div>
              <div className="ret-fact">
                <span>Reason</span>
                <strong>{data.reason}</strong>
              </div>
              <div className="ret-fact">
                <span>Saved by</span>
                <strong>
                  {data.created_by_name || "-"}
                  {data.created_at
                    ? ` · ${formatDateTime(data.created_at)}`
                    : ""}
                </strong>
              </div>
            </div>
          </section>

          <section className="ret-panel" aria-label="Returned items">
            <h2>Returned items ({data.total_quantity})</h2>
            <div className="table-card">
              <div className="table-scroll">
                <table className="data-table products-table">
                  <thead>
                    <tr>
                      <th>Item</th>
                      <th className="num">Qty</th>
                      <th>Stock</th>
                      {gst && <th className="num">Taxable</th>}
                      {gst && <th className="num">GST</th>}
                      <th className="num">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.items.map((item) => (
                      <tr key={item.id}>
                        <td data-label="Item">
                          <div className="cell-title">{item.product_name}</div>
                          <div className="cell-sub">
                            <span className="mono">{item.sku}</span>
                            {item.size || item.colour
                              ? ` · ${[item.size, item.colour].filter(Boolean).join(" / ")}`
                              : ""}
                          </div>
                        </td>
                        <td data-label="Qty" className="num">
                          {item.quantity}
                        </td>
                        <td data-label="Stock">
                          {item.restock ? (
                            <span className="badge badge-ok">
                              Put back in stock
                            </span>
                          ) : (
                            <span className="badge badge-muted">
                              Not restocked
                            </span>
                          )}
                        </td>
                        {gst && (
                          <td data-label="Taxable" className="num">
                            {formatMoney(item.taxable_amount)}
                          </td>
                        )}
                        {gst && (
                          <td data-label="GST" className="num">
                            {formatMoney(
                              item.cgst_amount +
                                item.sgst_amount +
                                item.igst_amount,
                            )}
                            <div className="cell-sub">{item.gst_rate}%</div>
                          </td>
                        )}
                        <td data-label="Amount" className="num">
                          {formatMoney(item.line_total)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <div>
              {gst && (
                <>
                  <div className="ret-row">
                    <span>Taxable amount</span>
                    <span>{formatMoney(data.taxable_amount)}</span>
                  </div>
                  {inter ? (
                    <div className="ret-row">
                      <span>IGST</span>
                      <span>{formatMoney(data.igst_amount)}</span>
                    </div>
                  ) : (
                    <>
                      <div className="ret-row">
                        <span>CGST</span>
                        <span>{formatMoney(data.cgst_amount)}</span>
                      </div>
                      <div className="ret-row">
                        <span>SGST</span>
                        <span>{formatMoney(data.sgst_amount)}</span>
                      </div>
                    </>
                  )}
                </>
              )}
              <div className="ret-row ret-row-total">
                <span>Return value{gst ? " (GST included)" : ""}</span>
                <span>{formatMoney(data.total_amount)}</span>
              </div>
            </div>
          </section>

          <ExchangeDetails returnData={data} />

          <section className="ret-panel" aria-label="Refund history">
            <h2>Refund history</h2>
            {data.refunds.length === 0 ? (
              <p className="ret-note">
                No refund has been recorded for this return yet.
              </p>
            ) : (
              <div className="table-card">
                <div className="table-scroll">
                  <table className="data-table products-table">
                    <thead>
                      <tr>
                        <th>When</th>
                        <th>Method</th>
                        <th>Reference</th>
                        <th>By</th>
                        <th className="num">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.refunds.map((refund) => (
                        <tr key={refund.id}>
                          <td data-label="When">
                            {formatDateTime(refund.refunded_at)}
                          </td>
                          <td data-label="Method">{refund.method_label}</td>
                          <td data-label="Reference">
                            {refund.reference || "-"}
                          </td>
                          <td data-label="By">
                            {refund.created_by_name || "-"}
                          </td>
                          <td data-label="Amount" className="num">
                            {formatMoney(refund.amount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </section>
        </div>

        <div className="ret-stack">
          <section className="ret-panel" aria-label="Refund">
            <h2>Refund the customer</h2>
            <div>
              <div className="ret-row">
                <span>Return value</span>
                <span>{formatMoney(data.total_amount)}</span>
              </div>
              <div className="ret-row">
                <span>Already refunded</span>
                <span>{formatMoney(data.refunded_total)}</span>
              </div>
              <div className="ret-row">
                <span>Left on this return</span>
                <span>{formatMoney(data.refund_remaining)}</span>
              </div>
              <div className="ret-row ret-row-total">
                <span>Can be refunded now (maximum)</span>
                <span>{formatMoney(data.refundable_now)}</span>
              </div>
            </div>

            {mustCheck && (
              <div className="alert alert-error" role="alert">
                {refundError}
                <div style={{ marginTop: 8 }}>
                  <button
                    type="button"
                    className="btn btn-outline btn-small"
                    onClick={handleCheck}
                  >
                    Check refunds
                  </button>
                </div>
              </div>
            )}

            {!mustCheck && refundError && (
              <div className="alert alert-error" role="alert">
                {refundError}
              </div>
            )}

            {data.refund_remaining <= 0 ? (
              <p className="ret-note">This return is fully refunded.</p>
            ) : data.refundable_now <= 0 ? (
              <p className="ret-note">
                No money is owed back to the customer on this bill right now.
                See the bill balance below.
              </p>
            ) : (
              <>
                <p className="ret-note">
                  Give the money back first, then record it here. You can refund
                  the full amount or part of it and record the rest later.
                </p>
                <div
                  className="ret-methods"
                  role="group"
                  aria-label="Refund method"
                >
                  <div className="segmented">
                    {PAYMENT_METHODS.map((entry) => (
                      <button
                        key={entry}
                        type="button"
                        className={
                          method === entry
                            ? "segment segment-active"
                            : "segment"
                        }
                        onClick={() => setMethod(entry)}
                        aria-pressed={method === entry}
                        disabled={saving}
                      >
                        {PAYMENT_METHOD_LABELS[entry]}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="field">
                  <label htmlFor="ret-refund-amount">Amount (₹)</label>
                  <input
                    id="ret-refund-amount"
                    inputMode="decimal"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder={`Up to ${data.refundable_now.toFixed(2)}`}
                    disabled={saving}
                    autoComplete="off"
                  />
                  <span className="hint">
                    <button
                      type="button"
                      className="link-button"
                      onClick={() => setAmount(data.refundable_now.toFixed(2))}
                      disabled={saving}
                    >
                      Use the full {formatMoney(data.refundable_now)}
                    </button>
                  </span>
                </div>
                <div className="field">
                  <label htmlFor="ret-refund-ref">
                    {method === "upi"
                      ? "UPI transaction ID (optional)"
                      : method === "card"
                        ? "Card last 4 digits (optional)"
                        : "Note (optional)"}
                  </label>
                  <input
                    id="ret-refund-ref"
                    value={reference}
                    onChange={(e) => setReference(e.target.value)}
                    maxLength={100}
                    disabled={saving}
                    autoComplete="off"
                  />
                </div>
                <button
                  type="button"
                  className="btn btn-primary btn-block"
                  onClick={handleRefund}
                  disabled={saving || mustCheck || !text(amount)}
                >
                  {saving ? (
                    <>
                      <span className="spinner" /> Recording refund...
                    </>
                  ) : (
                    "Record refund"
                  )}
                </button>
                {mustCheck && (
                  <p className="ret-warn">
                    Press “Check refunds” first. Recording stays off until you
                    have checked that the earlier refund was not saved.
                  </p>
                )}
              </>
            )}
          </section>

          <section className="ret-panel" aria-label="Bill balance">
            <h2>Bill {balance.invoice_number}</h2>
            <div>
              <div className="ret-row">
                <span>Original bill total</span>
                <span>{formatMoney(balance.total_amount)}</span>
              </div>
              <div className="ret-row">
                <span>Paid by the customer</span>
                <span>{formatMoney(balance.amount_paid)}</span>
              </div>
              <div className="ret-row">
                <span>All returns on this bill</span>
                <span>- {formatMoney(balance.returned_total)}</span>
              </div>
              <div className="ret-row">
                <span>Refunds given</span>
                <span>{formatMoney(balance.refunded_total)}</span>
              </div>
              <div className="ret-row">
                <span>Bill total after returns</span>
                <span>{formatMoney(balance.net_total)}</span>
              </div>
              <div className="ret-row">
                <span>Customer still owes</span>
                <span>{formatMoney(balance.balance_due)}</span>
              </div>
              <div className="ret-row">
                <span>Owed back to customer</span>
                <span>{formatMoney(balance.refund_due)}</span>
              </div>
              <div className="ret-row ret-row-total">
                <span>Status</span>
                <span>{balance.adjusted_status_label}</span>
              </div>
            </div>
            <p className="ret-note">
              The original bill and invoice are never changed by a return.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------------
   New return tab: find the bill, choose items, give a reason, save
   --------------------------------------------------------------------- */

function NewReturn({ onSaved }) {
  const [term, setTerm] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [matches, setMatches] = useState(null); // null = nothing searched yet
  const [loadingBill, setLoadingBill] = useState(false);
  const [billError, setBillError] = useState("");
  const [bill, setBill] = useState(null); // { sale, items, balance }

  const [qty, setQty] = useState({}); // sale item id -> quantity text
  const [restock, setRestock] = useState({}); // sale item id -> false when NOT restocked
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [notice, setNotice] = useState("");
  const savingRef = useRef(false); // stops a second click in the same moment

  function resetForm() {
    setBill(null);
    setMatches(null);
    setTerm("");
    setQty({});
    setRestock({});
    setReason("");
    setSaveError("");
    setNotice("");
    setBillError("");
    setSearchError("");
  }

  // Opens one bill: its details, its lines with returnable quantities, its balance.
  async function openBill(saleId) {
    setLoadingBill(true);
    setBillError("");
    try {
      const [sale, items, balance] = await Promise.all([
        getSale(saleId),
        getReturnableItems(saleId),
        getSaleBalance(saleId),
      ]);
      setBill({ sale, items, balance });
      setQty({});
      setRestock({});
      setReason("");
      setSaveError("");
      setNotice("");
    } catch (error) {
      setBillError(error.message);
    } finally {
      setLoadingBill(false);
    }
  }

  async function handleSearch() {
    const search = text(term);
    if (!search) {
      setSearchError("Type the invoice number to search.");
      return;
    }
    setSearching(true);
    setSearchError("");
    setBillError("");
    try {
      const result = await listSales({ search, pageSize: 10 });
      setMatches(result.sales);
      const exact = result.sales.find(
        (sale) => sale.invoice_number.toLowerCase() === search.toLowerCase(),
      );
      const only = result.sales.length === 1 ? result.sales[0] : null;
      const pick = exact ?? only;
      if (pick) await openBill(pick.id);
    } catch (error) {
      setSearchError(error.message);
    } finally {
      setSearching(false);
    }
  }

  /* ---------- Lines and checks ---------- */
  const lines = useMemo(() => {
    if (!bill) return [];
    return bill.items.map((item) => {
      const raw = qty[item.sale_item_id] ?? "";
      const quantity = raw === "" ? 0 : Number(raw);
      const estimate = estimateLine(item, quantity, bill.sale.is_gst_bill);
      return {
        item,
        raw,
        quantity,
        value: estimate.value,
        tax: estimate.tax,
        putBack: restock[item.sale_item_id] !== false,
      };
    });
  }, [bill, qty, restock]);

  const selected = lines.filter((line) => line.quantity > 0);

  const problems = useMemo(() => {
    const list = [];
    lines.forEach(({ item, raw, quantity }) => {
      if (raw === "") return;
      const label = `${item.product_name} (${item.sku})`;
      if (!Number.isInteger(quantity) || quantity < 1) {
        list.push(`${label}: enter a quantity of 1 or more.`);
      } else if (quantity > item.returnable_quantity) {
        list.push(
          `${label}: only ${item.returnable_quantity} can still be returned.`,
        );
      }
    });
    return list;
  }, [lines]);

  const reasonText = reason.trim();
  const reasonTooLong = reasonText.length > MAX_REASON_LENGTH;
  const canSave =
    Boolean(bill) &&
    problems.length === 0 &&
    selected.length > 0 &&
    reasonText.length > 0 &&
    !reasonTooLong &&
    !saving;

  const estimateValue = roundMoney(
    selected.reduce((sum, line) => sum + line.value, 0),
  );
  const estimateTax = roundMoney(
    selected.reduce((sum, line) => sum + line.tax, 0),
  );
  const pieces = selected.reduce((sum, line) => sum + line.quantity, 0);
  const nothingLeft = bill
    ? bill.items.every((item) => item.returnable_quantity === 0)
    : false;

  /* ---------- Actions ---------- */
  function changeQty(item, raw) {
    const digits = String(raw).replace(/\D/g, "").slice(0, 6);
    setNotice("");
    if (digits === "") {
      setQty((previous) => ({ ...previous, [item.sale_item_id]: "" }));
      return;
    }
    let number = Number(digits);
    if (number > item.returnable_quantity) {
      number = item.returnable_quantity;
      setNotice(
        `Only ${item.returnable_quantity} of ${item.product_name} (${item.sku}) can still be returned.`,
      );
    }
    setQty((previous) => ({
      ...previous,
      [item.sale_item_id]: number > 0 ? String(number) : "",
    }));
  }

  function returnAll(item) {
    setNotice("");
    setQty((previous) => ({
      ...previous,
      [item.sale_item_id]: String(item.returnable_quantity),
    }));
  }

  async function handleSave() {
    if (savingRef.current || !canSave) return;
    savingRef.current = true;
    setSaving(true);
    setSaveError("");
    try {
      const result = await createReturn({
        saleId: bill.sale.id,
        items: selected.map((line) => ({
          saleItemId: line.item.sale_item_id,
          quantity: line.quantity,
          restock: line.putBack,
        })),
        reason: reasonText,
      });
      resetForm(); // only now, after the return is saved
      onSaved(result);
    } catch (error) {
      // Nothing is cleared. Saving again is safe: the same return is never made twice.
      setSaveError(error.message);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  /* ---------- Screen ---------- */
  return (
    <div className="ret-stack">
      <section className="ret-panel" aria-label="Find the original bill">
        <h2>1. Find the original bill</h2>
        <div className="ret-search">
          <div className="search-box" style={{ flex: "1 1 260px" }}>
            <input
              type="search"
              value={term}
              onChange={(e) => setTerm(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  if (!searching && !loadingBill) handleSearch();
                }
              }}
              placeholder="Invoice number, for example INV-2627-000001"
              aria-label="Invoice number"
              autoComplete="off"
              disabled={Boolean(bill)}
            />
          </div>
          {bill ? (
            <button
              type="button"
              className="btn btn-outline"
              onClick={resetForm}
              disabled={saving}
            >
              Choose another bill
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleSearch}
              disabled={searching || loadingBill}
            >
              {searching ? (
                <>
                  <span className="spinner" /> Searching...
                </>
              ) : (
                "Find bill"
              )}
            </button>
          )}
        </div>
        {searchError && (
          <div className="alert alert-error" role="alert">
            {searchError}
          </div>
        )}
        {billError && (
          <div className="alert alert-error" role="alert">
            {billError}
          </div>
        )}
        {loadingBill && <LoadingCard>Opening the bill...</LoadingCard>}

        {!bill && !loadingBill && matches && matches.length === 0 && (
          <p className="ret-note">
            No bill found for “{text(term)}”. Check the invoice number. You can
            only return items from bills you are allowed to see.
          </p>
        )}

        {!bill && !loadingBill && matches && matches.length > 1 && (
          <div className="table-card">
            <div className="table-scroll">
              <table className="data-table products-table">
                <thead>
                  <tr>
                    <th>Bill</th>
                    <th>Date</th>
                    <th>Customer</th>
                    <th className="num">Total</th>
                    <th>Status</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {matches.map((sale) => (
                    <tr key={sale.id}>
                      <td data-label="Bill">
                        <span className="mono">{sale.invoice_number}</span>
                      </td>
                      <td data-label="Date">{formatDate(sale.invoice_date)}</td>
                      <td data-label="Customer">
                        {sale.customer_name || "-"}
                        {sale.customer_phone ? (
                          <div className="cell-sub">{sale.customer_phone}</div>
                        ) : null}
                      </td>
                      <td data-label="Total" className="num">
                        {formatMoney(sale.total_amount)}
                      </td>
                      <td data-label="Status">{sale.payment_status_label}</td>
                      <td className="row-actions">
                        <button
                          type="button"
                          className="btn btn-primary btn-small"
                          onClick={() => openBill(sale.id)}
                        >
                          Select
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      {bill && (
        <>
          <section className="ret-panel" aria-label="Original bill">
            <h2>Original bill</h2>
            <div className="ret-facts">
              <div className="ret-fact">
                <span>Invoice</span>
                <strong className="mono">{bill.sale.invoice_number}</strong>
              </div>
              <div className="ret-fact">
                <span>Invoice date</span>
                <strong>{formatDate(bill.sale.invoice_date)}</strong>
              </div>
              <div className="ret-fact">
                <span>Customer</span>
                <strong>{bill.sale.customer_name || "-"}</strong>
              </div>
              <div className="ret-fact">
                <span>Phone</span>
                <strong>{bill.sale.customer_phone || "-"}</strong>
              </div>
              <div className="ret-fact">
                <span>Bill total</span>
                <strong>{formatMoney(bill.sale.total_amount)}</strong>
              </div>
              <div className="ret-fact">
                <span>Status</span>
                <strong>{bill.balance.adjusted_status_label}</strong>
              </div>
              <div className="ret-fact">
                <span>Returned so far</span>
                <strong>{formatMoney(bill.balance.returned_total)}</strong>
              </div>
              <div className="ret-fact">
                <span>Refunded so far</span>
                <strong>{formatMoney(bill.balance.refunded_total)}</strong>
              </div>
            </div>
          </section>

          <section className="ret-panel" aria-label="Choose items to return">
            <h2>2. Choose the items coming back</h2>
            {nothingLeft ? (
              <div className="alert alert-error" role="alert">
                Every item on this bill has already been returned.
              </div>
            ) : (
              <p className="ret-note">
                Enter how many of each item the customer is returning. Untick
                “Put back in stock” for damaged items.
              </p>
            )}
            {notice && (
              <div className="alert alert-error" role="alert">
                {notice}
              </div>
            )}
            <div className="table-card">
              <div className="table-scroll">
                <table className="data-table products-table">
                  <thead>
                    <tr>
                      <th>Item</th>
                      <th className="num">Sold</th>
                      <th className="num">Already returned</th>
                      <th className="num">Can still return</th>
                      <th>Return quantity</th>
                      <th>Stock</th>
                      <th className="num">Value (estimate)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lines.map(({ item, raw, quantity, value, putBack }) => {
                      const done = item.returnable_quantity === 0;
                      return (
                        <tr
                          key={item.sale_item_id}
                          className={done ? "row-inactive" : ""}
                        >
                          <td data-label="Item">
                            <div className="cell-title">
                              {item.product_name}
                            </div>
                            <div className="cell-sub">
                              <span className="mono">{item.sku}</span>
                              {item.size || item.colour
                                ? ` · ${[item.size, item.colour].filter(Boolean).join(" / ")}`
                                : ""}
                            </div>
                            <div className="cell-sub">
                              Price {formatMoney(item.unit_price)}
                            </div>
                          </td>
                          <td data-label="Sold" className="num">
                            {item.sold_quantity}
                          </td>
                          <td data-label="Already returned" className="num">
                            {item.returned_quantity}
                          </td>
                          <td data-label="Can still return" className="num">
                            {item.returnable_quantity}
                          </td>
                          <td data-label="Return quantity">
                            {done ? (
                              <span className="badge badge-muted">
                                Fully returned
                              </span>
                            ) : (
                              <div className="ret-qty">
                                <input
                                  className="cell-input"
                                  inputMode="numeric"
                                  value={raw}
                                  onChange={(e) =>
                                    changeQty(item, e.target.value)
                                  }
                                  placeholder="0"
                                  aria-label={`Return quantity for ${item.sku}`}
                                  disabled={saving}
                                />
                                <button
                                  type="button"
                                  className="link-button"
                                  onClick={() => returnAll(item)}
                                  disabled={saving}
                                >
                                  All
                                </button>
                              </div>
                            )}
                          </td>
                          <td data-label="Stock">
                            {done ? (
                              "-"
                            ) : (
                              <label className="ret-check">
                                <input
                                  type="checkbox"
                                  checked={putBack}
                                  onChange={(e) =>
                                    setRestock((previous) => ({
                                      ...previous,
                                      [item.sale_item_id]: e.target.checked,
                                    }))
                                  }
                                  disabled={saving}
                                />
                                Put back in stock
                              </label>
                            )}
                          </td>
                          <td data-label="Value (estimate)" className="num">
                            {quantity > 0 ? formatMoney(value) : "-"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </section>

          <div className="ret-grid">
            <section className="ret-panel" aria-label="Reason">
              <h2>3. Reason for the return</h2>
              <div className="ret-chips">
                {QUICK_REASONS.map((entry) => (
                  <button
                    key={entry}
                    type="button"
                    className="btn btn-outline btn-small"
                    onClick={() => setReason(entry)}
                    disabled={saving}
                  >
                    {entry}
                  </button>
                ))}
              </div>
              <div className="field">
                <label htmlFor="ret-reason">Reason (required)</label>
                <input
                  id="ret-reason"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  maxLength={MAX_REASON_LENGTH}
                  disabled={saving}
                  autoComplete="off"
                />
                <span className="hint">
                  {reasonText.length}/{MAX_REASON_LENGTH}
                </span>
              </div>
            </section>

            <section className="ret-panel" aria-label="Return value">
              <h2>Return value</h2>
              <div>
                <div className="ret-row">
                  <span>Items coming back</span>
                  <span>{pieces}</span>
                </div>
                {bill.sale.is_gst_bill && (
                  <div className="ret-row">
                    <span>GST in this value</span>
                    <span>{formatMoney(estimateTax)}</span>
                  </div>
                )}
                <div className="ret-row ret-row-total">
                  <span>Estimated value</span>
                  <span>{formatMoney(estimateValue)}</span>
                </div>
              </div>
              <p className="ret-note">
                This is an estimate from the saved bill. The system works out
                the exact amounts, including GST, when you save the return.
              </p>

              {problems.length > 0 && (
                <div className="alert alert-error" role="alert">
                  Please fix this before saving:
                  <ul className="error-list">
                    {problems.map((problem) => (
                      <li key={problem}>{problem}</li>
                    ))}
                  </ul>
                </div>
              )}
              {saveError && (
                <div className="alert alert-error" role="alert">
                  {saveError}
                </div>
              )}
              {!canSave && !saving && problems.length === 0 && (
                <p className="ret-note">
                  {selected.length === 0
                    ? "Enter a return quantity for at least one item."
                    : !reasonText
                      ? "Enter the reason for the return."
                      : reasonTooLong
                        ? `The reason is too long (maximum ${MAX_REASON_LENGTH} characters).`
                        : ""}
                </p>
              )}

              <button
                type="button"
                className="btn btn-primary btn-block ret-save"
                onClick={handleSave}
                disabled={!canSave}
              >
                {saving ? (
                  <>
                    <span className="spinner" /> Saving return...
                  </>
                ) : (
                  "Save return"
                )}
              </button>
              <p className="ret-note">
                After saving you can refund the customer on the next screen.
              </p>
            </section>
          </div>
        </>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------------
   The Returns page
   --------------------------------------------------------------------- */

export default function Returns() {
  const [tab, setTab] = useState("overview");
  const [openId, setOpenId] = useState(null); // the return being viewed
  const [flash, setFlash] = useState(null); // message shown on the opened return
  const [refreshKey, setRefreshKey] = useState(0); // makes the lists reload

  function openReturn(id, message = null) {
    setFlash(message);
    setOpenId(id);
    window.scrollTo(0, 0);
  }

  function handleSaved(result) {
    const tax =
      result.tax_total > 0
        ? ` (GST ${formatMoney(result.tax_total)} included)`
        : "";
    openReturn(
      result.return_id,
      result.duplicate
        ? {
            kind: "success",
            text: `This return had already been saved, so no second return was made. It is shown below. Return ${result.return_number}.`,
          }
        : {
            kind: "success",
            text: `Return ${result.return_number} saved. Value ${formatMoney(result.total_amount)}${tax}. Stock has been updated for the items put back. You can refund the customer below.`,
          },
    );
    setRefundKeyBump();
    setTab("overview");
  }

  function setRefundKeyBump() {
    setRefreshKey((key) => key + 1);
  }

  return (
    <div>
      <style>{RETURNS_CSS}</style>

      {openId ? (
        <ReturnDetail
          key={openId}
          returnId={openId}
          flash={flash}
          onBack={() => setOpenId(null)}
          onChanged={() => setRefreshKey((key) => key + 1)}
        />
      ) : null}

      {/* The tabs stay mounted while a return is open, so a half-filled form or the
          history filters are still there when you come back. */}
      <div style={{ display: openId ? "none" : "block" }}>
        <div className="page-header page-header-row">
          <div>
            <h1>Returns</h1>
            <p>Take items back, record refunds and look up past returns.</p>
          </div>
          {tab !== "new" && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setTab("new")}
            >
              New return
            </button>
          )}
        </div>

        <div
          className="segmented"
          role="group"
          aria-label="Choose a view"
          style={{ marginBottom: 16 }}
        >
          {[
            { value: "overview", label: "Overview" },
            { value: "new", label: "New return" },
            { value: "history", label: "History" },
          ].map((entry) => (
            <button
              key={entry.value}
              type="button"
              className={
                tab === entry.value ? "segment segment-active" : "segment"
              }
              onClick={() => setTab(entry.value)}
              aria-pressed={tab === entry.value}
            >
              {entry.label}
            </button>
          ))}
        </div>

        <div style={{ display: tab === "overview" ? "block" : "none" }}>
          <Overview
            refreshKey={refreshKey}
            onOpen={openReturn}
            onNewReturn={() => setTab("new")}
          />
        </div>
        <div style={{ display: tab === "new" ? "block" : "none" }}>
          <NewReturn onSaved={handleSaved} />
        </div>
        <div style={{ display: tab === "history" ? "block" : "none" }}>
          <History refreshKey={refreshKey} onOpen={openReturn} />
        </div>
      </div>
    </div>
  );
}
