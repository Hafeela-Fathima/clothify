import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { supabase } from "../supabase";
import { useAuth } from "../context/AuthContext";
import { useLanguage } from "../context/LanguageContext";
import { effectivePrice, listProducts } from "../services/productService";
import {
  PAYMENT_METHODS,
  createSale,
  getPaymentMethodLabel,
  getSale,
  resetBillToken,
} from "../services/saleService";

/* =====================================================================
   Billing page (owner and cashier)
   Search items, build a cart, give discounts, take payments, save bill.
   The totals shown here are a PREVIEW. The database (create_sale) decides
   the real prices, GST, discount limit, stock and invoice number.
   The printed invoice uses only the saved bill loaded from the database.
   ===================================================================== */

const MAX_RESULTS = 30;
const EMPTY_CUSTOMER = {
  name: "",
  phone: "",
  gstin: "",
  stateCode: "",
  notes: "",
};

// On-screen names for payment methods. An unknown method keeps its original label.
const PAYMENT_METHOD_KEYS = {
  cash: "billing.method.cash",
  upi: "billing.method.upi",
  card: "billing.method.card",
};

const money = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
});
// All sums are done in paise (whole numbers) to avoid decimal errors.
const show = (paise) => money.format(paise / 100);

function toPaise(value) {
  if (String(value ?? "").trim() === "") return 0;
  return Math.round((Number(value) + Number.EPSILON) * 100);
}

// Same GST and discount steps as create_sale() in the database.
function calculateBill(lines, billDiscountPaise, settings) {
  const gst = settings?.gst_enabled === true;
  const inclusive = settings?.prices_include_gst === true;

  const rows = lines.map((line) => {
    const gross = line.pricePaise * line.qty;
    return { ...line, gross, base: gross - line.discountPaise };
  });
  const subtotal = rows.reduce((sum, r) => sum + r.gross, 0);
  const itemDiscount = rows.reduce((sum, r) => sum + r.discountPaise, 0);
  const baseTotal = rows.reduce((sum, r) => sum + r.base, 0);

  // Spread the bill discount over the items; the largest line takes the remainder.
  const shares = rows.map((r) =>
    baseTotal > 0 ? Math.round((billDiscountPaise * r.base) / baseTotal) : 0,
  );
  if (billDiscountPaise > 0 && rows.length > 0) {
    const remainder = billDiscountPaise - shares.reduce((a, b) => a + b, 0);
    let largest = 0;
    rows.forEach((r, i) => {
      if (r.base > rows[largest].base) largest = i;
    });
    shares[largest] += remainder;
  }

  let taxable = 0;
  let tax = 0;
  rows.forEach((r, i) => {
    const net = r.base - shares[i];
    const rate = gst ? Math.round(r.gstRate * 100) : 0; // 5% -> 500
    if (rate > 0 && inclusive) {
      const lineTaxable = Math.round((net * 10000) / (10000 + rate));
      taxable += lineTaxable;
      tax += net - lineTaxable;
    } else {
      taxable += net;
      tax += Math.round((net * rate) / 10000);
    }
  });

  const discountTotal = itemDiscount + billDiscountPaise;
  return {
    rows,
    gst,
    inclusive,
    subtotal,
    discountTotal,
    baseTotal,
    taxable,
    tax,
    total: taxable + tax,
    discountPercent: subtotal > 0 ? (discountTotal * 100) / subtotal : 0,
  };
}

// Styles for the invoice only. When printing, everything except the invoice is hidden.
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

