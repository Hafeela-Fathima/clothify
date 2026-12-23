import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import {
  PAYMENT_METHODS,
  getPaymentMethodLabel,
  getSale,
  listSales,
  recordPayment,
} from "../services/saleService";
import { getSaleBalance, getSaleBalances } from "../services/returnService";

/* =====================================================================
   Sales History page (owner and cashier)
   - Bills list with search, status and date filters, and pages
   - One bill in full: invoice (printable) and payment history
   - Record a later payment on a bill that has a balance
   Balances and statuses come from the sale_balances view (through
   returnService), so they already include returns and refunds.
   The database decides what a person can see: cashiers get only their
   own bills. Bills and payments cannot be edited or deleted.
   ===================================================================== */

const PAGE_SIZE = 25;
const DEFAULT_FILTERS = {
  search: "",
  status: "all",
  fromDate: "",
  toDate: "",
  page: 1,
};
const FILTERED_MAX_BILLS = 2000; // most bills looked at when a status tab is chosen
const BILLS_CHUNK = 200; // bills per request (the most listSales and getSaleBalances allow)

const STATUS_TABS = [
  { value: "all", label: "All" },
  { value: "due", label: "Pending" },
  { value: "paid", label: "Paid" },
  { value: "refund_due", label: "Refund due" },
];

// On-screen names for the statuses of the sale_balances view (adjusted_status).
const STATUS_LABELS = {
  paid: "Paid",
  partially_paid: "Partially paid",
  unpaid: "Unpaid",
  refund_due: "Refund due",
  returned: "Returned",
};

const statusLabel = (status) => STATUS_LABELS[status] ?? String(status ?? "");

const STATUS_BADGES = {
  paid: "badge badge-ok",
  partially_paid: "badge badge-warn",
  unpaid: "badge badge-danger",
  refund_due: "badge badge-warn",
  returned: "badge badge-muted",
};

const money = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
});

const dateTime = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

// A bill's own figures joined with its balance after returns and refunds.
function joinBalance(sale, balance) {
  return {
    id: sale.id,
    invoice_number: sale.invoice_number,
    invoice_date: sale.invoice_date,
    customer_name: sale.customer_name,
    customer_phone: sale.customer_phone,
    total_amount: sale.total_amount,
    returned_total: balance?.returned_total ?? 0,
    refunded_total: balance?.refunded_total ?? 0,
    amount_paid: balance?.amount_paid ?? sale.amount_paid,
    balance_due: balance?.balance_due ?? sale.balance_due,
    refund_due: balance?.refund_due ?? 0,
    status: balance?.adjusted_status ?? sale.payment_status,
    status_label: statusLabel(balance?.adjusted_status ?? sale.payment_status),
  };
}

// Balances of any number of bills (the service takes at most 200 at a time).
async function loadBalances(sales) {
  const balances = {};
  for (let start = 0; start < sales.length; start += BILLS_CHUNK) {
    const ids = sales.slice(start, start + BILLS_CHUNK).map((sale) => sale.id);
    Object.assign(balances, await getSaleBalances(ids));
  }
  return balances;
}

// 'due' = the customer still owes money after returns and refunds.
function matchesStatus(row, status) {
  if (status === "due") return row.balance_due > 0;
  return row.status === status;
}

// Loads one page of the list.
// All: normal pages from the database, each bill joined with its balance.
// Pending, Paid, Refund due: the status depends on returns and refunds, so the
// matching bills (up to FILTERED_MAX_BILLS) are loaded, filtered here, and paged here.
async function loadSalesPage(filters) {
  const { search, status, fromDate, toDate, page } = filters;

  if (status === "all") {
    const data = await listSales({
      search,
      fromDate,
      toDate,
      page,
      pageSize: PAGE_SIZE,
    });
    const balances = await getSaleBalances(data.sales.map((sale) => sale.id));
    return {
      rows: data.sales.map((sale) => joinBalance(sale, balances[sale.id])),
      total: data.total,
      page: data.page,
      totalPages: data.totalPages,
      capped: false,
    };
  }

  const sales = [];
  let capped = false;
  for (let next = 1; ; next += 1) {
    const data = await listSales({
      search,
      fromDate,
      toDate,
      page: next,
      pageSize: BILLS_CHUNK,
    });
    sales.push(...data.sales);
    if (next >= data.totalPages) break;
    if (sales.length >= FILTERED_MAX_BILLS) {
      capped = true;
      break;
    }
  }

  const balances = await loadBalances(sales);
  const matching = sales
    .map((sale) => joinBalance(sale, balances[sale.id]))
    .filter((row) => matchesStatus(row, status));

  const totalPages = Math.max(1, Math.ceil(matching.length / PAGE_SIZE));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = (safePage - 1) * PAGE_SIZE;
  return {
    rows: matching.slice(start, start + PAGE_SIZE),
    total: matching.length,
    page: safePage,
    totalPages,
    capped,
  };
}

