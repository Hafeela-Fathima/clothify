import { useCallback, useEffect, useMemo, useState } from "react";
import {
  COUNT_REASONS,
  DAMAGE_REASONS,
  STOCK_IN_REASONS,
  STOCK_OUT_REASONS,
  addStock,
  filterStock,
  listMovements,
  listStock,
  removeStock,
  setStockCount,
  summarizeStock,
  MOVEMENT_LABELS,
} from "../services/stockService";

/* =====================================================================
   Stock page (owner only)
   - Stock levels: every size/colour with search, status filter and alerts
   - Adjust stock: add, remove, damaged/lost, or set a counted quantity
   - Movement history: every change, who made it and why

   Stock is only ever changed through the stock service, which calls the
   database functions that record every change in the history.
   ===================================================================== */

const dateTime = new Intl.DateTimeFormat("en-IN", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

const STATUS_TABS = [
  { value: "all", label: "All" },
  { value: "low", label: "Low stock" },
  { value: "out", label: "Out of stock" },
  { value: "ok", label: "In stock" },
];

const ACTIONS = [
  { value: "in", label: "Add", title: "Add stock", reasons: STOCK_IN_REASONS },
  {
    value: "out",
    label: "Remove",
    title: "Remove stock",
    reasons: STOCK_OUT_REASONS,
  },
  {
    value: "damage",
    label: "Damaged",
    title: "Damaged or lost",
    reasons: DAMAGE_REASONS,
  },
  {
    value: "count",
    label: "Count",
    title: "Set stock count",
    reasons: COUNT_REASONS,
  },
];

const ROWS_PER_STEP = 100;

const DEFAULT_HISTORY_QUERY = {
  variantId: null,
  movementType: "",
  fromDate: "",
  toDate: "",
  page: 1,
  pageSize: 25,
};

function StatusBadge({ status }) {
  if (status === "out_of_stock")
    return <span className="badge badge-danger">Out of stock</span>;
  if (status === "low")
    return <span className="badge badge-warn">Low stock</span>;
  return <span className="badge badge-ok">In stock</span>;
}

/* =====================================================================
   Adjust stock form (shown in place of the list)
   ===================================================================== */
function AdjustStockForm({ item, initialAction, onDone, onCancel }) {
  const [action, setAction] = useState(initialAction);
  const [quantity, setQuantity] = useState("");
  const [reason, setReason] = useState(
    ACTIONS.find((entry) => entry.value === initialAction).reasons[0],
  );
  const [reference, setReference] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState([]);

  const current = ACTIONS.find((entry) => entry.value === action);
  const isCount = action === "count";
  const isRemoval = action === "out" || action === "damage";

  function handleActionChange(next) {
    const previous = ACTIONS.find((entry) => entry.value === action);
    const nextAction = ACTIONS.find((entry) => entry.value === next);

    setAction(next);
    setErrors([]);
    // Swap the suggested reason, but keep anything the person typed themselves
    if (reason.trim() === "" || previous.reasons.includes(reason)) {
      setReason(nextAction.reasons[0]);
    }
  }

  // Preview of the result
  const amount = Number(quantity);
  const hasAmount =
    quantity.trim() !== "" && Number.isInteger(amount) && amount >= 0;
  const tooMuch = isRemoval && hasAmount && amount > item.stock_qty;
  let newStock = null;
  if (hasAmount) {
    if (action === "in") newStock = item.stock_qty + amount;
    else if (isRemoval) newStock = item.stock_qty - amount;
    else newStock = amount;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (submitting) return;

    setErrors([]);

    if (tooMuch) {
      setErrors([
        `Not enough stock. Only ${item.stock_qty} in stock, so you cannot remove ${amount}.`,
      ]);
      return;
    }

    setSubmitting(true);
    try {
      let result;
      if (action === "in") {
        result = await addStock({
          variantId: item.variant_id,
          quantity,
          reason,
          reference,
        });
      } else if (action === "out") {
        result = await removeStock({
          variantId: item.variant_id,
          quantity,
          reason,
          reference,
        });
      } else if (action === "damage") {
        result = await removeStock({
          variantId: item.variant_id,
          quantity,
          reason,
          reference,
          damaged: true,
        });
      } else {
        result = await setStockCount({
          variantId: item.variant_id,
          countedQty: quantity,
          reason,
          reference,
        });
      }
      onDone(result);
    } catch (error) {
      setErrors(error.validationErrors ?? [error.message]);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div>
      <div className="page-header">
        <button type="button" className="back-link" onClick={onCancel}>
          &larr; Back to stock
        </button>
        <h1>Adjust stock</h1>
        <p>
          Every change is saved in the stock history with your name, the date
          and the reason.
        </p>
      </div>

      <div className="form-card">
        <form className="product-form" onSubmit={handleSubmit} noValidate>
          <section className="form-section">
            <h3>{item.product_name}</h3>
            <p className="section-note">
              <span className="mono">{item.sku}</span> &middot; {item.size} /{" "}
              {item.colour}
              {item.product_code ? ` · ${item.product_code}` : ""}
            </p>
            <p>
              Current stock: <strong>{item.stock_qty}</strong> &nbsp;
              <StatusBadge status={item.stock_status} />
            </p>
          </section>

          <section className="form-section">
            <h3>What do you want to do?</h3>

            <div
              className="segmented"
              role="group"
              aria-label="Type of stock change"
            >
              {ACTIONS.map((entry) => (
                <button
                  key={entry.value}
                  type="button"
                  className={
                    action === entry.value
                      ? "segment segment-active"
                      : "segment"
                  }
                  onClick={() => handleActionChange(entry.value)}
                  aria-pressed={action === entry.value}
                  disabled={submitting}
                >
                  {entry.label}
                </button>
              ))}
            </div>
            <p className="section-note">
              {action === "in" &&
                "Add stock you have received, for example from a supplier."}
              {action === "out" &&
                "Remove stock that left the shop for a reason other than a sale."}
              {action === "damage" &&
                "Remove stock that is damaged, lost, stolen or unsellable."}
              {action === "count" &&
                "Enter the quantity you counted on the shelf. The difference is recorded as a count correction."}
            </p>

            <div className="form-grid">
              <div className="field">
                <label htmlFor="sf-qty">
                  {isCount ? "Counted quantity *" : "Quantity *"}
                </label>
                <input
                  id="sf-qty"
                  type="number"
                  inputMode="numeric"
                  min={isCount ? 0 : 1}
                  step="1"
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  placeholder={
                    isCount ? "Quantity on the shelf" : "Number of pieces"
                  }
                  autoFocus
                  disabled={submitting}
                />
                {hasAmount && !tooMuch && newStock !== null && (
                  <small className="hint hint-ok">
                    After this change: {newStock} in stock
                    {newStock !== item.stock_qty
                      ? ` (${newStock > item.stock_qty ? "+" : ""}${newStock - item.stock_qty})`
                      : " (no change)"}
                    .
                  </small>
                )}
                {tooMuch && (
                  <small className="hint hint-error">
                    Only {item.stock_qty} in stock. You cannot remove more than
                    that.
                  </small>
                )}
              </div>

              <div className="field">
                <label htmlFor="sf-ref">Reference (optional)</label>
                <input
                  id="sf-ref"
                  type="text"
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                  placeholder="Supplier bill no., note number..."
                  maxLength={100}
                  autoComplete="off"
                  disabled={submitting}
                />
              </div>

              <div className="field field-wide">
                <label htmlFor="sf-reason">Reason *</label>
                <input
                  id="sf-reason"
                  type="text"
                  list="sf-reason-options"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  maxLength={200}
                  autoComplete="off"
                  disabled={submitting}
                />
                <datalist id="sf-reason-options">
                  {current.reasons.map((entry) => (
                    <option key={entry} value={entry} />
                  ))}
                </datalist>
                <small className="hint">
                  Pick a suggestion or type your own.
                </small>
              </div>
            </div>
          </section>

          {errors.length > 0 && (
            <div className="alert alert-error" role="alert">
              {errors.length === 1 ? (
                errors[0]
              ) : (
                <ul className="error-list">
                  {errors.map((message) => (
                    <li key={message}>{message}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <div className="form-actions">
            <button
              type="button"
              className="btn btn-outline"
              onClick={onCancel}
              disabled={submitting}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={submitting}
            >
              {submitting ? (
                <>
                  <span className="spinner" aria-hidden="true" />
                  Saving...
                </>
              ) : (
                `Save: ${current.title}`
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/* =====================================================================
   Stock page
   ===================================================================== */
export default function Stock() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  const [tab, setTab] = useState("stock"); // 'stock' or 'history'
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [includeInactive, setIncludeInactive] = useState(false);
  const [limit, setLimit] = useState(ROWS_PER_STEP);

  const [mode, setMode] = useState({ type: "list" }); // { type: 'list' } or { type: 'adjust', item, action }
  const [notice, setNotice] = useState("");

  // History
  const [historyQuery, setHistoryQuery] = useState(DEFAULT_HISTORY_QUERY);
  const [historyVariant, setHistoryVariant] = useState(null);
  const [historyRefresh, setHistoryRefresh] = useState(0);
  const [historyResult, setHistoryResult] = useState({
    key: "",
    data: null,
    error: "",
  });

  /* ---------- Loading stock ---------- */
  const loadStock = useCallback(async () => {
    try {
      const data = await listStock();
      setItems(data);
      setLoadError("");
    } catch (error) {
      setLoadError(error.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadStock();
  }, [loadStock]);

  // Hide the green message after a few seconds
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 5000);
    return () => clearTimeout(timer);
  }, [notice]);

  /* ---------- Loading history (only while the History tab is open) ---------- */
  const historyKey = `${historyRefresh}|${JSON.stringify(historyQuery)}`;

  useEffect(() => {
    if (tab !== "history") return;

    let cancelled = false;
    listMovements(historyQuery)
      .then((data) => {
        if (!cancelled) setHistoryResult({ key: historyKey, data, error: "" });
      })
      .catch((error) => {
        if (!cancelled)
          setHistoryResult({
            key: historyKey,
            data: null,
            error: error.message,
          });
      });

    return () => {
      cancelled = true;
    };
  }, [tab, historyQuery, historyKey]);

  const historyLoading = tab === "history" && historyResult.key !== historyKey;

  /* ---------- Derived values for the stock tab ---------- */
  const summary = useMemo(() => summarizeStock(items), [items]);

  const statusCounts = useMemo(() => {
    const base = filterStock(items, { search, status: "all", includeInactive });
    return {
      all: base.length,
      low: base.filter((item) => item.stock_status !== "ok").length,
      out: base.filter((item) => item.stock_status === "out_of_stock").length,
      ok: base.filter((item) => item.stock_status === "ok").length,
    };
  }, [items, search, includeInactive]);

  const visibleItems = useMemo(
    () => filterStock(items, { search, status, includeInactive }),
    [items, search, status, includeInactive],
  );

  /* ---------- Actions ---------- */
  function handleSearchChange(value) {
    setSearch(value);
    setLimit(ROWS_PER_STEP);
  }

  function handleStatusChange(value) {
    setStatus(value);
    setLimit(ROWS_PER_STEP);
  }

  function handleIncludeInactiveChange(value) {
    setIncludeInactive(value);
    setLimit(ROWS_PER_STEP);
  }

  function handleRefresh() {
    setLoading(true);
    setLoadError("");
    setHistoryRefresh((count) => count + 1);
    loadStock();
  }

  function openAdjust(item, action = "in") {
    setNotice("");
    setMode({ type: "adjust", item, action });
    window.scrollTo(0, 0);
  }

  function closeAdjust() {
    setMode({ type: "list" });
    window.scrollTo(0, 0);
  }

  function handleAdjusted(result) {
    const sku = mode.item.sku;
    if (!result.changed) {
      setNotice(
        `${sku}: the count matches the current stock (${result.quantity_after}), so nothing was changed.`,
      );
    } else {
      setNotice(
        `${sku}: stock changed from ${result.quantity_before} to ${result.quantity_after}.`,
      );
    }
    setMode({ type: "list" });
    setHistoryRefresh((count) => count + 1);
    window.scrollTo(0, 0);
    loadStock();
  }

  function openHistoryFor(item) {
    setHistoryVariant(item);
    setHistoryQuery({ ...DEFAULT_HISTORY_QUERY, variantId: item.variant_id });
    setTab("history");
  }

  function clearHistoryVariant() {
    setHistoryVariant(null);
    setHistoryQuery((previous) => ({ ...previous, variantId: null, page: 1 }));
  }

  function updateHistoryFilter(patch) {
    setHistoryQuery((previous) => ({ ...previous, ...patch, page: 1 }));
  }

  function changeHistoryPage(page) {
    setHistoryQuery((previous) => ({ ...previous, page }));
  }

  /* ---------- Adjust screen ---------- */
  if (mode.type === "adjust") {
    return (
      <AdjustStockForm
        key={`${mode.item.variant_id}-${mode.action}`}
        item={mode.item}
        initialAction={mode.action}
        onDone={handleAdjusted}
        onCancel={closeAdjust}
      />
    );
  }

  /* ---------- Main screen ---------- */
  const shownItems = visibleItems.slice(0, limit);
  const historyData =
    historyResult.key === historyKey ? historyResult.data : null;
  const historyError =
    historyResult.key === historyKey ? historyResult.error : "";
  const totalPages = historyData
    ? Math.max(1, Math.ceil(historyData.total / historyData.pageSize))
    : 1;

  return (
    <div>
      <div className="page-header page-header-row">
        <div>
          <h1>Stock</h1>
          <p>
            Stock by size and colour, low-stock alerts and the full history of
            changes.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-outline"
          onClick={handleRefresh}
        >
          Refresh
        </button>
      </div>

      {notice && (
        <div className="alert alert-success" role="status">
          {notice}
        </div>
      )}

      {loading ? (
        <div className="state-card" role="status">
          <span className="spinner spinner-dark" />
          <p>Loading stock...</p>
        </div>
      ) : loadError && items.length === 0 ? (
        <div className="state-card">
          <div className="alert alert-error" role="alert">
            {loadError}
          </div>
          <button
            type="button"
            className="btn btn-outline"
            onClick={handleRefresh}
          >
            Try again
          </button>
        </div>
      ) : (
        <>
          {loadError && (
            <div className="alert alert-error" role="alert">
              {loadError} The list below may be out of date.{" "}
              <button
                type="button"
                className="link-button"
                onClick={handleRefresh}
              >
                Refresh
              </button>
            </div>
          )}

          <div className="quick-grid" style={{ marginBottom: 20 }}>
            <div className="quick-card">
              <span className="quick-desc">Variants (sizes and colours)</span>
              <h2>{summary.variantCount}</h2>
            </div>
            <div className="quick-card">
              <span className="quick-desc">Total units in stock</span>
              <h2>{summary.totalUnits}</h2>
            </div>
            <div className="quick-card">
              <span className="quick-desc">
                <span className="badge badge-warn">Low stock</span>
              </span>
              <h2>{summary.lowCount}</h2>
            </div>
            <div className="quick-card">
              <span className="quick-desc">
                <span className="badge badge-danger">Out of stock</span>
              </span>
              <h2>{summary.outCount}</h2>
            </div>
          </div>

          <div
            className="segmented"
            role="group"
            aria-label="Choose a view"
            style={{ marginBottom: 16 }}
          >
            <button
              type="button"
              className={tab === "stock" ? "segment segment-active" : "segment"}
              onClick={() => setTab("stock")}
              aria-pressed={tab === "stock"}
            >
              Stock levels
            </button>
            <button
              type="button"
              className={
                tab === "history" ? "segment segment-active" : "segment"
              }
              onClick={() => setTab("history")}
              aria-pressed={tab === "history"}
            >
              Movement history
            </button>
          </div>

          {/* ================= STOCK LEVELS ================= */}
          {tab === "stock" && (
            <>
              <div className="toolbar">
                <div className="search-box">
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => handleSearchChange(e.target.value)}
                    placeholder="Search by product, SKU, size or colour"
                    aria-label="Search stock"
                    autoComplete="off"
                  />
                  {search && (
                    <button
                      type="button"
                      className="link-button"
                      onClick={() => handleSearchChange("")}
                    >
                      Clear
                    </button>
                  )}
                </div>

                <div
                  className="segmented"
                  role="group"
                  aria-label="Filter by stock status"
                >
                  {STATUS_TABS.map((entry) => (
                    <button
                      key={entry.value}
                      type="button"
                      className={
                        status === entry.value
                          ? "segment segment-active"
                          : "segment"
                      }
                      onClick={() => handleStatusChange(entry.value)}
                      aria-pressed={status === entry.value}
                    >
                      {entry.label}{" "}
                      <span className="segment-count">
                        {statusCounts[entry.value]}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <label className="checkbox-row" style={{ marginBottom: 16 }}>
                <input
                  type="checkbox"
                  checked={includeInactive}
                  onChange={(e) =>
                    handleIncludeInactiveChange(e.target.checked)
                  }
                />
                <span>Also show inactive products and variants</span>
              </label>

              {items.length === 0 ? (
                <div className="state-card">
                  <h2>No stock yet</h2>
                  <p>
                    Add products with sizes and colours on the Products page,
                    and they will appear here.
                  </p>
                </div>
              ) : visibleItems.length === 0 ? (
                <div className="state-card">
                  <h2>Nothing found</h2>
                  <p>No variants match your search and filters.</p>
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => {
                      handleSearchChange("");
                      handleStatusChange("all");
                    }}
                  >
                    Clear search and filters
                  </button>
                </div>
              ) : (
                <>
                  <p className="result-count">
                    Showing {shownItems.length} of {visibleItems.length}{" "}
                    {visibleItems.length === 1 ? "variant" : "variants"}
                  </p>

                  <div className="table-card">
                    <div className="table-scroll">
                      <table className="data-table products-table">
                        <thead>
                          <tr>
                            <th>Product</th>
                            <th>SKU</th>
                            <th>Size / colour</th>
                            <th className="num">Stock</th>
                            <th className="num">Low at</th>
                            <th>Status</th>
                            <th>
                              <span className="sr-only">Actions</span>
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {shownItems.map((item) => (
                            <tr
                              key={item.variant_id}
                              className={item.is_active ? "" : "row-inactive"}
                            >
                              <td data-label="Product">
                                <div className="cell-title">
                                  {item.product_name}
                                </div>
                                <div className="cell-sub">
                                  {item.product_code}
                                </div>
                              </td>
                              <td data-label="SKU">
                                <span className="mono">{item.sku}</span>
                              </td>
                              <td data-label="Size / colour">
                                {item.size} / {item.colour}
                              </td>
                              <td data-label="Stock" className="num">
                                <span className="stock-total">
                                  {item.stock_qty}
                                </span>
                              </td>
                              <td data-label="Low at" className="num">
                                {item.low_stock_level}
                              </td>
                              <td data-label="Status">
                                <StatusBadge status={item.stock_status} />
                                {!item.is_active && (
                                  <div>
                                    <span className="badge badge-muted">
                                      Inactive
                                    </span>
                                  </div>
                                )}
                              </td>
                              <td data-label="Actions" className="row-actions">
                                <button
                                  type="button"
                                  className="btn btn-outline btn-small"
                                  onClick={() => openAdjust(item)}
                                >
                                  Adjust stock
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-outline btn-small"
                                  onClick={() => openHistoryFor(item)}
                                >
                                  History
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {visibleItems.length > shownItems.length && (
                    <p style={{ marginTop: 16, textAlign: "center" }}>
                      <button
                        type="button"
                        className="btn btn-outline"
                        onClick={() =>
                          setLimit((count) => count + ROWS_PER_STEP)
                        }
                      >
                        Show more ({visibleItems.length - shownItems.length}{" "}
                        remaining)
                      </button>
                    </p>
                  )}
                </>
              )}
            </>
          )}

          {/* ================= MOVEMENT HISTORY ================= */}
          {tab === "history" && (
            <>
              {historyVariant && (
                <p className="section-note" style={{ marginBottom: 12 }}>
                  Showing history for{" "}
                  <strong>{historyVariant.product_name}</strong> (
                  <span className="mono">{historyVariant.sku}</span>).{" "}
                  <button
                    type="button"
                    className="link-button"
                    onClick={clearHistoryVariant}
                  >
                    Show all items
                  </button>
                </p>
              )}

              <div className="quick-add" style={{ marginBottom: 16 }}>
                <div className="field" style={{ flex: "1 1 180px" }}>
                  <label htmlFor="sh-type">Type of change</label>
                  <select
                    id="sh-type"
                    className="cell-input"
                    value={historyQuery.movementType}
                    onChange={(e) =>
                      updateHistoryFilter({ movementType: e.target.value })
                    }
                  >
                    <option value="">All types</option>
                    {Object.entries(MOVEMENT_LABELS).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field" style={{ flex: "1 1 160px" }}>
                  <label htmlFor="sh-from">From date</label>
                  <input
                    id="sh-from"
                    type="date"
                    value={historyQuery.fromDate}
                    onChange={(e) =>
                      updateHistoryFilter({ fromDate: e.target.value })
                    }
                  />
                </div>
                <div className="field" style={{ flex: "1 1 160px" }}>
                  <label htmlFor="sh-to">To date</label>
                  <input
                    id="sh-to"
                    type="date"
                    value={historyQuery.toDate}
                    onChange={(e) =>
                      updateHistoryFilter({ toDate: e.target.value })
                    }
                  />
                </div>
              </div>

              {historyLoading ? (
                <div className="state-card" role="status">
                  <span className="spinner spinner-dark" />
                  <p>Loading history...</p>
                </div>
              ) : historyError ? (
                <div className="state-card">
                  <div className="alert alert-error" role="alert">
                    {historyError}
                  </div>
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={handleRefresh}
                  >
                    Try again
                  </button>
                </div>
              ) : !historyData || historyData.movements.length === 0 ? (
                <div className="state-card">
                  <h2>No stock changes found</h2>
                  <p>
                    {historyQuery.movementType ||
                    historyQuery.fromDate ||
                    historyQuery.toDate ||
                    historyVariant
                      ? "Nothing matches these filters."
                      : "Changes will appear here as soon as stock is added, removed, counted or sold."}
                  </p>
                </div>
              ) : (
                <>
                  <p className="result-count">
                    {historyData.total}{" "}
                    {historyData.total === 1 ? "change" : "changes"} &middot;
                    page {historyData.page} of {totalPages}
                  </p>

                  <div className="table-card">
                    <div className="table-scroll">
                      <table className="data-table products-table">
                        <thead>
                          <tr>
                            <th>When</th>
                            <th>Product</th>
                            <th>Type</th>
                            <th className="num">Change</th>
                            <th className="num">Stock</th>
                            <th>Reason</th>
                            <th>By</th>
                          </tr>
                        </thead>
                        <tbody>
                          {historyData.movements.map((movement) => (
                            <tr key={movement.id}>
                              <td data-label="When">
                                {dateTime.format(new Date(movement.created_at))}
                              </td>
                              <td data-label="Product">
                                <div className="cell-title">
                                  {movement.product_name || "—"}
                                </div>
                                <div className="cell-sub">
                                  <span className="mono">{movement.sku}</span>
                                  {movement.size
                                    ? ` · ${movement.size} / ${movement.colour}`
                                    : ""}
                                </div>
                              </td>
                              <td data-label="Type">{movement.type_label}</td>
                              <td data-label="Change" className="num">
                                <span
                                  className={
                                    movement.quantity_change > 0
                                      ? "badge badge-ok"
                                      : "badge badge-danger"
                                  }
                                  style={{ marginTop: 0 }}
                                >
                                  {movement.quantity_change > 0 ? "+" : ""}
                                  {movement.quantity_change}
                                </span>
                              </td>
                              <td data-label="Stock" className="num">
                                {movement.quantity_before} &rarr;{" "}
                                {movement.quantity_after}
                              </td>
                              <td data-label="Reason">
                                <div>{movement.reason || "—"}</div>
                                {movement.reference && (
                                  <div className="cell-sub">
                                    Ref: {movement.reference}
                                  </div>
                                )}
                              </td>
                              <td data-label="By">
                                {movement.created_by_name || "—"}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {totalPages > 1 && (
                    <div
                      className="form-actions"
                      style={{ position: "static", borderTop: "none" }}
                    >
                      <button
                        type="button"
                        className="btn btn-outline btn-small"
                        onClick={() => changeHistoryPage(historyData.page - 1)}
                        disabled={historyData.page <= 1}
                      >
                        &larr; Newer
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline btn-small"
                        onClick={() => changeHistoryPage(historyData.page + 1)}
                        disabled={historyData.page >= totalPages}
                      >
                        Older &rarr;
                      </button>
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
