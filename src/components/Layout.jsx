import { useEffect, useState } from "react";
import { NavLink, Outlet } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { useLanguage } from "../context/LanguageContext";
import { navItems } from "../config/navItems";
import { CloseIcon, LogoutIcon, MenuIcon } from "./Icons";
import LanguageSwitcher from "./LanguageSwitcher";

// Translation keys for the sidebar, looked up by route.
// If a route or role is not listed here, the original English text is used.
const NAV_LABEL_KEYS = {
  "/dashboard": "nav.dashboard",
  "/billing": "nav.billing",
  "/products": "nav.products",
  "/stock": "nav.stock",
  "/sales": "nav.sales",
  "/returns": "nav.returns",
  "/reports": "nav.reports",
  "/settings": "nav.settings",
};

const ROLE_LABEL_KEYS = {
  owner: "role.owner",
  cashier: "role.cashier",
};

export default function Layout() {
  const { profile, user, role, signOut } = useAuth();
  const { t } = useLanguage();
  const [menuOpen, setMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const visibleItems = navItems.filter((item) => item.roles.includes(role));
  const displayName =
    profile?.full_name?.trim() || user?.email || t("layout.defaultUserName");
  const initial = displayName.charAt(0).toUpperCase();
  const roleLabel = ROLE_LABEL_KEYS[role] ? t(ROLE_LABEL_KEYS[role]) : role;

  const closeMenu = () => setMenuOpen(false);

  // Close the mobile menu with the Escape key
  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (event) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [menuOpen]);

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await signOut();
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <div className="app-shell">
      {/* Top bar (mobile only) */}
      <header className="topbar">
        <button
          type="button"
          className="icon-btn"
          onClick={() => setMenuOpen(true)}
          aria-label={t("layout.openMenu")}
          aria-expanded={menuOpen}
          aria-controls="sidebar"
        >
          <MenuIcon />
        </button>
        <div className="topbar-brand">
          <span className="brand-logo brand-logo-small">C</span>
          <span>Clothify</span>
        </div>
      </header>

      {menuOpen && (
        <div
          className="sidebar-backdrop"
          onClick={closeMenu}
          aria-hidden="true"
        />
      )}

      <aside
        id="sidebar"
        className={`sidebar${menuOpen ? " sidebar-open" : ""}`}
      >
        <div className="sidebar-head">
          <div className="sidebar-brand">
            <span className="brand-logo brand-logo-small">C</span>
            <span>Clothify</span>
          </div>
          <button
            type="button"
            className="icon-btn sidebar-close"
            onClick={closeMenu}
            aria-label={t("layout.closeMenu")}
          >
            <CloseIcon />
          </button>
        </div>

        <nav className="sidebar-nav" aria-label={t("layout.mainNavigation")}>
          {visibleItems.map((item) => {
            const Icon = item.icon;
            const labelKey = NAV_LABEL_KEYS[item.to];
            return (
              <NavLink
                key={item.to}
                to={item.to}
                className="nav-link"
                onClick={closeMenu}
              >
                <Icon />
                <span>{labelKey ? t(labelKey) : item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="sidebar-user">
          <div className="user-row">
            <span className="avatar" aria-hidden="true">
              {initial}
            </span>
            <div className="user-meta">
              <div className="user-name" title={displayName}>
                {displayName}
              </div>
              <div className="user-role">{roleLabel}</div>
            </div>
          </div>
          <LanguageSwitcher />
          <button
            type="button"
            className="signout-btn"
            onClick={handleSignOut}
            disabled={signingOut}
          >
            <LogoutIcon />
            {signingOut ? t("auth.signingOut") : t("auth.signOut")}
          </button>
        </div>
      </aside>

      <main className="app-main">
        <Outlet />
      </main>
    </div>
  );
}