export default function Billing() {
  const { isOwner } = useAuth();
  const { t } = useLanguage();

  const [products, setProducts] = useState([]);
  const [settings, setSettings] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  const [search, setSearch] = useState("");
  const [cart, setCart] = useState([]); // [{ variantId, quantity, discount }]
  const [billDiscount, setBillDiscount] = useState("");
  const [customer, setCustomer] = useState(EMPTY_CUSTOMER);
  const [payments, setPayments] = useState([]); // [{ key, method, amount, reference }]

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [savedBill, setSavedBill] = useState(null); // result of createSale()
  const [invoice, setInvoice] = useState(null); // full saved bill from getSale()
  const [invoiceError, setInvoiceError] = useState("");
  // true when we do not know if the bill was saved: only an identical retry is allowed
  const [retryOnly, setRetryOnly] = useState(false);

  const savingRef = useRef(false);
  const pendingRef = useRef(null);
  const paymentKey = useRef(0);
  const invoiceIdRef = useRef(null); // ignores a slow answer for an older bill
  const savedRef = useRef(null);

  /* ---------- Loading ---------- */

  const load = useCallback(async () => {
    try {
      const [productList, settingsResult] = await Promise.all([
        listProducts(),
        supabase
          .from("shop_settings")
          .select(
            "gst_enabled, prices_include_gst, state_code, gstin, cashier_max_discount_percent",
          )
          .eq("id", 1)
          .maybeSingle(),
      ]);
      if (settingsResult.error || !settingsResult.data) {
        console.error("[Billing] shop_settings", settingsResult.error);
        throw new Error("Could not load the shop settings. Please try again.");
      }
      setProducts(productList);
      setSettings(settingsResult.data);
      setLoadError("");
    } catch (error) {
      setLoadError(error.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  /* ---------- Saved invoice ---------- */

  async function loadInvoice(saleId) {
    invoiceIdRef.current = saleId;
    setInvoiceError("");
    try {
      const fullBill = await getSale(saleId);
      if (invoiceIdRef.current === saleId) setInvoice(fullBill);
    } catch (error) {
      if (invoiceIdRef.current === saleId) setInvoiceError(error.message);
    }
  }

  function closeInvoice() {
    invoiceIdRef.current = null;
    setSavedBill(null);
    setInvoice(null);
    setInvoiceError("");
  }

  // Bring the saved bill into view (the Save button is far down the page).
  useEffect(() => {
    savedRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [savedBill]);

  /* ---------- Items that can be sold ---------- */

  const items = useMemo(
    () =>
      products
        .filter((product) => product.is_active)
        .flatMap((product) =>
          product.variants
            .filter((variant) => variant.is_active)
            .map((variant) => ({
              variantId: variant.id,
              name: product.name,
              sku: variant.sku,
              detail: `${variant.size} / ${variant.colour}`,
              stock: variant.stock_qty,
              pricePaise: toPaise(effectivePrice(product, variant)),
              gstRate: product.gst_rate,
              haystack: [
                product.product_code,
                product.name,
                product.category,
                product.brand,
                variant.sku,
                variant.size,
                variant.colour,
              ]
                .join(" ")
                .toLowerCase(),
            })),
        ),
    [products],
  );

  const itemsById = useMemo(
    () => new Map(items.map((item) => [item.variantId, item])),
    [items],
  );

  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = words.length
    ? items.filter((item) =>
        words.every((word) => item.haystack.includes(word)),
      )
    : [];

  /* ---------- Cart and totals ---------- */

  const lines = cart.map((entry) => {
    const item = itemsById.get(entry.variantId);
    const qty = Number(entry.quantity);
    const discountPaise = toPaise(entry.discount);
    const pricePaise = item?.pricePaise ?? 0;

    let problem = "";
    if (!item) problem = t("billing.line.unavailable");
    else if (!Number.isInteger(qty) || qty < 1)
      problem = t("billing.line.quantity");
    else if (qty > item.stock)
      problem = t("billing.line.stock", { stock: item.stock });
    else if (!(discountPaise >= 0))
      problem = t("billing.line.discountNegative");
    else if (discountPaise > pricePaise * qty)
      problem = t("billing.line.discountTooBig");

    return {
      ...entry,
      item,
      problem,
      pricePaise,
      gstRate: item?.gstRate ?? 0,
      qty: Number.isInteger(qty) && qty > 0 ? qty : 0,
      discountPaise: discountPaise >= 0 ? discountPaise : 0,
    };
  });

  const rawBillDiscount = toPaise(billDiscount);
  const billDiscountPaise = rawBillDiscount >= 0 ? rawBillDiscount : 0;
  const bill = calculateBill(lines, billDiscountPaise, settings);

  const paid = payments.reduce((sum, p) => sum + (toPaise(p.amount) || 0), 0);
  const balance = bill.total - paid;
  const maxDiscount = Number(settings?.cashier_max_discount_percent ?? 0);
  const gstNotReady =
    bill.gst &&
    (!String(settings?.gstin).trim() || !String(settings?.state_code).trim());

  // The first reason the bill cannot be saved yet ('' when it is ready).
  function findProblem() {
    if (gstNotReady) return t("billing.problem.gstNotReady");
    if (lines.length === 0) return t("billing.problem.noItems");
    if (lines.some((line) => line.problem))
      return t("billing.problem.fixItems");
    if (!(rawBillDiscount >= 0)) return t("billing.problem.discountNegative");
    if (billDiscountPaise > bill.baseTotal)
      return t("billing.problem.discountTooBig");
    if (!isOwner && bill.discountPercent > maxDiscount + 1e-9) {
      return t("billing.problem.discountLimit", {
        max: maxDiscount,
        percent: bill.discountPercent.toFixed(2),
      });
    }
    if (payments.some((p) => !(toPaise(p.amount) > 0))) {
      return t("billing.problem.paymentAmount");
    }
    if (balance < 0) return t("billing.problem.overpaid");
    if (balance > 0 && !customer.name.trim() && !customer.phone.trim()) {
      return t("billing.problem.customerNeeded");
    }
    return "";
  }

  const problem = findProblem();

  /* ---------- Actions ---------- */

  function addItem(item) {
    if (item.stock < 1) return;
    setSaveError("");
    setCart((current) => {
      const found = current.find((entry) => entry.variantId === item.variantId);
      if (!found)
        return [
          ...current,
          { variantId: item.variantId, quantity: "1", discount: "" },
        ];
      return current.map((entry) =>
        entry === found
          ? {
              ...entry,
              quantity: String(
                Math.min(item.stock, (Number(entry.quantity) || 0) + 1),
              ),
            }
          : entry,
      );
    });
    setSearch("");
  }

  // Enter adds the exact SKU (works with a barcode scanner) or the only match.
  function handleSearchKey(event) {
    if (event.key !== "Enter") return;
    event.preventDefault();
    const code = search.trim().toUpperCase();
    const item =
      items.find((i) => i.sku === code) ??
      (matches.length === 1 ? matches[0] : null);
    if (item) addItem(item);
  }

  function updateLine(variantId, field, value) {
    setCart((current) =>
      current.map((entry) =>
        entry.variantId === variantId ? { ...entry, [field]: value } : entry,
      ),
    );
  }

  function removeLine(variantId) {
    setCart((current) =>
      current.filter((entry) => entry.variantId !== variantId),
    );
  }

  function updateCustomer(field, value) {
    setCustomer((current) => ({ ...current, [field]: value }));
  }

  function addPayment() {
    paymentKey.current += 1;
    const amount = balance > 0 ? (balance / 100).toFixed(2) : "";
    setPayments((current) => [
      ...current,
      { key: paymentKey.current, method: "cash", amount, reference: "" },
    ]);
  }

  function updatePayment(key, field, value) {
    setPayments((current) =>
      current.map((p) => (p.key === key ? { ...p, [field]: value } : p)),
    );
  }

  function clearForm() {
    setSearch("");
    setCart([]);
    setBillDiscount("");
    setCustomer(EMPTY_CUSTOMER);
    setPayments([]);
    setSaveError("");
    setRetryOnly(false);
    pendingRef.current = null;
  }

  function handleClear() {
    const question = retryOnly
      ? t("billing.clearConfirmRetry")
      : t("billing.clearConfirm");
    if (!window.confirm(question)) return;
    resetBillToken();
    clearForm();
    closeInvoice();
  }

  async function handleSave() {
    if (savingRef.current) return;
    if (!retryOnly) {
      if (problem) {
        setSaveError(problem);
        return;
      }
      pendingRef.current = {
        items: lines.map((line) => ({
          variantId: line.variantId,
          quantity: line.qty,
          discountAmount: line.discountPaise / 100,
        })),
        payments: payments.map(({ method, amount, reference }) => ({
          method,
          amount,
          reference,
        })),
        billDiscount: billDiscountPaise / 100,
        customerName: customer.name,
        customerPhone: customer.phone,
        customerGstin: bill.gst ? customer.gstin : "",
        customerStateCode: bill.gst ? customer.stateCode : "",
        notes: customer.notes,
      };
    }

    savingRef.current = true;
    setSaving(true);
    setSaveError("");
    closeInvoice();
    try {
      const sale = await createSale(pendingRef.current);
      // An "already saved" answer to a brand new bill comes from an older
      // attempt, so keep what is on screen for the cashier to compare.
      const oldBill = sale.duplicate && !retryOnly;
      setSavedBill({ ...sale, oldBill });
      if (!oldBill) clearForm();
      // loadInvoice() handles its own errors: the bill is already saved.
      await Promise.all([loadInvoice(sale.sale_id), load()]);
    } catch (error) {
      setSaveError(error.message);
      // No database error code means we never got a clear answer.
      const unknown = !error.validationErrors && !error.original?.code;
      setRetryOnly(unknown);
      if (!unknown) await load(); // prices or stock may have changed
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  /* ---------- Screen ---------- */

  const header = (
    <div className="page-header">
      <h1>{t("nav.billing")}</h1>
      <p>{t("billing.subtitle")}</p>
    </div>
  );

  if (loading) {
    return (
      <>
        {header}
        <div className="state-card" role="status">
          <span className="spinner spinner-dark" />
          <p>Loading billing...</p>
        </div>
      </>
    );
  }

  if (!settings) {
    return (
      <>
        {header}
        <div className="state-card">
          <div className="alert alert-error" role="alert">
            {loadError}
          </div>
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
      </>
    );
  }

  const locked = saving || retryOnly;

  return (
    <>
      {header}

      {loadError && (
        <div className="alert alert-error" role="alert">
          {loadError}
        </div>
      )}
      {gstNotReady && (
        <div className="alert alert-error" role="alert">
          {t("billing.gstNotReadyAlert")}
        </div>
      )}

      {savedBill && (
        <div ref={savedRef}>
          <div
            className={`alert ${savedBill.oldBill ? "alert-error" : "alert-success"}`}
            role="status"
          >
            {savedBill.oldBill && (
              <p>
                <strong>{t("billing.oldBill.title")}</strong>{" "}
                {t("billing.oldBill.text")}
              </p>
            )}
            <p>
              <strong>{savedBill.invoice_number}</strong> ·{" "}
              {t("billing.totalLabel")} {money.format(savedBill.total_amount)} ·{" "}
              {t("billing.paid")} {money.format(savedBill.amount_paid)} ·{" "}
              {t("billing.balance")} {money.format(savedBill.balance_due)} ·{" "}
              {savedBill.payment_status_label}
            </p>
          </div>

          <div
            className="form-card"
            style={{ display: "grid", gap: 16, marginBottom: 24 }}
          >
            {invoice && (
              <>
                <style>{INVOICE_CSS}</style>
                <div className="table-scroll">
                  <Invoice bill={invoice} />
                </div>
                {createPortal(
                  <div className="invoice-print-root">
                    <Invoice bill={invoice} />
                  </div>,
                  document.body,
                )}
              </>
            )}
            {!invoice && !invoiceError && (
              <p className="section-note">{t("billing.loadingInvoice")}</p>
            )}
            {invoiceError && (
              <div className="alert alert-error" role="alert">
                {t("billing.invoiceLoadFailed")} {invoiceError}
              </div>
            )}
            <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
              {invoice && (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => window.print()}
                >
                  {t("billing.btn.printBill")}
                </button>
              )}
              {invoiceError && (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => loadInvoice(savedBill.sale_id)}
                >
                  Load invoice again
                </button>
              )}
              <button
                type="button"
                className="btn btn-outline"
                onClick={closeInvoice}
              >
                Close invoice
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="form-card" style={{ display: "grid", gap: 24 }}>
        <fieldset
          disabled={locked}
          style={{
            display: "grid",
            gap: 24,
            border: 0,
            padding: 0,
            margin: 0,
            minWidth: 0,
          }}
        >
          <section className="form-section">
            <h3>{t("billing.addItems")}</h3>
            <div className="field">
              <label htmlFor="bill-search">{t("billing.searchLabel")}</label>
              <input
                id="bill-search"
                type="search"
                autoComplete="off"
                autoFocus
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={handleSearchKey}
              />
            </div>

            {words.length > 0 && matches.length === 0 && (
              <p className="section-note">{t("billing.noMatches")}</p>
            )}
            {matches.length > 0 && (
              <div className="table-card">
                <div className="table-scroll">
                  <table className="data-table products-table">
                    <thead>
                      <tr>
                        <th>{t("billing.col.product")}</th>
                        <th>{t("billing.col.sizeColour")}</th>
                        <th className="num">{t("billing.col.price")}</th>
                        <th className="num">{t("billing.col.stock")}</th>
                        <th>
                          <span className="sr-only">Actions</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {matches.slice(0, MAX_RESULTS).map((item) => (
                        <tr key={item.variantId}>
                          <td data-label={t("billing.col.product")}>
                            <div className="cell-title">{item.name}</div>
                            <div className="cell-sub mono">{item.sku}</div>
                          </td>
                          <td data-label={t("billing.col.sizeColour")}>
                            {item.detail}
                          </td>
                          <td
                            data-label={t("billing.col.price")}
                            className="num"
                          >
                            {show(item.pricePaise)}
                          </td>
                          <td
                            data-label={t("billing.col.stock")}
                            className="num"
                          >
                            {item.stock}
                          </td>
                          <td data-label="Actions" className="row-actions">
                            <button
                              type="button"
                              className="btn btn-outline btn-small"
                              disabled={item.stock < 1}
                              onClick={() => addItem(item)}
                            >
                              {item.stock < 1
                                ? t("billing.btn.outOfStock")
                                : t("billing.btn.add")}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
            {matches.length > MAX_RESULTS && (
              <p className="section-note">
                {t("billing.showing", {
                  shown: MAX_RESULTS,
                  total: matches.length,
                })}
              </p>
            )}
          </section>

          <section className="form-section">
            <h3>{t("billing.billItems")}</h3>
            {lines.length === 0 ? (
              <p className="section-note">{t("billing.noItemsYet")}</p>
            ) : (
              <div className="table-card">
                <div className="table-scroll">
                  <table className="data-table products-table">
                    <thead>
                      <tr>
                        <th>{t("billing.col.product")}</th>
                        <th className="num">{t("billing.col.price")}</th>
                        <th>{t("billing.col.quantity")}</th>
                        <th>{t("billing.col.discountRupees")}</th>
                        <th className="num">{t("billing.col.amount")}</th>
                        <th>
                          <span className="sr-only">Actions</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {bill.rows.map((line) => (
                        <tr key={line.variantId}>
                          <td data-label={t("billing.col.product")}>
                            <div className="cell-title">
                              {line.item?.name ??
                                t("billing.line.unavailableName")}
                            </div>
                            {line.item && (
                              <div className="cell-sub">
                                <span className="mono">{line.item.sku}</span> ·{" "}
                                {line.item.detail}
                              </div>
                            )}
                            {line.problem && (
                              <span className="hint hint-error">
                                {line.problem}
                              </span>
                            )}
                          </td>
                          <td
                            data-label={t("billing.col.price")}
                            className="num"
                          >
                            {show(line.pricePaise)}
                          </td>
                          <td data-label={t("billing.col.quantity")}>
                            <input
                              className="cell-input cell-small"
                              type="number"
                              min="1"
                              step="1"
                              aria-label="Quantity"
                              value={line.quantity}
                              onChange={(e) =>
                                updateLine(
                                  line.variantId,
                                  "quantity",
                                  e.target.value,
                                )
                              }
                            />
                          </td>
                          <td data-label={t("billing.col.discount")}>
                            <input
                              className="cell-input cell-small"
                              type="number"
                              min="0"
                              step="0.01"
                              aria-label="Item discount in rupees"
                              value={line.discount}
                              onChange={(e) =>
                                updateLine(
                                  line.variantId,
                                  "discount",
                                  e.target.value,
                                )
                              }
                            />
                          </td>
                          <td
                            data-label={t("billing.col.amount")}
                            className="num"
                          >
                            {show(line.base)}
                          </td>
                          <td data-label="Actions" className="row-actions">
                            <button
                              type="button"
                              className="btn btn-outline btn-small"
                              onClick={() => removeLine(line.variantId)}
                            >
                              {t("billing.btn.remove")}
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

          <section className="form-section">
            <h3>{t("billing.customer")}</h3>
            <p className="section-note">{t("billing.customerNote")}</p>
            <p className="section-note">{t("billing.customerEnglishNote")}</p>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="cust-name">{t("billing.name")}</label>
                <input
                  id="cust-name"
                  maxLength={100}
                  value={customer.name}
                  onChange={(e) => updateCustomer("name", e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="cust-phone">{t("billing.phone")}</label>
                <input
                  id="cust-phone"
                  type="tel"
                  maxLength={20}
                  value={customer.phone}
                  onChange={(e) => updateCustomer("phone", e.target.value)}
                />
              </div>
              {bill.gst && (
                <>
                  <div className="field">
                    <label htmlFor="cust-gstin">
                      {t("billing.customerGstin")}
                    </label>
                    <input
                      id="cust-gstin"
                      maxLength={15}
                      value={customer.gstin}
                      onChange={(e) =>
                        updateCustomer("gstin", e.target.value.toUpperCase())
                      }
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="cust-state">
                      {t("billing.stateCodeOptional")}
                    </label>
                    <input
                      id="cust-state"
                      inputMode="numeric"
                      maxLength={2}
                      placeholder={settings.state_code}
                      value={customer.stateCode}
                      onChange={(e) =>
                        updateCustomer("stateCode", e.target.value)
                      }
                    />
                  </div>
                </>
              )}
              <div className="field field-wide">
                <label htmlFor="bill-notes">{t("billing.notesOptional")}</label>
                <textarea
                  id="bill-notes"
                  rows={2}
                  maxLength={500}
                  value={customer.notes}
                  onChange={(e) => updateCustomer("notes", e.target.value)}
                />
              </div>
            </div>
          </section>

          <section className="form-section">
            <h3>{t("billing.discountPayment")}</h3>
            <div className="field">
              <label htmlFor="bill-discount">{t("billing.billDiscount")}</label>
              <input
                id="bill-discount"
                type="number"
                min="0"
                step="0.01"
                value={billDiscount}
                onChange={(e) => setBillDiscount(e.target.value)}
              />
              {!isOwner && (
                <span className="hint">
                  {t("billing.discountLimitHint", { max: maxDiscount })}
                </span>
              )}
            </div>

            {payments.map((payment) => (
              <div className="form-grid" key={payment.key}>
                <div className="field">
                  <label htmlFor={`method-${payment.key}`}>
                    {t("billing.methodLabel")}
                  </label>
                  <select
                    id={`method-${payment.key}`}
                    className="cell-input"
                    value={payment.method}
                    onChange={(e) =>
                      updatePayment(payment.key, "method", e.target.value)
                    }
                  >
                    {PAYMENT_METHODS.map((method) => (
                      <option key={method} value={method}>
                        {PAYMENT_METHOD_KEYS[method]
                          ? t(PAYMENT_METHOD_KEYS[method])
                          : getPaymentMethodLabel(method)}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor={`amount-${payment.key}`}>
                    {t("billing.amountRupees")}
                  </label>
                  <input
                    id={`amount-${payment.key}`}
                    type="number"
                    min="0"
                    step="0.01"
                    value={payment.amount}
                    onChange={(e) =>
                      updatePayment(payment.key, "amount", e.target.value)
                    }
                  />
                </div>
                <div className="field field-wide">
                  <label htmlFor={`ref-${payment.key}`}>
                    {t("billing.reference")}
                  </label>
                  <input
                    id={`ref-${payment.key}`}
                    maxLength={100}
                    value={payment.reference}
                    onChange={(e) =>
                      updatePayment(payment.key, "reference", e.target.value)
                    }
                  />
                  <button
                    type="button"
                    className="link-button link-danger"
                    style={{ justifySelf: "start" }}
                    onClick={() =>
                      setPayments((current) =>
                        current.filter((p) => p.key !== payment.key),
                      )
                    }
                  >
                    {t("billing.btn.removePayment")}
                  </button>
                </div>
              </div>
            ))}

            <div>
              <button
                type="button"
                className="btn btn-outline btn-small"
                disabled={payments.length >= 10}
                onClick={addPayment}
              >
                {t("billing.btn.addPayment")}
              </button>
              <span className="hint">{t("billing.addPaymentHint")}</span>
            </div>
          </section>
        </fieldset>

        <div aria-live="polite" style={{ display: "grid", gap: 6 }}>
          <div>
            {t("billing.subtotal")}: {show(bill.subtotal)}
          </div>
          <div>
            {t("billing.discount")}: {show(bill.discountTotal)}
          </div>
          {bill.gst && (
            <>
              <div>
                {t("billing.taxable")}: {show(bill.taxable)}
              </div>
              <div>
                GST{bill.inclusive ? ` ${t("billing.gstIncluded")}` : ""}:{" "}
                {show(bill.tax)}
              </div>
            </>
          )}
          <h2>
            {t("billing.totalLabel")}: {show(bill.total)}
          </h2>
          <div>
            {t("billing.paidNow")}: {show(paid)}
          </div>
          <div>
            {t("billing.balance")}: {show(balance)}
          </div>
          {lines.length > 0 && problem && !retryOnly && (
            <span className="hint hint-error">{problem}</span>
          )}
        </div>

        {saveError && (
          <div className="alert alert-error" role="alert">
            {saveError}
          </div>
        )}

        <div className="form-actions">
          <button
            type="button"
            className="btn btn-outline"
            disabled={saving}
            onClick={handleClear}
          >
            {t("billing.btn.clearBill")}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={saving || (!retryOnly && Boolean(problem))}
            onClick={handleSave}
          >
            {saving
              ? t("billing.btn.saving")
              : retryOnly
                ? t("billing.btn.retrySave")
                : t("billing.btn.saveBill")}
          </button>
        </div>
      </div>
    </>
  );
}
