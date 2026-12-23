import { useRef, useState } from "react";
import { supabase } from "../supabase";
import {
  PAYMENT_METHODS,
  PAYMENT_METHOD_LABELS,
} from "../services/saleService";
import {
  createExchange,
  resetExchangeToken,
  findSaleForExchange,
} from "../services/returnService";

const num = (value) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

const cents = (value) => Math.round(num(value) * 100);

const money = (value) =>
  `₹${(num(value) / 100).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

function returnCents(line, before, qty) {
  if (!line || !num(line.quantity)) return 0;

  return ["taxable_amount", "cgst_amount", "sgst_amount", "igst_amount"].reduce(
    (sum, key) => {
      const whole = cents(line[key]);

      return (
        sum +
        Math.round((whole * (before + qty)) / line.quantity) -
        Math.round((whole * before) / line.quantity)
      );
    },
    0,
  );
}

function Choice({ options, value, onChange }) {
  return (
    <div className="segmented">
      {options.map(([key, label]) => (
        <button
          key={key}
          type="button"
          className={value === key ? "segment segment-active" : "segment"}
          onClick={() => onChange(key)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export default function ExchangePanel({ onSaved }) {
  const [invoice, setInvoice] = useState("");
  const [bill, setBill] = useState(null);
  const [back, setBack] = useState({});

  const [term, setTerm] = useState("");
  const [found, setFound] = useState([]);

  const [cart, setCart] = useState([]);

  const [reason, setReason] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [phone, setPhone] = useState("");

  const [payMethod, setPayMethod] = useState("cash");
  const [action, setAction] = useState("cash_refund");
  const [refundMethod, setRefundMethod] = useState("cash");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [uncertain, setUncertain] = useState(false);

  const running = useRef(false);

  async function run(task) {
    if (running.current) return;

    running.current = true;
    setBusy(true);
    setError("");

    try {
      await task();
    } catch (e) {
      setError(e.message || "Something went wrong. Please try again.");
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  function reset() {
    if (bill) resetExchangeToken(bill.sale.id);

    setBill(null);
    setInvoice("");
    setBack({});
    setCart([]);
    setFound([]);
    setTerm("");

    setReason("");
    setCustomerName("");
    setPhone("");

    setError("");
    setUncertain(false);
    setPayMethod("cash");
    setAction("cash_refund");
    setRefundMethod("cash");
  }

  async function findBill() {
    await run(async () => {
      const wanted = invoice.trim();

      if (!wanted) {
        throw new Error("Enter the original invoice number.");
      }

      const [billData, settings] = await Promise.all([
        findSaleForExchange(wanted),
        supabase
          .from("shop_settings")
          .select("gst_enabled, prices_include_gst")
          .eq("id", 1)
          .single(),
      ]);

      if (settings.error) {
        throw new Error("Could not load shop GST settings.");
      }

      setBill({
        ...billData,
        settings: settings.data,
      });

      setCustomerName(billData.sale.customer_name || "");
      setPhone("");
      setBack({});
      setCart([]);
      setDone("");
    });
  }

  async function searchProducts() {
    await run(async () => {
      const q = term.replace(/[,()%*\\"]/g, " ").trim();

      if (!q) {
        throw new Error("Enter a product name or SKU.");
      }

      const products = await supabase
        .from("products")
        .select("id")
        .eq("is_active", true)
        .ilike("name", `%${q}%`)
        .limit(30);

      if (products.error) {
        throw new Error("Could not search products.");
      }

      const searchConditions = [`sku.ilike.*${q}*`];

      if (products.data.length) {
        searchConditions.push(
          `product_id.in.(${products.data
            .map((product) => product.id)
            .join(",")})`,
        );
      }

      const variants = await supabase
        .from("product_variants")
        .select(
          "id, sku, size, colour, selling_price, stock_qty, products!inner(id, name, base_price, gst_rate, is_active)",
        )
        .eq("is_active", true)
        .eq("products.is_active", true)
        .or(searchConditions.join(","))
        .limit(100);

      if (variants.error) {
        throw new Error("Could not load product variants.");
      }

      setFound(variants.data);

      if (!variants.data.length) {
        setError("No matching active products found.");
      }
    });
  }

  const priceOf = (variant) =>
    cents(variant.selling_price ?? variant.products.base_price);

  const productGroups = [
    ...new Map(
      found.map((variant) => [variant.products.id, variant.products]),
    ).values(),
  ];

  function addVariant(variant) {
    if (Number(variant.stock_qty) <= 0) {
      setError("This variant is out of stock.");
      return;
    }

    if (cart.some((item) => item.variant.id === variant.id)) {
      setError("This variant is already added.");
      return;
    }

    setError("");

    setCart((current) => [
      ...current,
      {
        variant,
        qty: 1,
      },
    ]);
  }

  function updateQuantity(variantId, value) {
    const quantity = Math.max(1, Math.floor(Number(value)) || 1);

    setCart((current) =>
      current.map((item) =>
        item.variant.id === variantId ? { ...item, qty: quantity } : item,
      ),
    );
  }

  function removeVariant(variantId) {
    setCart((current) =>
      current.filter((item) => item.variant.id !== variantId),
    );
  }

  // Return calculations
  const returning = (bill?.items ?? []).filter(
    (item) => back[item.sale_item_id]?.qty > 0,
  );

  const returnValue = returning.reduce(
    (sum, item) =>
      sum +
      returnCents(
        item,
        num(item.returned_quantity),
        back[item.sale_item_id].qty,
      ),
    0,
  );

  const owedBack = bill
    ? cents(bill.balance.net_paid) -
      (cents(bill.balance.net_total) - returnValue)
    : 0;

  const credit = Math.min(returnValue, Math.max(0, owedBack));

  // Replacement bill calculations
  const newTotal = cart.reduce((sum, { variant, qty }) => {
    const net = priceOf(variant) * qty;

    const addTax =
      bill.settings.gst_enabled && !bill.settings.prices_include_gst;

    const tax = addTax
      ? Math.round((net * num(variant.products.gst_rate)) / 100)
      : 0;

    return sum + net + tax;
  }, 0);

  const extra = Math.max(0, newTotal - credit);
  const left = Math.max(0, credit - newTotal);

  const customerPhone = phone.trim();
  const customerNameValue = customerName.trim();

  const needsCustomerDetails =
    bill &&
    cents(bill.balance.net_paid) < cents(bill.balance.net_total) &&
    !customerNameValue &&
    !customerPhone &&
    !bill.sale.has_customer_phone;

  const needsPhone =
    left > 0 &&
    action === "store_credit" &&
    !customerPhone &&
    !bill.sale.has_customer_phone;

  const ready =
    returning.length > 0 &&
    cart.length > 0 &&
    reason.trim().length > 0 &&
    !needsCustomerDetails &&
    !needsPhone;

  async function save() {
    await run(async () => {
      const summary = extra
        ? `Customer pays ${money(extra)} by ${PAYMENT_METHOD_LABELS[payMethod]}.`
        : left
          ? action === "store_credit"
            ? `Issue ${money(left)} as store credit.`
            : `Refund ${money(left)} by ${PAYMENT_METHOD_LABELS[refundMethod]}.`
          : "No additional payment or refund is required.";

      if (!uncertain && !window.confirm(`Save this exchange?\n\n${summary}`)) {
        return;
      }

      try {
        const result = await createExchange({
          saleId: bill.sale.id,

          returnItems: returning.map((item) => ({
            saleItemId: item.sale_item_id,
            quantity: back[item.sale_item_id].qty,
            restock: back[item.sale_item_id].restock,
          })),

          reason: reason.trim(),

          replacementItems: cart.map(({ variant, qty }) => ({
            variantId: variant.id,
            quantity: qty,
          })),

          replacementPayments: extra
            ? [
                {
                  method: payMethod,
                  amount: extra / 100,
                },
              ]
            : [],

          exchangeCredit: Math.min(credit, newTotal) / 100,

          remainderAction: left ? action : "cash_refund",

          remainderRefundMethod: refundMethod,

          customerName: customerNameValue,
          customerPhone,
          customerGstin: "",
          customerStateCode: "",
        });

        reset();

        setDone(
          result.duplicate
            ? "This exchange was already saved. Please check Exchange History."
            : "Exchange saved successfully. Check Exchange History for details.",
        );

        onSaved?.();
      } catch (e) {
        setUncertain(!e.validationErrors && !e.original?.code);
        throw e;
      }
    });
  }

  const summaryRows = [
    ["Returned item value", money(returnValue)],
    ["Amount adjusted against unpaid balance", money(returnValue - credit)],
    ["Exchange credit available", money(credit)],
    ["Replacement bill total", money(newTotal)],
    [
      extra ? "Customer needs to pay" : "Remaining customer balance",
      money(extra || left),
    ],
  ];

  return (
    <div className="ret-stack">
      {done && (
        <div className="alert alert-success" role="status">
          {done}
        </div>
      )}

      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}

      {!bill ? (
        <section className="ret-panel">
          <h2>Find Original Bill</h2>

          <div className="ret-search">
            <div className="search-box">
              <input
                value={invoice}
                onChange={(e) => setInvoice(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && findBill()}
                placeholder="Enter invoice number"
                aria-label="Invoice number"
              />
            </div>

            <button
              type="button"
              className="btn btn-primary"
              onClick={findBill}
              disabled={busy}
            >
              {busy ? "Searching..." : "Find Bill"}
            </button>
          </div>
        </section>
      ) : (
        <>
          <fieldset
            disabled={busy || uncertain}
            className="ret-stack"
            style={{
              border: 0,
              padding: 0,
              margin: 0,
              minWidth: 0,
            }}
          >
            {/* Original bill and returned items */}
            <section className="ret-panel">
              <div className="ret-panel-head">
                <h2>Items to Return</h2>

                <button
                  type="button"
                  className="btn btn-outline btn-small"
                  onClick={reset}
                >
                  Change Bill
                </button>
              </div>

              <p className="ret-note">
                Original Bill: {bill.sale.invoice_number}
              </p>

              {bill.items.map((item) => {
                const entry = back[item.sale_item_id] ?? {
                  qty: 0,
                  restock: true,
                };

                const setEntry = (change) =>
                  setBack((current) => ({
                    ...current,
                    [item.sale_item_id]: {
                      ...entry,
                      ...change,
                    },
                  }));

                return (
                  <div className="ret-row" key={item.sale_item_id}>
                    <div>
                      <strong>{item.product_name}</strong>
                      <div className="ret-note">
                        {item.size} · {item.colour}
                      </div>
                      <div className="ret-note">
                        Returnable: {item.returnable_quantity}
                      </div>
                    </div>

                    <div className="ret-qty">
                      <input
                        className="cell-input"
                        type="number"
                        min="0"
                        max={item.returnable_quantity}
                        value={entry.qty || ""}
                        placeholder="0"
                        aria-label={`Return quantity for ${item.product_name}`}
                        onChange={(e) =>
                          setEntry({
                            qty: Math.max(
                              0,
                              Math.min(
                                item.returnable_quantity,
                                Math.floor(Number(e.target.value)) || 0,
                              ),
                            ),
                          })
                        }
                      />

                      <label className="ret-check">
                        <input
                          type="checkbox"
                          checked={entry.restock}
                          onChange={(e) =>
                            setEntry({
                              restock: e.target.checked,
                            })
                          }
                        />
                        Restock
                      </label>
                    </div>
                  </div>
                );
              })}
            </section>

            {/* Replacement product search */}
            <section className="ret-panel">
              <h2>Choose Replacement Products</h2>

              <div className="ret-search">
                <div className="search-box">
                  <input
                    value={term}
                    onChange={(e) => setTerm(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && searchProducts()}
                    placeholder="Search product name or SKU"
                    aria-label="Search replacement products"
                  />
                </div>

                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={searchProducts}
                  disabled={busy}
                >
                  Search
                </button>
              </div>

              {found.length > 0 && (
                <p className="ret-note">
                  Choose the required size and colour below.
                </p>
              )}

              {productGroups.map((product) => {
                const variants = found.filter(
                  (variant) => variant.products.id === product.id,
                );

                return (
                  <div
                    key={product.id}
                    className="ret-product-group"
                    style={{
                      border: "1px solid rgba(128, 128, 128, 0.35)",
                      borderRadius: 10,
                      padding: 12,
                      marginTop: 12,
                    }}
                  >
                    <h3 style={{ margin: "0 0 10px" }}>{product.name}</h3>

                    <div className="ret-stack">
                      {variants.map((variant) => {
                        const added = cart.some(
                          (item) => item.variant.id === variant.id,
                        );

                        const outOfStock = Number(variant.stock_qty) <= 0;

                        return (
                          <div className="ret-row" key={variant.id}>
                            <div>
                              <strong>
                                {variant.size || "No size"}
                                {" · "}
                                {variant.colour || "No colour"}
                              </strong>

                              <div className="ret-note">
                                Price: {money(priceOf(variant))}
                              </div>

                              <div className="ret-note">
                                Available stock: {variant.stock_qty}
                              </div>
                            </div>

                            <button
                              type="button"
                              className={
                                added
                                  ? "btn btn-outline btn-small"
                                  : "btn btn-primary btn-small"
                              }
                              disabled={added || outOfStock}
                              onClick={() => addVariant(variant)}
                            >
                              {added
                                ? "Added"
                                : outOfStock
                                  ? "Out of Stock"
                                  : "Add"}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}

              {found.length === 0 && term.trim() && (
                <p className="ret-note">
                  Search for a product to see available options.
                </p>
              )}
            </section>

            {/* Selected replacement items */}
            <section className="ret-panel">
              <h2>Selected Replacement Items</h2>

              {cart.length === 0 ? (
                <p className="ret-note">No replacement products added yet.</p>
              ) : (
                cart.map(({ variant, qty }) => (
                  <div className="ret-row" key={variant.id}>
                    <div>
                      <strong>{variant.products.name}</strong>

                      <div className="ret-note">
                        {variant.size} · {variant.colour}
                      </div>

                      <div className="ret-note">
                        {money(priceOf(variant))} each
                      </div>
                    </div>

                    <div className="ret-qty">
                      <input
                        className="cell-input"
                        type="number"
                        min="1"
                        value={qty}
                        aria-label={`Quantity of ${variant.sku}`}
                        onChange={(e) =>
                          updateQuantity(variant.id, e.target.value)
                        }
                      />

                      <button
                        type="button"
                        className="link-button"
                        onClick={() => removeVariant(variant.id)}
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                ))
              )}
            </section>

            {/* Exchange summary */}
            <section className="ret-panel">
              <h2>Exchange Summary</h2>

              {summaryRows.map(([label, value]) => (
                <div
                  key={label}
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: "4px 16px",
                    padding: "12px 0",
                    borderBottom: "1px solid rgba(128, 128, 128, 0.35)",
                    color: "inherit",
                    opacity: 1,
                  }}
                >
                  <span style={{ color: "inherit", opacity: 1 }}>{label}</span>
                  <strong
                    style={{
                      whiteSpace: "nowrap",
                      color: "inherit",
                      opacity: 1,
                    }}
                  >
                    {value}
                  </strong>
                </div>
              ))}

              {extra > 0 && (
                <div className="ret-stack">
                  <h3>Customer Payment Method</h3>

                  <Choice
                    options={PAYMENT_METHODS.map((method) => [
                      method,
                      PAYMENT_METHOD_LABELS[method],
                    ])}
                    value={payMethod}
                    onChange={setPayMethod}
                  />
                </div>
              )}

              {left > 0 && (
                <div className="ret-stack">
                  <h3>Remaining Credit</h3>

                  <Choice
                    options={[
                      ["cash_refund", "Cash Refund"],
                      ["store_credit", "Store Credit"],
                    ]}
                    value={action}
                    onChange={setAction}
                  />

                  {action === "cash_refund" && (
                    <>
                      <p className="ret-note">Select refund method</p>

                      <Choice
                        options={PAYMENT_METHODS.map((method) => [
                          method,
                          PAYMENT_METHOD_LABELS[method],
                        ])}
                        value={refundMethod}
                        onChange={setRefundMethod}
                      />
                    </>
                  )}
                </div>
              )}

              {/* Customer details when required */}
              {needsCustomerDetails && (
                <div className="ret-stack">
                  <h3>Customer Details</h3>
                  <p className="ret-note">
                    This original bill is not fully paid. Enter the customer's
                    name or phone number.
                  </p>

                  <div className="field">
                    <label htmlFor="exchange-customer-name">
                      Customer Name
                    </label>

                    <input
                      id="exchange-customer-name"
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="Customer name"
                    />
                  </div>

                  <div className="field">
                    <label htmlFor="exchange-customer-phone">
                      Phone Number
                    </label>

                    <input
                      id="exchange-customer-phone"
                      value={phone}
                      maxLength={20}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="Customer phone number"
                    />
                  </div>
                </div>
              )}

              {needsPhone && (
                <div className="field">
                  <label htmlFor="exchange-credit-phone">
                    Customer Phone (required for store credit)
                  </label>

                  <input
                    id="exchange-credit-phone"
                    value={phone}
                    maxLength={20}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="Enter phone number"
                  />
                </div>
              )}

              <div className="field">
                <label htmlFor="exchange-reason">Reason for Exchange *</label>

                <input
                  id="exchange-reason"
                  value={reason}
                  maxLength={200}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Enter reason"
                />
              </div>
            </section>
          </fieldset>

          {uncertain && (
            <p className="ret-warn">
              The save result is unclear. Check Exchange History before starting
              another exchange. Retry uses the same exchange token.
            </p>
          )}

          <button
            type="button"
            className="btn btn-primary btn-block ret-save"
            onClick={save}
            disabled={busy || !ready}
          >
            {busy
              ? "Saving..."
              : uncertain
                ? "Retry Same Exchange"
                : "Save Exchange"}
          </button>
        </>
      )}
    </div>
  );
}