function StatusBadge({ status, label }) {
  return (
    <span
      className={STATUS_BADGES[status] ?? "badge badge-muted"}
      style={{ marginTop: 0 }}
    >
      {label}
    </span>
  );
}

// Same invoice as Billing.jsx. Styles for the invoice only. When printing, everything except the invoice is hidden.
const INVOICE_CSS = `
.invoice { background: #fff; color: #000; font-size: 13px; line-height: 1.45; }
.invoice-head { text-align: center; border-bottom: 2px solid #000; padding-bottom: 8px; }
.invoice-head h2 { margin: 0; font-size: 20px; color: #000; }
.invoice-head div { white-space: pre-line; }
.invoice-title { margin: 8px 0; text-align: center; font-weight: 700; text-transform: uppercase; }
.invoice-meta { display: flex; justify-content: space-between; flex-wrap: wrap; gap: 12px; }
.invoice table { width: 100%; border-collapse: collapse; margin-top: 10px; }
.invoice th, .invoice td { border: 1px solid #999; padding: 4px 6px; text-align: left; vertical-align: top; }
.invoice .invoice-num { text-align: right; white-space: nowrap; }
.invoice .invoice-totals { width: auto; min-width: 280px; margin-left: auto; }
.invoice-foot { margin-top: 14px; text-align: center; }
.invoice-sign { margin-top: 32px; text-align: right; }
.invoice-print-root { display: none; }
@media print {
  @page { size: A4; margin: 10mm; }
  body { background: #fff !important; }
  body > *:not(.invoice-print-root) { display: none !important; }
  .invoice-print-root { display: block !important; }
  .invoice { font-size: 11px; }
  .invoice tr { break-inside: avoid; }
}
`;

// 'YYYY-MM-DD' -> 'DD-MM-YYYY'
const showDate = (value) =>
  String(value ?? "")
    .split("-")
    .reverse()
    .join("-");

