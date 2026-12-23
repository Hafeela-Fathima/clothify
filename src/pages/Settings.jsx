import { useCallback, useEffect, useState } from "react";
import { useLanguage } from "../context/LanguageContext";
import en from "../i18n/en";
import { useAuth } from "../context/AuthContext";
import {
  ROLE_LABELS,
  changeMyPassword,
  createCashier,
  getRiskyChanges,
  getShopSettings,
  listStaff,
  saveShopSettings,
  settingsToForm,
  updateStaff,
  validateShopSettingsForm,
} from "../services/settingsService";

/* =====================================================================
   Settings page (owner only)
   - Shop:          name, address, phone, GSTIN, state code
   - GST & billing: GST on/off, prices include GST, invoice prefix,
                    cashier discount limit
   - Staff:         name, role and active status of everyone with a login,
                    and "Add cashier" (creates a new cashier login)
   - Account:       change my own password

   Each section saves on its own. All checks and saving are done by
   settingsService.js. This page only shows the forms and the messages.
   ===================================================================== */

const SHOP_KEYS = ["shop_name", "address", "phone", "gstin", "state_code"];
const BILLING_KEYS = [
  "gst_enabled",
  "prices_include_gst",
  "invoice_prefix",
  "cashier_max_discount_percent",
];

const TABS = [
  { value: "shop", labelKey: "settings.tab.shop" },
  { value: "billing", labelKey: "settings.tab.billing" },
  { value: "staff", labelKey: "settings.tab.staff" },
  { value: "account", labelKey: "settings.tab.account" },
];

const EMPTY_CASHIER = { full_name: "", email: "", password: "", confirm: "" };

const FIELDSET_STYLE = {
  border: 0,
  padding: 0,
  margin: 0,
  minWidth: 0,
  display: "grid",
  gap: 28,
};
const ACTIONS_STYLE = { position: "static", borderTop: "none", padding: 0 };

const joinedFormat = new Intl.DateTimeFormat("en-IN", {
  day: "2-digit",
  month: "short",
  year: "numeric",
});

/* ---------------------------------------------------------------------
   Translating messages that come from settingsService.js.
   A message is matched by its exact English text (taken from en.js).
   Anything that does not match is shown unchanged, in English.
   --------------------------------------------------------------------- */
const MESSAGE_KEYS = {
  "Cannot reach the server. Please check your internet connection.":
    "login.error.network",
  "Too many attempts. Please wait a minute and try again.":
    "login.error.rateLimit",
  ...Object.fromEntries(
    Object.entries(en)
      .filter(([key]) => key.startsWith("settings.msg."))
      .map(([key, text]) => [text, key]),
  ),
};

// Messages that contain a changing value (a name, a code, a prefix).
const MESSAGE_PATTERNS = [
  {
    regex:
      /^The state code \((.+?)\) must match the first two digits of the GSTIN \((.+?)\)\.$/,
    key: "settings.msg.stateMismatch",
    params: ["code", "gstin"],
  },
  {
    regex:
      /^New bills will use the prefix (.+), and their numbering starts again at 000001\. Existing invoices keep their numbers\.$/,
    key: "settings.msg.warnPrefix",
    params: ["prefix"],
  },
  {
    regex:
      /^Saved changes for (.+)\. A role or status change reaches their menu the next time they sign in\.$/,
    key: "settings.msg.staffSaved",
    params: ["name"],
  },
];

function translateMessage(message, t) {
  if (typeof message !== "string") return message;
  if (Object.hasOwn(MESSAGE_KEYS, message)) return t(MESSAGE_KEYS[message]);
  for (const pattern of MESSAGE_PATTERNS) {
    const match = message.match(pattern.regex);
    if (match) {
      const params = {};
      pattern.params.forEach((name, index) => {
        params[name] = match[index + 1];
      });
      return t(pattern.key, params);
    }
  }
  return message;
}

function pickKeys(source, keys) {
  const result = {};
  keys.forEach((key) => {
    result[key] = source[key];
  });
  return result;
}

