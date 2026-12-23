import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { useLanguage } from "../context/LanguageContext";
import { navItems } from "../config/navItems";
import { loadDashboardSummary } from "../services/dashboardService";

const money = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
});

// Translation keys for the quick-link cards, looked up by route.
// A route that is not listed here keeps its original English text.
const QUICK_LINK_KEYS = {
  "/billing": { label: "nav.billing", description: "dashboard.desc.billing" },
  "/products": {
    label: "nav.products",
    description: "dashboard.desc.products",
  },
  "/stock": { label: "nav.stock", description: "dashboard.desc.stock" },
  "/sales": { label: "nav.sales", description: "dashboard.desc.sales" },
  "/returns": { label: "nav.returns", description: "dashboard.desc.returns" },
  "/reports": { label: "nav.reports", description: "dashboard.desc.reports" },
  "/settings": {
    label: "nav.settings",
    description: "dashboard.desc.settings",
  },
};

// One summary card. "part" is { data, error } from the dashboard service,
// or undefined while it is loading.
function SummaryCard({ title, part, value, detail }) {
  const { t } = useLanguage();

  return (
    <div className="quick-card">
      <span className="quick-desc">{title}</span>
      {!part ? (
        <span className="quick-desc" role="status">
          {t("dashboard.loading")}
        </span>
      ) : part.error ? (
        <div className="alert alert-error" role="alert">
          {part.error}
        </div>
      ) : (
        <>
          <h2>{value(part.data)}</h2>
          <span className="quick-desc">{detail(part.data)}</span>
        </>
      )}
    </div>
  );
}

export default function Dashboard() {
  const { profile, user, role, isOwner } = useAuth();
  const { t } = useLanguage();
  const [reloadCount, setReloadCount] = useState(0);
  const [result, setResult] = useState({ key: "", summary: null });

  const requestKey = `${isOwner}-${reloadCount}`;
  const loading = result.key !== requestKey;

  useEffect(() => {
    let active = true; // ignores an older answer
    loadDashboardSummary({ includeLowStock: isOwner }).then((summary) => {
      if (active) setResult({ key: requestKey, summary });
    });
    return () => {
      active = false;
    };
  }, [isOwner, requestKey]);

  const billCount = (count) =>
    t(count === 1 ? "dashboard.billOne" : "dashboard.billMany", { count });

  const displayName = profile?.full_name?.trim() || user?.email || "";
  const firstName = displayName.split(" ")[0];
  const quickLinks = navItems.filter(
    (item) => item.to !== "/dashboard" && item.roles.includes(role),
  );

  // Old numbers are hidden while refreshing, so they are never mistaken for new ones.
  const summary = loading ? null : result.summary;
  const lowStock = summary?.lowStock;

  return (
    <div>
      <div className="page-header page-header-row">
        <div>
          <h1>{t("dashboard.welcome", { name: firstName })}</h1>
          <p>
            {isOwner
              ? t("dashboard.glanceOwner")
              : t("dashboard.glanceCashier")}
          </p>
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

      <div className="quick-grid" style={{ marginBottom: 24 }}>
        <SummaryCard
          title={
            isOwner ? t("dashboard.todaySales") : t("dashboard.mySalesToday")
          }
          part={summary?.sales}
          value={(data) => money.format(data.today.amount)}
          detail={(data) => billCount(data.today.bills)}
        />
        <SummaryCard
          title={
            isOwner ? t("dashboard.totalSales") : t("dashboard.myTotalSales")
          }
          part={summary?.sales}
          value={(data) => money.format(data.total.amount)}
          detail={(data) =>
            `${billCount(data.total.bills)} · ${t("dashboard.afterReturns", {
              amount: money.format(data.netSales),
            })}`
          }
        />
        <SummaryCard
          title={
            isOwner
              ? t("dashboard.totalReturns")
              : t("dashboard.returnsOnMyBills")
          }
          part={summary?.sales}
          value={(data) => money.format(data.returns.amount)}
          detail={(data) =>
            t("dashboard.withReturns", { bills: billCount(data.returns.bills) })
          }
        />
        <SummaryCard
          title={t("dashboard.totalProducts")}
          part={summary?.products}
          value={(data) => data.total}
          detail={(data) =>
            t("dashboard.productsDetail", {
              active: data.active,
              inactive: data.inactive,
            })
          }
        />
        {isOwner && (
          <SummaryCard
            title={t("dashboard.lowStockAlerts")}
            part={lowStock ?? undefined}
            value={(data) => data.total}
            detail={(data) =>
              t("dashboard.lowStockDetail", {
                outOfStock: data.outOfStock,
                low: data.low,
              })
            }
          />
        )}
      </div>

      {isOwner && lowStock?.data && (
        <div
          className="form-card"
          style={{ display: "grid", gap: 12, marginBottom: 24 }}
        >
          <h3>{t("dashboard.itemsToRestock")}</h3>
          {lowStock.data.items.length === 0 ? (
            <p className="section-note">{t("dashboard.noLowItems")}</p>
          ) : (
            <>
              <div className="table-card">
                <div className="table-scroll">
                  <table className="data-table products-table">
                    <thead>
                      <tr>
                        <th>Product</th>
                        <th>Size / colour</th>
                        <th className="num">Stock</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {lowStock.data.items.map((item) => (
                        <tr key={item.variant_id}>
                          <td data-label="Product">
                            <div className="cell-title">
                              {item.product_name}
                            </div>
                            <div className="cell-sub mono">{item.sku}</div>
                          </td>
                          <td data-label="Size / colour">
                            {item.size} / {item.colour}
                          </td>
                          <td data-label="Stock" className="num">
                            {item.stock_qty}
                          </td>
                          <td data-label="Status">
                            <span
                              className={`badge ${item.stock_qty <= 0 ? "badge-danger" : "badge-warn"}`}
                              style={{ marginTop: 0 }}
                            >
                              {item.stock_qty <= 0
                                ? t("dashboard.outOfStock")
                                : t("dashboard.lowStock")}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
              <Link to="/stock">
                {t(
                  lowStock.data.total === 1
                    ? "dashboard.viewStockOne"
                    : "dashboard.viewStockMany",
                  { total: lowStock.data.total },
                )}
              </Link>
            </>
          )}
        </div>
      )}

      <div className="quick-grid">
        {quickLinks.map((item) => {
          const Icon = item.icon;
          const keys = QUICK_LINK_KEYS[item.to];
          return (
            <Link key={item.to} to={item.to} className="quick-card">
              <span className="quick-icon">
                <Icon />
              </span>
              <strong>{keys ? t(keys.label) : item.label}</strong>
              <span className="quick-desc">
                {keys ? t(keys.description) : item.description}
              </span>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