const showTime = (value) =>
  value
    ? new Date(value).toLocaleTimeString("en-IN", {
        timeZone: "Asia/Kolkata",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";

// The printable invoice. Every amount comes from the saved bill.
function Invoice({ bill }) {
  const gst = bill.is_gst_bill;
  const inter = bill.is_interstate;
  const rs = (value) => money.format(value);

  return (
    <div className="invoice">
      <div className="invoice-head">
        <h2>{bill.shop_name}</h2>
        {bill.shop_address && <div>{bill.shop_address}</div>}
        {bill.shop_phone && <div>Phone: {bill.shop_phone}</div>}
        {gst && (
          <div>
            GSTIN: {bill.shop_gstin} · State code: {bill.shop_state_code}
          </div>
        )}
      </div>

      <div className="invoice-title">{gst ? "Tax Invoice" : "Invoice"}</div>

      <div className="invoice-meta">
        <div>
          <div>Customer: {bill.customer_name || "Walk-in customer"}</div>
          {bill.customer_phone && <div>Phone: {bill.customer_phone}</div>}
          {gst && bill.customer_gstin && (
            <div>GSTIN: {bill.customer_gstin}</div>
          )}
          {gst && bill.customer_state_code && (
            <div>State code: {bill.customer_state_code}</div>
          )}
        </div>
        <div>
          <div>
            Invoice no: <strong>{bill.invoice_number}</strong>
          </div>
          <div>
            Date: {showDate(bill.invoice_date)} {showTime(bill.created_at)}
          </div>
          {bill.created_by_name && <div>Billed by: {bill.created_by_name}</div>}
        </div>
      </div>

      <table>
        <thead>
          <tr>
            <th>#</th>
            <th>Item</th>
            <th className="invoice-num">Qty</th>
            <th className="invoice-num">Rate</th>
            <th className="invoice-num">Discount</th>
            {gst && (
              <>
                <th className="invoice-num">Taxable</th>
                <th className="invoice-num">GST %</th>
                {inter ? (
                  <th className="invoice-num">IGST</th>
                ) : (
                  <>
                    <th className="invoice-num">CGST</th>
                    <th className="invoice-num">SGST</th>
                  </>
                )}
              </>
            )}
            <th className="invoice-num">Amount</th>
          </tr>
        </thead>
        <tbody>
          {bill.items.map((item) => (
            <tr key={item.id}>
              <td>{item.line_no}</td>
              <td>
                <strong>{item.product_name}</strong>
                <div>
                  {[item.size, item.colour].filter(Boolean).join(" / ")} ·{" "}
                  {item.sku}
                </div>
                {gst && item.hsn_code && <div>HSN: {item.hsn_code}</div>}
              </td>
              <td className="invoice-num">{item.quantity}</td>
              <td className="invoice-num">{rs(item.unit_price)}</td>
              <td className="invoice-num">{rs(item.total_discount)}</td>
              {gst && (
                <>
                  <td className="invoice-num">{rs(item.taxable_amount)}</td>
                  <td className="invoice-num">{item.gst_rate}%</td>
                  {inter ? (
                    <td className="invoice-num">{rs(item.igst_amount)}</td>
                  ) : (
                    <>
                      <td className="invoice-num">{rs(item.cgst_amount)}</td>
                      <td className="invoice-num">{rs(item.sgst_amount)}</td>
                    </>
                  )}
                </>
              )}
              <td className="invoice-num">{rs(item.line_total)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <table className="invoice-totals">
        <tbody>
          <tr>
            <td>Total quantity</td>
            <td className="invoice-num">{bill.total_quantity}</td>
          </tr>
          <tr>
            <td>Subtotal</td>
            <td className="invoice-num">{rs(bill.subtotal)}</td>
          </tr>
          <tr>
            <td>Total discount</td>
            <td className="invoice-num">{rs(bill.discount_total)}</td>
          </tr>
          {gst && (
            <>
              <tr>
                <td>Taxable amount</td>
                <td className="invoice-num">{rs(bill.taxable_amount)}</td>
              </tr>
              {inter ? (
                <tr>
                  <td>IGST</td>
                  <td className="invoice-num">{rs(bill.igst_amount)}</td>
                </tr>
              ) : (
                <>
                  <tr>
                    <td>CGST</td>
                    <td className="invoice-num">{rs(bill.cgst_amount)}</td>
                  </tr>
                  <tr>
                    <td>SGST</td>
                    <td className="invoice-num">{rs(bill.sgst_amount)}</td>
                  </tr>
                </>
              )}
              <tr>
                <td>Total GST</td>
                <td className="invoice-num">{rs(bill.tax_total)}</td>
              </tr>
            </>
          )}
          <tr>
            <td>
              <strong>Grand total</strong>
            </td>
            <td className="invoice-num">
              <strong>{rs(bill.total_amount)}</strong>
            </td>
          </tr>
          <tr>
            <td>Paid</td>
            <td className="invoice-num">{rs(bill.amount_paid)}</td>
          </tr>
          <tr>
            <td>Balance due</td>
            <td className="invoice-num">{rs(bill.balance_due)}</td>
          </tr>
          <tr>
            <td>Status</td>
            <td className="invoice-num">{bill.payment_status_label}</td>
          </tr>
        </tbody>
      </table>

      {gst && bill.prices_include_gst && (
        <div>Prices are inclusive of GST.</div>
      )}

      {bill.payments.length > 0 && (
        <table>
          <thead>
            <tr>
              <th>Payment method</th>
              <th>Reference</th>
              <th className="invoice-num">Amount</th>
            </tr>
          </thead>
          <tbody>
            {bill.payments.map((payment) => (
              <tr key={payment.id}>
                <td>{payment.method_label}</td>
                <td>{payment.reference || "-"}</td>
                <td className="invoice-num">{rs(payment.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {bill.notes && <div>Notes: {bill.notes}</div>}

      <div className="invoice-sign">Authorised signatory</div>
      <div className="invoice-foot">Thank you for shopping with us!</div>
    </div>
  );
}

/* ---------------------------------------------------------------------
   One bill: invoice, payment history and new payment
   --------------------------------------------------------------------- */

// The bill (invoice, items, payments) and its balance after returns and refunds.
async function loadBill(saleId) {
  const [bill, balance] = await Promise.all([
    getSale(saleId),
    getSaleBalance(saleId),
  ]);
  return { bill, balance };
}

function SaleDetail({ saleId, onBack, onChanged }) {
  const [bill, setBill] = useState(null);
  const [balance, setBalance] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [method, setMethod] = useState("cash");
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  // true when the screen may be out of date: no new payment until refreshed
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const savingRef = useRef(false);

  // Loads the bill and its balance again. Returns the new balance, or null if it failed.
  async function refresh() {
    try {
      const data = await loadBill(saleId);
      setBill(data.bill);
      setBalance(data.balance);
      setLoadError("");
      setNeedsRefresh(false);
      return data.balance;
    } catch (err) {
      setLoadError(err.message);
      return null;
    }
  }

  useEffect(() => {
    let active = true;
    loadBill(saleId)
      .then((data) => {
        if (active) {
          setBill(data.bill);
          setBalance(data.balance);
        }
      })
      .catch((err) => {
        if (active) setLoadError(err.message);
      });
    return () => {
      active = false;
    };
  }, [saleId]);

  async function handlePayment() {
    if (savingRef.current || needsRefresh) return;
    setError("");
    setMessage("");
    const value = Number(amount);
    if (!(value > 0)) {
      setError("Enter an amount more than 0.");
      return;
    }
    const question = `Record ${money.format(value)} by ${getPaymentMethodLabel(method)} for ${bill.invoice_number}? A payment cannot be edited or deleted.`;
    if (!window.confirm(question)) return;

    savingRef.current = true;
    setSaving(true);
    try {
      await recordPayment({
        saleId,
        method,
        amount,
        reference,
        balanceDue: balance.balance_due, // the balance after returns and refunds
      });
      setAmount("");
      setReference("");
      onChanged();
      // The balance in recordPayment's answer ignores returns, so read it again.
      const fresh = await refresh();
      if (fresh) {
        setMessage(
          `Payment recorded. Balance due: ${money.format(fresh.balance_due)}.`,
        );
      } else {
        setMessage("Payment recorded, but the screen could not refresh.");
        setNeedsRefresh(true);
      }
    } catch (err) {
      if (!err.validationErrors && !err.original?.code) {
        // The payment result is uncertain. Do not allow the same
        // entered amount and reference to be submitted again.
        setAmount("");
        setReference("");
        setNeedsRefresh(true);
        setError(
          `${err.message} Check the payment history after refreshing the bill before recording another payment.`,
        );
        onChanged();
      } else {
        setError(err.message);
        if (!err.validationErrors && !(await refresh())) {
          setNeedsRefresh(true);
        }
      }
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  const back = (
    <button
      type="button"
      className="back-link"
      onClick={onBack}
      disabled={saving}
    >
      &larr; Back to sales history
    </button>
  );

  if (!bill || !balance) {
    return (
      <>
        {back}
        {loadError ? (
          <div className="state-card">
            <div className="alert alert-error" role="alert">
              {loadError}
            </div>
            <button type="button" className="btn btn-outline" onClick={refresh}>
              Try again
            </button>
          </div>
        ) : (
          <div className="state-card" role="status">
            <span className="spinner spinner-dark" />
            <p>Loading bill...</p>
          </div>
        )}
      </>
    );
  }

  return (
    <>
      {back}
      <div className="page-header page-header-row">
        <div>
          <h1>{bill.invoice_number}</h1>
          <p>
            <StatusBadge
              status={balance.adjusted_status}
              label={statusLabel(balance.adjusted_status)}
            />{" "}
            Balance due: {money.format(balance.balance_due)}
          </p>
        </div>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => window.print()}
        >
          Print Bill
        </button>
      </div>

      {message && (
        <div className="alert alert-success" role="status">
          {message}
        </div>
      )}
      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}
      {loadError && (
        <div className="alert alert-error" role="alert">
          {loadError}
        </div>
      )}

      <div style={{ display: "grid", gap: 20 }}>
        <div className="form-card" style={{ display: "grid", gap: 8 }}>
          <h3>Current position</h3>
          {[
            ["Original bill total", money.format(balance.total_amount)],
            [
              "Returns on this bill",
              `- ${money.format(balance.returned_total)}`,
            ],
            ["Bill total after returns", money.format(balance.net_total)],
            ["Paid by the customer", money.format(balance.amount_paid)],
            ["Refunds given", money.format(balance.refunded_total)],
          ].map(([label, value]) => (
            <div
              key={label}
              style={{
                display: "flex",
                justifyContent: "space-between",
                gap: 12,
              }}
            >
              <span className="section-note">{label}</span>
              <span>{value}</span>
            </div>
          ))}
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              gap: 12,
            }}
          >
            <strong>Balance due from customer</strong>
            <strong>{money.format(balance.balance_due)}</strong>
          </div>
          {balance.refund_due > 0 && (
            <p className="section-note">
              The shop owes the customer {money.format(balance.refund_due)}.
              Record the refund on the <Link to="/returns">Returns page</Link>.
            </p>
          )}
          {balance.returned_total > 0 && (
            <p className="section-note">
              The invoice below is the original bill. Its paid and balance lines
              do not include the returns above.
            </p>
          )}
        </div>

        <div className="form-card">
          <style>{INVOICE_CSS}</style>
          <div className="table-scroll">
            <Invoice bill={bill} />
          </div>
        </div>
        {createPortal(
          <div className="invoice-print-root">
            <Invoice bill={bill} />
          </div>,
          document.body,
        )}

        <div className="form-card" style={{ display: "grid", gap: 16 }}>
          <h3>Payment history</h3>
          {bill.payments.length === 0 ? (
            <p className="section-note">No payments recorded yet.</p>
          ) : (
            <div className="table-card">
              <div className="table-scroll">
                <table className="data-table products-table">
                  <thead>
                    <tr>
                      <th>Received</th>
                      <th>Method</th>
                      <th>Reference</th>
                      <th>By</th>
                      <th className="num">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {bill.payments.map((payment) => (
                      <tr key={payment.id}>
                        <td data-label="Received">
                          {dateTime.format(new Date(payment.received_at))}
                        </td>
                        <td data-label="Method">
                          {getPaymentMethodLabel(payment.method)}
                        </td>
                        <td data-label="Reference">
                          {payment.reference || "-"}
                        </td>
                        <td data-label="By">
                          {payment.created_by_name || "-"}
                        </td>
                        <td data-label="Amount" className="num">
                          {money.format(payment.amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {(balance.balance_due > 0 || needsRefresh) && (
          <div className="form-card" style={{ display: "grid", gap: 16 }}>
            <h3>Record a payment</h3>
            {needsRefresh ? (
              <>
                <p className="section-note">
                  Refresh the bill and check the payment history before entering
                  this payment again.
                </p>
                <div>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={refresh}
                  >
                    Refresh bill
                  </button>
                </div>
              </>
            ) : (
              <>
                <p className="section-note">
                  Record a payment only after you have received the money.
                </p>
                <div className="form-grid">
                  <div className="field">
                    <label htmlFor="pay-method">Method</label>
                    <select
                      id="pay-method"
                      className="cell-input"
                      value={method}
                      disabled={saving}
                      onChange={(e) => setMethod(e.target.value)}
                    >
                      {PAYMENT_METHODS.map((value) => (
                        <option key={value} value={value}>
                          {getPaymentMethodLabel(value)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="pay-amount">Amount (₹)</label>
                    <input
                      id="pay-amount"
                      type="number"
                      min="0"
                      step="0.01"
                      value={amount}
                      disabled={saving}
                      onChange={(e) => setAmount(e.target.value)}
                    />
                    <button
                      type="button"
                      className="link-button"
                      style={{ justifySelf: "start" }}
                      disabled={saving}
                      onClick={() => setAmount(balance.balance_due.toFixed(2))}
                    >
                      Use full balance
                    </button>
                  </div>
                  <div className="field field-wide">
                    <label htmlFor="pay-reference">Reference (optional)</label>
                    <input
                      id="pay-reference"
                      maxLength={100}
                      placeholder="UPI transaction ID, card last 4 digits"
                      value={reference}
                      disabled={saving}
                      onChange={(e) => setReference(e.target.value)}
                    />
                  </div>
                </div>
                <div>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={saving}
                    onClick={handlePayment}
                  >
                    {saving ? "Saving..." : "Record payment"}
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </>
  );
}

/* ---------------------------------------------------------------------
   The list
   --------------------------------------------------------------------- */

export default function Sales() {
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const [searchText, setSearchText] = useState("");
  const [reloadCount, setReloadCount] = useState(0);
  const [result, setResult] = useState({ key: "", data: null, error: "" });
  const [selectedId, setSelectedId] = useState(null);

  // Identifies the request on screen, so we know when it is still loading.
  const requestKey = JSON.stringify([filters, reloadCount]);
  const loading = result.key !== requestKey;

  useEffect(() => {
    let active = true; // ignores a slow answer for older filters
    loadSalesPage(filters)
      .then((data) => {
        if (active) setResult({ key: requestKey, data, error: "" });
      })
      .catch((err) => {
        if (active)
          setResult({ key: requestKey, data: null, error: err.message });
      });
    return () => {
      active = false;
    };
  }, [filters, requestKey]);

  // Search a moment after the person stops typing.
  useEffect(() => {
    const timer = setTimeout(() => {
      setFilters((current) =>
        current.search === searchText
          ? current
          : { ...current, search: searchText, page: 1 },
      );
    }, 350);
    return () => clearTimeout(timer);
  }, [searchText]);

  function updateFilter(changes) {
    setFilters((current) => ({ ...current, page: 1, ...changes }));
  }

  function clearFilters() {
    setSearchText("");
    setFilters(DEFAULT_FILTERS);
  }

  const reload = () => setReloadCount((count) => count + 1);

  if (selectedId) {
    return (
      <SaleDetail
        key={selectedId}
        saleId={selectedId}
        onBack={() => setSelectedId(null)}
        onChanged={reload}
      />
    );
  }

  const data = result.data;
  const filtered =
    searchText ||
    filters.status !== "all" ||
    filters.fromDate ||
    filters.toDate;

  return (
    <>
      <div className="page-header page-header-row">
        <div>
          <h1>Sales History</h1>
          <p>Past bills and payments.</p>
        </div>
        <button
          type="button"
          className="btn btn-outline"
          onClick={reload}
          disabled={loading}
        >
          Refresh
        </button>
      </div>

      <div className="toolbar">
        <div className="search-box">
          <input
            type="search"
            aria-label="Search by invoice number, customer name or phone"
            placeholder="Invoice no, customer or phone"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
          />
        </div>
        <div className="segmented" role="group" aria-label="Payment status">
          {STATUS_TABS.map((tab) => (
            <button
              key={tab.value}
              type="button"
              className={`segment ${filters.status === tab.value ? "segment-active" : ""}`}
              aria-pressed={filters.status === tab.value}
              onClick={() => updateFilter({ status: tab.value })}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="quick-add" style={{ marginBottom: 16 }}>
        <div className="field" style={{ flex: "1 1 160px" }}>
          <label htmlFor="sales-from">From date</label>
          <input
            id="sales-from"
            type="date"
            value={filters.fromDate}
            onChange={(e) => updateFilter({ fromDate: e.target.value })}
          />
        </div>
        <div className="field" style={{ flex: "1 1 160px" }}>
          <label htmlFor="sales-to">To date</label>
          <input
            id="sales-to"
            type="date"
            value={filters.toDate}
            onChange={(e) => updateFilter({ toDate: e.target.value })}
          />
        </div>
        {filtered && (
          <button type="button" className="link-button" onClick={clearFilters}>
            Clear filters
          </button>
        )}
      </div>

      {loading ? (
        <div className="state-card" role="status">
          <span className="spinner spinner-dark" />
          <p>Loading sales...</p>
        </div>
      ) : result.error ? (
        <div className="state-card">
          <div className="alert alert-error" role="alert">
            {result.error}
          </div>
          <button type="button" className="btn btn-outline" onClick={reload}>
            Try again
          </button>
        </div>
      ) : data.rows.length === 0 ? (
        <div className="state-card">
          <h2>No bills found</h2>
          <p>
            {filtered
              ? "Nothing matches these filters."
              : "Saved bills will appear here."}
          </p>
          {filters.page > 1 && (
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => updateFilter({})}
            >
              Go to first page
            </button>
          )}
        </div>
      ) : (
        <>
          <p className="result-count">
            {data.total} {data.total === 1 ? "bill" : "bills"} &middot; page{" "}
            {data.page} of {data.totalPages}
          </p>
          {data.capped && (
            <p className="section-note">
              Only the latest {FILTERED_MAX_BILLS} bills in these dates were
              checked. Choose shorter dates to see older ones.
            </p>
          )}
          <div className="table-card">
            <div className="table-scroll">
              <table className="data-table products-table">
                <thead>
                  <tr>
                    <th>Invoice</th>
                    <th>Date</th>
                    <th>Customer</th>
                    <th className="num">Total</th>
                    <th className="num">Returned</th>
                    <th className="num">Paid</th>
                    <th className="num">Balance</th>
                    <th>Status</th>
                    <th>
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((sale) => (
                    <tr key={sale.id}>
                      <td data-label="Invoice">
                        <span className="mono">{sale.invoice_number}</span>
                      </td>
                      <td data-label="Date">{showDate(sale.invoice_date)}</td>
                      <td data-label="Customer">
                        <div className="cell-title">
                          {sale.customer_name || "Walk-in customer"}
                        </div>
                        {sale.customer_phone && (
                          <div className="cell-sub">{sale.customer_phone}</div>
                        )}
                      </td>
                      <td data-label="Total" className="num">
                        {money.format(sale.total_amount)}
                      </td>
                      <td data-label="Returned" className="num">
                        {sale.returned_total > 0
                          ? money.format(sale.returned_total)
                          : "-"}
                      </td>
                      <td data-label="Paid" className="num">
                        {money.format(sale.amount_paid)}
                        {sale.refunded_total > 0 && (
                          <div className="cell-sub">
                            Refunded {money.format(sale.refunded_total)}
                          </div>
                        )}
                      </td>
                      <td data-label="Balance" className="num">
                        {money.format(sale.balance_due)}
                        {sale.refund_due > 0 && (
                          <div className="cell-sub">
                            Refund due {money.format(sale.refund_due)}
                          </div>
                        )}
                      </td>
                      <td data-label="Status">
                        <StatusBadge
                          status={sale.status}
                          label={sale.status_label}
                        />
                      </td>
                      <td data-label="Actions" className="row-actions">
                        <button
                          type="button"
                          className="btn btn-outline btn-small"
                          onClick={() => setSelectedId(sale.id)}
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
          {data.totalPages > 1 && (
            <div
              className="form-actions"
              style={{ position: "static", borderTop: "none" }}
            >
              <button
                type="button"
                className="btn btn-outline btn-small"
                disabled={data.page <= 1}
                onClick={() => updateFilter({ page: data.page - 1 })}
              >
                &larr; Newer
              </button>
              <button
                type="button"
                className="btn btn-outline btn-small"
                disabled={data.page >= data.totalPages}
                onClick={() => updateFilter({ page: data.page + 1 })}
              >
                Older &rarr;
              </button>
            </div>
          )}
        </>
      )}
    </>
  );
}
