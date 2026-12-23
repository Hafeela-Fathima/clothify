import { useEffect, useState } from "react";
import ReturnsRefund from "./ReturnsRefund";
import ExchangePanel from "./ExchangePanel";
import ExchangeDetails from "../components/ExchangeDetails";
import { listExchanges } from "../services/returnService";

const money = (value) =>
  `₹${Number(value || 0).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

function ExchangeHistory({ refreshKey }) {
  const [rows, setRows] = useState(null);
  const [selected, setSelected] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;

    setError("");

    listExchanges({ page: 1, pageSize: 200 })
      .then((data) => {
        if (!cancelled) setRows(data.returns);
      })
      .catch((e) => {
        if (!cancelled) setError(e.message);
      });

    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  function open(id) {
    setSelected((previous) => ({
      id,
      n: (previous?.n ?? 0) + 1,
    }));
  }

  const selectedRow = selected
    ? rows?.find((row) => row.id === selected.id)
    : null;

  return (
    <>
      <section className="ret-panel" aria-label="Exchange history">
        <h2>Exchange history</h2>

        {error && (
          <div className="alert alert-error" role="alert">
            {error}
          </div>
        )}

        {!rows && !error && <p className="ret-note">Loading...</p>}

        {rows?.length === 0 && <p className="ret-note">No exchanges found.</p>}

        {rows?.map((row) => (
          <div className="ret-row" key={row.id}>
            <span>
              {row.return_number} · bill {row.invoice_number} ·{" "}
              {money(row.total_amount)}
            </span>

            <button
              type="button"
              className="btn btn-outline btn-small"
              onClick={() => open(row.id)}
            >
              View
            </button>
          </div>
        ))}
      </section>

      {selected && (
        <div className="ret-stack">
          {selectedRow && (
            <p className="ret-note">
              Exchange {selectedRow.return_number} · bill{" "}
              {selectedRow.invoice_number}
            </p>
          )}

          <ExchangeDetails
            key={`${selected.id}-${selected.n}`}
            returnId={selected.id}
          />
        </div>
      )}
    </>
  );
}

export default function Returns() {
  const [mode, setMode] = useState("refund");
  const [saved, setSaved] = useState(0);

  return (
    <div>
      <div
        className="segmented"
        role="group"
        aria-label="Return type"
        style={{ marginBottom: 16 }}
      >
        {[
          ["refund", "Cash Refund"],
          ["exchange", "Exchange"],
        ].map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-pressed={mode === key}
            onClick={() => setMode(key)}
            className={mode === key ? "segment segment-active" : "segment"}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Both stay mounted so half-filled forms and retry locks are kept. */}
      <div style={{ display: mode === "refund" ? "block" : "none" }}>
        <ReturnsRefund key={saved} />
      </div>

      <div
        className="ret-stack"
        style={{ display: mode === "exchange" ? "grid" : "none" }}
      >
        <ExchangePanel onSaved={() => setSaved((n) => n + 1)} />
        <ExchangeHistory refreshKey={saved} />
      </div>
    </div>
  );
}
