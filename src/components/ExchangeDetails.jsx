import { useEffect, useState } from "react";
import { getExchangeDetails } from "../services/returnService";

// Displays saved exchange details using the secure database RPC.

const cents = (value) => Math.round(Number(value || 0) * 100);

const money = (value) =>
  `₹${Number(value || 0).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

function formatDate(isoDate) {
  const date = String(isoDate ?? "").slice(0, 10);
  const [year, month, day] = date.split("-");
  return year && month && day ? `${day}/${month}/${year}` : "";
}

function detail(item) {
  return [item.size, item.colour].filter(Boolean).join(" / ");
}

function Loading({ children }) {
  return (
    <div className="state-card" role="status">
      <span className="spinner spinner-dark" />
      <p>{children}</p>
    </div>
  );
}

export default function ExchangeDetails({
  returnData = null,
  returnId = null,
}) {
  const [fetched, setFetched] = useState(null);
  const [loading, setLoading] = useState(Boolean(returnId || returnData));
  const [error, setError] = useState("");

  const targetReturnId =
    returnId ?? returnData?.return_id ?? returnData?.id ?? null;

  useEffect(() => {
    if (!targetReturnId) {
      setFetched(null);
      setLoading(false);
      setError("");
      return undefined;
    }

    let cancelled = false;

    setLoading(true);
    setError("");
    setFetched(null);

    getExchangeDetails(targetReturnId)
      .then((result) => {
        if (!cancelled) setFetched(result);
      })
      .catch((err) => {
        if (!cancelled)
          setError(err.message || "Could not load exchange details.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [targetReturnId]);

  if (loading) return <Loading>Loading exchange...</Loading>;

  if (error) {
    return (
      <div className="alert alert-error" role="alert">
        {error}
      </div>
    );
  }

  const ret = fetched;

  if (!ret || !ret.exchange) return null;

  const replacement = ret.replacement_sale ?? null;
  const replacementItems = Array.isArray(replacement?.items)
    ? replacement.items
    : [];
  const payments = Array.isArray(replacement?.payments)
    ? replacement.payments
    : [];
  const returnedItems = Array.isArray(ret.items) ? ret.items : [];

  const paidCents = payments.reduce(
    (sum, payment) => sum + cents(payment.amount),
    0,
  );

  return (
    <section className="ret-panel" aria-label="Exchange details">
      <h2>Exchange details</h2>

      <div className="ret-facts">
        <div className="ret-fact">
          <span>Replacement invoice</span>
          <strong className="mono">
            {ret.exchange.replacement_invoice_number ||
              replacement?.invoice_number ||
              "-"}
          </strong>
        </div>

        {replacement && (
          <div className="ret-fact">
            <span>Replacement date</span>
            <strong>{formatDate(replacement.invoice_date) || "-"}</strong>
          </div>
        )}
      </div>

      <h3>Items taken back ({ret.total_quantity ?? 0})</h3>

      <div className="table-card">
        <div className="table-scroll">
          <table className="data-table products-table">
            <thead>
              <tr>
                <th>Item</th>
                <th className="num">Qty</th>
                <th className="num">Amount</th>
              </tr>
            </thead>
            <tbody>
              {returnedItems.map((item) => (
                <tr key={item.id}>
                  <td data-label="Item">
                    <div className="cell-title">{item.product_name}</div>
                    <div className="cell-sub">
                      <span className="mono">{item.sku}</span>
                      {detail(item) ? ` · ${detail(item)}` : ""}
                    </div>
                  </td>
                  <td data-label="Qty" className="num">
                    {item.quantity}
                  </td>
                  <td data-label="Amount" className="num">
                    {money(item.line_total)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {replacement && (
        <>
          <h3>Replacement items given ({replacement.total_quantity ?? 0})</h3>

          <div className="table-card">
            <div className="table-scroll">
              <table className="data-table products-table">
                <thead>
                  <tr>
                    <th>Item</th>
                    <th className="num">Qty</th>
                    <th className="num">Unit price</th>
                    <th className="num">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {replacementItems.map((item) => (
                    <tr key={item.id}>
                      <td data-label="Item">
                        <div className="cell-title">{item.product_name}</div>
                        <div className="cell-sub">
                          <span className="mono">
                            {item.product_code || item.sku}
                          </span>
                          {item.product_code && item.sku
                            ? ` · ${item.sku}`
                            : ""}
                          {detail(item) ? ` · ${detail(item)}` : ""}
                        </div>
                      </td>
                      <td data-label="Qty" className="num">
                        {item.quantity}
                      </td>
                      <td data-label="Unit price" className="num">
                        {money(item.unit_price)}
                      </td>
                      <td data-label="Amount" className="num">
                        {money(item.line_total)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div>
            <div className="ret-row">
              <span>Value of items taken back</span>
              <span>{money(ret.total_amount)}</span>
            </div>

            <div className="ret-row">
              <span>Replacement bill total</span>
              <span>{money(replacement.total_amount)}</span>
            </div>

            <div className="ret-row">
              <span>Exchange credit used</span>
              <span>{money(ret.exchange.credit_used)}</span>
            </div>

            <div className="ret-row ret-row-total">
              <span>Extra paid on replacement bill</span>
              <span>{money(paidCents / 100)}</span>
            </div>

            {ret.refunded_total > 0 && (
              <div className="ret-row">
                <span>Refunded to customer</span>
                <span>{money(ret.refunded_total)}</span>
              </div>
            )}

            {ret.store_credit_issued > 0 && (
              <div className="ret-row">
                <span>Store credit issued</span>
                <span>{money(ret.store_credit_issued)}</span>
              </div>
            )}
          </div>

          {payments.length > 0 && (
            <p className="ret-note">
              Payments on the replacement bill:{" "}
              {payments
                .map(
                  (payment) =>
                    `${payment.method_label} ${money(payment.amount)}`,
                )
                .join(", ")}
            </p>
          )}
        </>
      )}
    </section>
  );
}