function isChanged(draft, savedForm, keys) {
  return keys.some((key) => String(draft[key]) !== String(savedForm[key]));
}

// Example of how an invoice number will look, for example INV-2627-000001
function exampleInvoiceNumber(prefix) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(new Date());

  const year = Number(parts.find((part) => part.type === "year").value);
  const month = Number(parts.find((part) => part.type === "month").value);
  const start = month >= 4 ? year : year - 1;
  const code =
    String(start % 100).padStart(2, "0") +
    String((start + 1) % 100).padStart(2, "0");

  return `${prefix.trim().toUpperCase() || "INV"}-${code}-000001`;
}

function Notice({ notice }) {
  const { t } = useLanguage();
  if (!notice) return null;

  if (notice.type === "success") {
    return (
      <div className="alert alert-success" role="status">
        {translateMessage(notice.lines[0], t)}
      </div>
    );
  }

  return (
    <div className="alert alert-error" role="alert">
      {notice.lines.length === 1 ? (
        translateMessage(notice.lines[0], t)
      ) : (
        <>
          <strong>{t("settings.problems")}</strong>
          <ul className="error-list">
            {notice.lines.map((line) => (
              <li key={line}>{translateMessage(line, t)}</li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function SaveButton({ saving, disabled, children }) {
  return (
    <button
      type="submit"
      className="btn btn-primary"
      disabled={disabled || saving}
    >
      {saving ? (
        <>
          <span className="spinner" aria-hidden="true" />
          Saving...
        </>
      ) : (
        children
      )}
    </button>
  );
}

export default function Settings() {
  const { user, isOwner } = useAuth();
  const { t } = useLanguage();

  const [tab, setTab] = useState("shop");
  const [notice, setNotice] = useState(null); // { scope, type, lines }

  /* ---------- Shop settings ---------- */
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [savedSettings, setSavedSettings] = useState(null);
  const [shopDraft, setShopDraft] = useState(null);
  const [billingDraft, setBillingDraft] = useState(null);
  const [saving, setSaving] = useState(""); // 'shop' or 'billing' while saving
  const [confirm, setConfirm] = useState(null); // { section, warnings, form }

  /* ---------- Staff ---------- */
  const [staff, setStaff] = useState([]);
  const [staffDrafts, setStaffDrafts] = useState({});
  const [staffLoading, setStaffLoading] = useState(true);
  const [staffError, setStaffError] = useState("");
  const [staffBusyId, setStaffBusyId] = useState(null);

  /* ---------- Add cashier ---------- */
  const [addOpen, setAddOpen] = useState(false);
  const [newCashier, setNewCashier] = useState(EMPTY_CASHIER);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [creatingCashier, setCreatingCashier] = useState(false);

  /* ---------- My account ---------- */
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPasswords, setShowPasswords] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);

  /* ---------- Loading ---------- */
  const loadSettings = useCallback(async () => {
    try {
      const settings = await getShopSettings();
      const form = settingsToForm(settings);
      setSavedSettings(settings);
      setShopDraft(pickKeys(form, SHOP_KEYS));
      setBillingDraft(pickKeys(form, BILLING_KEYS));
      setLoadError("");
    } catch (error) {
      setLoadError(error.message);
    } finally {
      setLoading(false);
    }
  }, []);

  // resetIds: people whose form values should be reset to what is saved.
  // Everyone else keeps what they were typing.
  const loadStaff = useCallback(async (resetIds = null) => {
    try {
      const list = await listStaff();
      setStaff(list);
      setStaffDrafts((previous) => {
        const next = {};
        list.forEach((member) => {
          const reset =
            resetIds === null ||
            resetIds.includes(member.id) ||
            !previous[member.id];
          next[member.id] = reset
            ? {
                full_name: member.full_name,
                role: member.role,
                is_active: member.is_active,
              }
            : previous[member.id];
        });
        return next;
      });
      setStaffError("");
    } catch (error) {
      setStaffError(error.message);
    } finally {
      setStaffLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSettings();
    loadStaff();
  }, [loadSettings, loadStaff]);

  function handleRetry() {
    setLoading(true);
    setStaffLoading(true);
    setLoadError("");
    setStaffError("");
    loadSettings();
    loadStaff();
  }

  function changeTab(next) {
    setTab(next);
    setNotice(null);
    setConfirm(null);
  }

  /* ---------- Only the owner can use this page ---------- */
  if (!isOwner) {
    return (
      <div className="state-card">
        <h2>Owner only</h2>
        <p>Only the shop owner can open Settings.</p>
      </div>
    );
  }

  /* ---------- Shop and billing: saving ---------- */
  const savedForm = savedSettings ? settingsToForm(savedSettings) : null;
  const shopDirty = Boolean(
    savedForm && shopDraft && isChanged(shopDraft, savedForm, SHOP_KEYS),
  );
  const billingDirty = Boolean(
    savedForm &&
    billingDraft &&
    isChanged(billingDraft, savedForm, BILLING_KEYS),
  );

  function updateShop(name, value) {
    setShopDraft((previous) => ({ ...previous, [name]: value }));
  }

  function updateBilling(name, value) {
    setBillingDraft((previous) => ({ ...previous, [name]: value }));
  }

  async function performSave(section, fullForm) {
    setSaving(section);
    setConfirm(null);
    try {
      const saved = await saveShopSettings(fullForm);
      const form = settingsToForm(saved);

      setSavedSettings(saved);
      if (section === "shop") setShopDraft(pickKeys(form, SHOP_KEYS));
      else setBillingDraft(pickKeys(form, BILLING_KEYS));

      setNotice({
        scope: section,
        type: "success",
        lines: [
          section === "shop"
            ? "Shop details saved. They will appear on new invoices."
            : "GST and billing settings saved. New bills will use them.",
        ],
      });
    } catch (error) {
      setNotice({
        scope: section,
        type: "error",
        lines: error.validationErrors ?? [error.message],
      });
    } finally {
      setSaving("");
    }
  }

  function handleSectionSubmit(section, event) {
    event.preventDefault();
    if (saving) return;

    setNotice(null);

    const draft = section === "shop" ? shopDraft : billingDraft;
    const fullForm = { ...settingsToForm(savedSettings), ...draft };

    // Show problems first, before asking "Are you sure?"
    const check = validateShopSettingsForm(fullForm);
    if (!check.valid) {
      setNotice({ scope: section, type: "error", lines: check.errors });
      return;
    }

    const warnings = getRiskyChanges(savedSettings, fullForm);
    if (warnings.length > 0) {
      setConfirm({ section, warnings, form: fullForm });
      return;
    }

    performSave(section, fullForm);
  }

  /* ---------- Staff: saving one row ---------- */
  function updateStaffDraft(id, name, value) {
    setStaffDrafts((previous) => ({
      ...previous,
      [id]: { ...previous[id], [name]: value },
    }));
  }

  async function handleStaffSave(member) {
    const draft = staffDrafts[member.id];
    const name = draft.full_name.trim() || member.full_name || "this person";

    if (draft.role === "owner" && member.role !== "owner") {
      const ok = window.confirm(t("settings.staff.confirmOwner", { name }));
      if (!ok) return;
    }

    if (member.is_active && !draft.is_active) {
      const ok = window.confirm(t("settings.staff.confirmInactive", { name }));
      if (!ok) return;
    }

    setNotice(null);
    setStaffBusyId(member.id);
    try {
      await updateStaff({
        id: member.id,
        fullName: draft.full_name,
        role: draft.role,
        isActive: draft.is_active,
      });
      await loadStaff([member.id]);
      setNotice({
        scope: "staff",
        type: "success",
        lines: [
          `Saved changes for ${name}. A role or status change reaches their menu the next time they sign in.`,
        ],
      });
    } catch (error) {
      setNotice({
        scope: "staff",
        type: "error",
        lines: error.validationErrors ?? [error.message],
      });
    } finally {
      setStaffBusyId(null);
    }
  }

  /* ---------- Staff: adding a cashier ---------- */
  function updateNewCashier(name, value) {
    setNewCashier((previous) => ({ ...previous, [name]: value }));
  }

  function closeAddCashier() {
    setAddOpen(false);
    setNewCashier(EMPTY_CASHIER);
    setShowNewPassword(false);
  }

  async function handleCreateCashier(event) {
    event.preventDefault();
    if (creatingCashier) return;

    setNotice(null);
    setCreatingCashier(true);
    try {
      const created = await createCashier({
        fullName: newCashier.full_name,
        email: newCashier.email,
        password: newCashier.password,
        confirmPassword: newCashier.confirm,
      });
      closeAddCashier();
      // Reload the list. Nobody else's unsaved edits are reset.
      await loadStaff([]);
      setNotice({
        scope: "staff",
        type: "success",
        lines: [
          `Cashier account created for ${created.full_name}. They can sign in now with ${created.email} and the temporary password.`,
        ],
      });
    } catch (error) {
      setNotice({
        scope: "staff",
        type: "error",
        lines: error.validationErrors ?? [error.message],
      });
    } finally {
      setCreatingCashier(false);
    }
  }

  /* ---------- My account: password ---------- */
  async function handlePasswordSubmit(event) {
    event.preventDefault();
    if (changingPassword) return;

    setNotice(null);
    setChangingPassword(true);
    try {
      await changeMyPassword({ newPassword, confirmPassword });
      setNewPassword("");
      setConfirmPassword("");
      setNotice({
        scope: "account",
        type: "success",
        lines: ["Your password has been changed."],
      });
    } catch (error) {
      setNotice({
        scope: "account",
        type: "error",
        lines: error.validationErrors ?? [error.message],
      });
    } finally {
      setChangingPassword(false);
    }
  }

  /* ---------- Small helpers for the screens ---------- */
  const tabNotice = notice && notice.scope === tab ? notice : null;
  const hasEmails = staff.some((member) => member.has_email);
  const gstinStart = shopDraft ? shopDraft.gstin.slice(0, 2) : "";
  const canUseGstinState =
    shopDraft &&
    /^[0-9]{2}$/.test(gstinStart) &&
    shopDraft.state_code !== gstinStart;
  const gstNeedsShopDetails =
    billingDraft &&
    savedSettings &&
    billingDraft.gst_enabled &&
    (!savedSettings.gstin.trim() || !savedSettings.state_code.trim());

  return (
    <div>
      <div className="page-header">
        <h1>{t("settings.title")}</h1>
        <p>{t("settings.subtitle")}</p>
      </div>

      {loading ? (
        <div className="state-card" role="status">
          <span className="spinner spinner-dark" />
          <p>Loading settings...</p>
        </div>
      ) : (
        <>
          <div
            className="segmented"
            role="group"
            aria-label="Settings sections"
            style={{ marginBottom: 16 }}
          >
            {TABS.map((entry) => (
              <button
                key={entry.value}
                type="button"
                className={
                  tab === entry.value ? "segment segment-active" : "segment"
                }
                onClick={() => changeTab(entry.value)}
                aria-pressed={tab === entry.value}
              >
                {t(entry.labelKey)}
              </button>
            ))}
          </div>

          {/* ================= SHOP + BILLING: load problem ================= */}
          {(tab === "shop" || tab === "billing") && !savedSettings && (
            <div className="state-card">
              <div className="alert alert-error" role="alert">
                {translateMessage(loadError, t) ||
                  "The shop settings could not be loaded."}
              </div>
              <button
                type="button"
                className="btn btn-outline"
                onClick={handleRetry}
              >
                Try again
              </button>
            </div>
          )}

          {/* ================= SHOP ================= */}
          {tab === "shop" && savedSettings && shopDraft && (
            <div className="form-card">
              <Notice notice={tabNotice} />

              <form
                className="product-form"
                onSubmit={(event) => handleSectionSubmit("shop", event)}
                noValidate
              >
                <fieldset disabled={saving !== ""} style={FIELDSET_STYLE}>
                  <section className="form-section">
                    <h3>{t("settings.shopDetails")}</h3>
                    <p className="section-note">
                      {t("settings.shop.printedNote")}
                    </p>
                    <p className="section-note">
                      {t("settings.shop.englishNote")}
                    </p>

                    <div className="form-grid">
                      <div className="field">
                        <label htmlFor="st-name">Shop name *</label>
                        <input
                          id="st-name"
                          type="text"
                          value={shopDraft.shop_name}
                          onChange={(e) =>
                            updateShop("shop_name", e.target.value)
                          }
                          maxLength={100}
                          autoComplete="off"
                        />
                      </div>

                      <div className="field">
                        <label htmlFor="st-phone">Phone</label>
                        <input
                          id="st-phone"
                          type="tel"
                          value={shopDraft.phone}
                          onChange={(e) => updateShop("phone", e.target.value)}
                          maxLength={20}
                          autoComplete="off"
                        />
                      </div>

                      <div className="field field-wide">
                        <label htmlFor="st-address">Address</label>
                        <textarea
                          id="st-address"
                          rows="3"
                          value={shopDraft.address}
                          onChange={(e) =>
                            updateShop("address", e.target.value)
                          }
                          maxLength={300}
                        />
                      </div>

                      <div className="field">
                        <label htmlFor="st-gstin">GSTIN</label>
                        <input
                          id="st-gstin"
                          type="text"
                          className="mono"
                          value={shopDraft.gstin}
                          onChange={(e) =>
                            updateShop(
                              "gstin",
                              e.target.value.toUpperCase().replace(/\s/g, ""),
                            )
                          }
                          maxLength={15}
                          placeholder="15 characters"
                          autoComplete="off"
                          spellCheck="false"
                        />
                        <small className="hint">
                          {t("settings.shop.gstinHint")}
                        </small>
                      </div>

                      <div className="field">
                        <label htmlFor="st-state">State code</label>
                        <input
                          id="st-state"
                          type="text"
                          inputMode="numeric"
                          className="mono"
                          value={shopDraft.state_code}
                          onChange={(e) =>
                            updateShop(
                              "state_code",
                              e.target.value.replace(/\D/g, "").slice(0, 2),
                            )
                          }
                          maxLength={2}
                          placeholder="2 digits"
                          autoComplete="off"
                        />
                        <small className="hint">
                          {t("settings.shop.stateCodeHint")}{" "}
                          {canUseGstinState && (
                            <button
                              type="button"
                              className="link-button"
                              onClick={() =>
                                updateShop("state_code", gstinStart)
                              }
                            >
                              Use {gstinStart}
                            </button>
                          )}
                        </small>
                      </div>
                    </div>
                  </section>
                </fieldset>

                <div className="form-actions" style={ACTIONS_STYLE}>
                  <SaveButton saving={saving === "shop"} disabled={!shopDirty}>
                    Save shop details
                  </SaveButton>
                </div>
              </form>
            </div>
          )}

          {/* ================= GST & BILLING ================= */}
          {tab === "billing" && savedSettings && billingDraft && (
            <div className="form-card">
              <Notice notice={tabNotice} />

              <form
                className="product-form"
                onSubmit={(event) => handleSectionSubmit("billing", event)}
                noValidate
              >
                <fieldset
                  disabled={saving !== "" || Boolean(confirm)}
                  style={FIELDSET_STYLE}
                >
                  <section className="form-section">
                    <h3>GST</h3>

                    <label className="checkbox-row">
                      <input
                        type="checkbox"
                        checked={billingDraft.gst_enabled}
                        onChange={(e) =>
                          updateBilling("gst_enabled", e.target.checked)
                        }
                      />
                      <span>
                        <strong>{t("settings.gst.enableTitle")}</strong>{" "}
                        {t("settings.gst.enableText")}
                      </span>
                    </label>

                    {gstNeedsShopDetails && (
                      <small className="hint hint-error">
                        {t("settings.gst.needsShopDetails", {
                          tab: t("settings.tab.shop"),
                        })}
                      </small>
                    )}

                    <label className="checkbox-row">
                      <input
                        type="checkbox"
                        checked={billingDraft.prices_include_gst}
                        onChange={(e) =>
                          updateBilling("prices_include_gst", e.target.checked)
                        }
                      />
                      <span>
                        <strong>{t("settings.gst.inclTitle")}</strong>{" "}
                        {t("settings.gst.inclText")}
                      </span>
                    </label>
                  </section>

                  <section className="form-section">
                    <h3>{t("settings.billingRules")}</h3>

                    <div className="form-grid">
                      <div className="field">
                        <label htmlFor="st-prefix">
                          {t("settings.prefix.label")}
                        </label>
                        <input
                          id="st-prefix"
                          type="text"
                          className="mono"
                          value={billingDraft.invoice_prefix}
                          onChange={(e) =>
                            updateBilling(
                              "invoice_prefix",
                              e.target.value
                                .toUpperCase()
                                .replace(/[^A-Z0-9]/g, "")
                                .slice(0, 10),
                            )
                          }
                          maxLength={10}
                          autoComplete="off"
                          spellCheck="false"
                        />
                        <small className="hint">
                          {t("settings.prefix.example")}{" "}
                          <strong className="mono">
                            {exampleInvoiceNumber(billingDraft.invoice_prefix)}
                          </strong>
                        </small>
                      </div>

                      <div className="field">
                        <label htmlFor="st-discount">
                          {t("settings.discount.label")}
                        </label>
                        <input
                          id="st-discount"
                          type="number"
                          inputMode="decimal"
                          min="0"
                          max="100"
                          step="0.01"
                          value={billingDraft.cashier_max_discount_percent}
                          onChange={(e) =>
                            updateBilling(
                              "cashier_max_discount_percent",
                              e.target.value,
                            )
                          }
                        />
                        <small className="hint">
                          {t("settings.discount.hint")}
                        </small>
                      </div>
                    </div>
                  </section>
                </fieldset>

                {confirm && confirm.section === "billing" && (
                  <div
                    className="quick-add"
                    role="alertdialog"
                    aria-labelledby="st-confirm-title"
                  >
                    <div style={{ flex: "1 1 320px" }}>
                      <strong id="st-confirm-title">
                        {t("settings.confirmTitle")}{" "}
                      </strong>
                      <ul className="error-list">
                        {confirm.warnings.map((warning) => (
                          <li key={warning}>{translateMessage(warning, t)}</li>
                        ))}
                      </ul>
                    </div>
                    <button
                      type="button"
                      className="btn btn-outline"
                      onClick={() => setConfirm(null)}
                    >
                      Go back
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => performSave(confirm.section, confirm.form)}
                    >
                      Yes, save changes
                    </button>
                  </div>
                )}

                <div className="form-actions" style={ACTIONS_STYLE}>
                  <SaveButton
                    saving={saving === "billing"}
                    disabled={!billingDirty || Boolean(confirm)}
                  >
                    Save settings
                  </SaveButton>
                </div>
              </form>
            </div>
          )}

          {/* ================= STAFF ================= */}
          {tab === "staff" && (
            <>
              <Notice notice={tabNotice} />

              <p className="section-note" style={{ marginBottom: 16 }}>
                {t("settings.staff.intro")}
                {!hasEmails && ` ${t("settings.staff.noEmails")}`}
              </p>

              {/* ----- Add cashier ----- */}
              {addOpen ? (
                <div className="form-card" style={{ marginBottom: 16 }}>
                  <form
                    className="product-form"
                    onSubmit={handleCreateCashier}
                    noValidate
                  >
                    <fieldset disabled={creatingCashier} style={FIELDSET_STYLE}>
                      <section className="form-section">
                        <h3>Add cashier</h3>
                        <p className="section-note">
                          This creates a cashier login. The cashier can sign in
                          straight away with this email and temporary password.
                          Share the password privately.
                        </p>

                        <div className="form-grid">
                          <div className="field">
                            <label htmlFor="cs-name">Name *</label>
                            <input
                              id="cs-name"
                              type="text"
                              value={newCashier.full_name}
                              onChange={(e) =>
                                updateNewCashier("full_name", e.target.value)
                              }
                              maxLength={100}
                              autoComplete="off"
                            />
                          </div>

                          <div className="field">
                            <label htmlFor="cs-email">Email *</label>
                            <input
                              id="cs-email"
                              type="email"
                              value={newCashier.email}
                              onChange={(e) =>
                                updateNewCashier("email", e.target.value)
                              }
                              maxLength={254}
                              autoComplete="off"
                              spellCheck="false"
                            />
                          </div>

                          <div className="field">
                            <label htmlFor="cs-password">
                              Temporary password *
                            </label>
                            <input
                              id="cs-password"
                              type={showNewPassword ? "text" : "password"}
                              value={newCashier.password}
                              onChange={(e) =>
                                updateNewCashier("password", e.target.value)
                              }
                              autoComplete="new-password"
                            />
                            <small className="hint">
                              At least 8 characters.
                            </small>
                          </div>

                          <div className="field">
                            <label htmlFor="cs-confirm">
                              Confirm temporary password *
                            </label>
                            <input
                              id="cs-confirm"
                              type={showNewPassword ? "text" : "password"}
                              value={newCashier.confirm}
                              onChange={(e) =>
                                updateNewCashier("confirm", e.target.value)
                              }
                              autoComplete="new-password"
                            />
                          </div>
                        </div>

                        <label className="checkbox-row">
                          <input
                            type="checkbox"
                            checked={showNewPassword}
                            onChange={(e) =>
                              setShowNewPassword(e.target.checked)
                            }
                          />
                          <span>Show passwords</span>
                        </label>
                      </section>
                    </fieldset>

                    <div className="form-actions" style={ACTIONS_STYLE}>
                      <button
                        type="button"
                        className="btn btn-outline"
                        onClick={closeAddCashier}
                        disabled={creatingCashier}
                      >
                        Cancel
                      </button>
                      <SaveButton saving={creatingCashier}>
                        Create cashier account
                      </SaveButton>
                    </div>
                  </form>
                </div>
              ) : (
                <div style={{ marginBottom: 16 }}>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => {
                      setNotice(null);
                      setAddOpen(true);
                    }}
                  >
                    Add cashier
                  </button>
                </div>
              )}

              {staffLoading ? (
                <div className="state-card" role="status">
                  <span className="spinner spinner-dark" />
                  <p>Loading staff...</p>
                </div>
              ) : staffError ? (
                <div className="state-card">
                  <div className="alert alert-error" role="alert">
                    {translateMessage(staffError, t)}{" "}
                  </div>
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={handleRetry}
                  >
                    Try again
                  </button>
                </div>
              ) : staff.length === 0 ? (
                <div className="state-card">
                  <h2>No staff found</h2>
                  <p>People you add in Supabase will appear here.</p>
                </div>
              ) : (
                <div className="table-card">
                  <div className="table-scroll">
                    <table className="data-table products-table">
                      <thead>
                        <tr>
                          <th>Name</th>
                          {hasEmails && <th>Email</th>}
                          <th>Role</th>
                          <th>Status</th>
                          <th>Joined</th>
                          <th>
                            <span className="sr-only">Actions</span>
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {staff.map((member) => {
                          const draft = staffDrafts[member.id] ?? {
                            full_name: member.full_name,
                            role: member.role,
                            is_active: member.is_active,
                          };
                          const changed =
                            draft.full_name !== member.full_name ||
                            draft.role !== member.role ||
                            draft.is_active !== member.is_active;
                          const busy = staffBusyId === member.id;

                          return (
                            <tr
                              key={member.id}
                              className={member.is_active ? "" : "row-inactive"}
                            >
                              <td data-label="Name">
                                <input
                                  type="text"
                                  className="cell-input"
                                  value={draft.full_name}
                                  onChange={(e) =>
                                    updateStaffDraft(
                                      member.id,
                                      "full_name",
                                      e.target.value,
                                    )
                                  }
                                  placeholder="Enter a name"
                                  maxLength={100}
                                  autoComplete="off"
                                  disabled={busy}
                                  aria-label="Name"
                                />
                                {member.is_me && (
                                  <div>
                                    <span className="badge badge-ok">You</span>
                                  </div>
                                )}
                              </td>

                              {hasEmails && (
                                <td data-label="Email">
                                  {member.email || "—"}
                                </td>
                              )}

                              <td data-label="Role">
                                <select
                                  className="cell-input"
                                  value={draft.role}
                                  onChange={(e) =>
                                    updateStaffDraft(
                                      member.id,
                                      "role",
                                      e.target.value,
                                    )
                                  }
                                  disabled={busy || member.is_me}
                                  aria-label="Role"
                                >
                                  {Object.entries(ROLE_LABELS).map(
                                    ([value, label]) => (
                                      <option key={value} value={value}>
                                        {value === "owner" ||
                                        value === "cashier"
                                          ? t(`role.${value}`)
                                          : label}
                                      </option>
                                    ),
                                  )}
                                </select>
                              </td>

                              <td data-label="Status">
                                <label className="checkbox-row">
                                  <input
                                    type="checkbox"
                                    checked={draft.is_active}
                                    onChange={(e) =>
                                      updateStaffDraft(
                                        member.id,
                                        "is_active",
                                        e.target.checked,
                                      )
                                    }
                                    disabled={busy || member.is_me}
                                  />
                                  <span>
                                    {draft.is_active ? "Active" : "Inactive"}
                                  </span>
                                </label>
                              </td>

                              <td data-label="Joined">
                                {member.created_at
                                  ? joinedFormat.format(
                                      new Date(member.created_at),
                                    )
                                  : "—"}
                              </td>

                              <td data-label="Actions" className="row-actions">
                                <button
                                  type="button"
                                  className="btn btn-primary btn-small"
                                  onClick={() => handleStaffSave(member)}
                                  disabled={!changed || busy}
                                >
                                  {busy ? "Saving..." : "Save"}
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          )}

          {/* ================= MY ACCOUNT ================= */}
          {tab === "account" && (
            <div className="form-card">
              <Notice notice={tabNotice} />

              <form
                className="product-form"
                onSubmit={handlePasswordSubmit}
                noValidate
              >
                <fieldset disabled={changingPassword} style={FIELDSET_STYLE}>
                  <section className="form-section">
                    <h3>{t("settings.account.title")}</h3>{" "}
                    <p className="section-note">
                      {t("settings.account.signedIn")}{" "}
                      <strong>{user?.email}</strong> ({t("role.owner")}).{" "}
                    </p>
                  </section>

                  <section className="form-section">
                    <h3>{t("settings.account.changePassword")}</h3>
                    <div className="form-grid">
                      <div className="field">
                        <label htmlFor="pw-new">
                          {t("settings.account.newPassword")}
                        </label>{" "}
                        <input
                          id="pw-new"
                          type={showPasswords ? "text" : "password"}
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          autoComplete="new-password"
                        />
                        <small className="hint">
                          {t("settings.account.passwordHint")}
                        </small>{" "}
                      </div>

                      <div className="field">
                        <label htmlFor="pw-confirm">
                          {t("settings.account.confirmPassword")}
                        </label>
                        <input
                          id="pw-confirm"
                          type={showPasswords ? "text" : "password"}
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          autoComplete="new-password"
                        />
                      </div>
                    </div>

                    <label className="checkbox-row">
                      <input
                        type="checkbox"
                        checked={showPasswords}
                        onChange={(e) => setShowPasswords(e.target.checked)}
                      />
                      <span>{t("settings.account.showPasswords")}</span>{" "}
                    </label>
                  </section>
                </fieldset>

                <div className="form-actions" style={ACTIONS_STYLE}>
                  <SaveButton
                    saving={changingPassword}
                    disabled={!newPassword && !confirmPassword}
                  >
                    Change password
                  </SaveButton>
                </div>
              </form>
            </div>
          )}
        </>
      )}
    </div>
  );
}
