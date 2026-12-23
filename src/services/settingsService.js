import { supabase } from "../supabase";

/* =====================================================================
   Clothify - Settings service
   Shop settings, staff accounts and "change my password".

   Functions that talk to the database THROW an Error with a friendly,
   ready-to-show message. In a page, use:

     try { ... } catch (error) { setMessage(error.validationErrors ?? [error.message]) }

   Security: the database decides who may do what. Only the owner can
   change shop_settings or other people's profiles. This file adds
   checks so mistakes are caught early with clear messages.
   ===================================================================== */

export const ROLE_LABELS = { owner: "Owner", cashier: "Cashier" };

// Standard 15-character Indian GSTIN, for example 33AAAAA0000A1Z5
export const GSTIN_PATTERN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const SETTINGS_COLUMNS =
  "id, shop_name, address, phone, gstin, state_code, gst_enabled, prices_include_gst, invoice_prefix, cashier_max_discount_percent, updated_at";

/* ---------------------------------------------------------------------
   Small helpers
   --------------------------------------------------------------------- */

function text(value) {
  return String(value ?? "").trim();
}

function isBlank(value) {
  return value === null || value === undefined || String(value).trim() === "";
}

function friendlySettingsError(error) {
  const message = (error?.message || "").toLowerCase();
  const code = error?.code || "";

  if (
    error?.name === "AuthRetryableFetchError" ||
    message.includes("failed to fetch") ||
    message.includes("network")
  ) {
    return "Cannot reach the server. Please check your internet connection.";
  }

  // Sign-in and password errors from Supabase Auth
  if (code === "weak_password") {
    return "That password is too weak. Use at least 8 characters with a mix of letters and numbers.";
  }
  if (code === "same_password")
    return "The new password must be different from your current one.";
  if (code === "reauthentication_needed") {
    return "For safety, please sign out, sign in again, and then change your password.";
  }
  if (error?.status === 429 || code === "over_request_rate_limit") {
    return "Too many attempts. Please wait a minute and try again.";
  }

  // Database errors
  if (code === "PGRST205" || code === "42P01") {
    return "A settings table is missing in the database. Please check that the migrations have been run.";
  }
  if (code === "23514") {
    if (message.includes("cashier_max_discount")) {
      return "The cashier discount limit must be between 0 and 100.";
    }
    return "One of the values is not allowed. Please check the form.";
  }
  if (code === "42501") return "You do not have permission to change this.";

  return "Something went wrong. Please try again.";
}

function fail(error) {
  console.error("[settingsService]", error);
  const friendly = new Error(friendlySettingsError(error));
  friendly.original = error;
  throw friendly;
}

function invalid(errors) {
  const list = Array.isArray(errors) ? errors : [errors];
  const error = new Error(list[0]);
  error.validationErrors = list;
  throw error;
}

async function getCurrentUserId() {
  const { data, error } = await supabase.auth.getSession();
  if (error) fail(error);
  return data.session?.user?.id ?? null;
}

/* ---------------------------------------------------------------------
   Shop settings (one row, id = 1)
   --------------------------------------------------------------------- */

function normalizeSettings(row) {
  return {
    shop_name: row.shop_name ?? "",
    address: row.address ?? "",
    phone: row.phone ?? "",
    gstin: row.gstin ?? "",
    state_code: row.state_code ?? "",
    gst_enabled: row.gst_enabled === true,
    prices_include_gst: row.prices_include_gst === true,
    invoice_prefix: row.invoice_prefix ?? "",
    cashier_max_discount_percent: Number(row.cashier_max_discount_percent ?? 0),
    updated_at: row.updated_at,
  };
}

// Loads the shop settings. Both the owner and cashiers can read them.
export async function getShopSettings() {
  const { data, error } = await supabase
    .from("shop_settings")
    .select(SETTINGS_COLUMNS)
    .eq("id", 1)
    .maybeSingle();

  if (error) fail(error);
  if (!data)
    throw new Error("The shop settings were not found in the database.");

  return normalizeSettings(data);
}

// Converts saved settings into form values (inputs work with text).
export function settingsToForm(settings) {
  return {
    shop_name: settings.shop_name,
    address: settings.address,
    phone: settings.phone,
    gstin: settings.gstin,
    state_code: settings.state_code,
    gst_enabled: settings.gst_enabled,
    prices_include_gst: settings.prices_include_gst,
    invoice_prefix: settings.invoice_prefix,
    cashier_max_discount_percent: String(settings.cashier_max_discount_percent),
  };
}

// Checks the form. Returns { valid, errors, values } where "values" are the
// cleaned values that will be saved.
export function validateShopSettingsForm(form) {
  const errors = [];

  const shopName = text(form.shop_name);
  const address = text(form.address);
  const phone = text(form.phone);
  const gstin = text(form.gstin).toUpperCase();
  const stateCode = text(form.state_code);
  const prefix = text(form.invoice_prefix).toUpperCase();
  const gstEnabled = form.gst_enabled === true;
  const pricesIncludeGst = form.prices_include_gst === true;

  if (!shopName) errors.push("Shop name is required.");
  else if (shopName.length > 100)
    errors.push("Shop name is too long (maximum 100 characters).");

  if (address.length > 300)
    errors.push("Address is too long (maximum 300 characters).");

  if (phone.length > 20 || !/^[0-9+()\-\s]*$/.test(phone)) {
    errors.push(
      "Phone can only have numbers, spaces and + - ( ) (maximum 20 characters).",
    );
  }

  // GSTIN and state code are only checked when GST billing is turned on.
  // When it is off they are optional: they can be empty or not finished yet.
  if (gstEnabled) {
    if (!gstin) {
      errors.push("GSTIN is required when GST billing is turned on.");
    } else if (!GSTIN_PATTERN.test(gstin)) {
      errors.push(
        "GSTIN is not valid. It has 15 characters, for example 33AAAAA0000A1Z5.",
      );
    }

    if (!stateCode) {
      errors.push("State code is required when GST billing is turned on.");
    } else if (!/^[0-9]{2}$/.test(stateCode)) {
      errors.push(
        "State code must be 2 digits, for example 33 for Tamil Nadu.",
      );
    }

    if (
      GSTIN_PATTERN.test(gstin) &&
      /^[0-9]{2}$/.test(stateCode) &&
      gstin.slice(0, 2) !== stateCode
    ) {
      errors.push(
        `The state code (${stateCode}) must match the first two digits of the GSTIN (${gstin.slice(0, 2)}).`,
      );
    }
  }

  if (!/^[A-Z0-9]{1,10}$/.test(prefix)) {
    errors.push(
      "Invoice prefix must be 1 to 10 letters or numbers, for example INV.",
    );
  }

  let discount = NaN;
  if (isBlank(form.cashier_max_discount_percent)) {
    errors.push("Enter the cashier discount limit (0 to 100).");
  } else {
    discount = Number(form.cashier_max_discount_percent);
    const hasTwoDecimals =
      Math.abs(discount * 100 - Math.round(discount * 100)) < 1e-9;
    if (
      !Number.isFinite(discount) ||
      discount < 0 ||
      discount > 100 ||
      !hasTwoDecimals
    ) {
      errors.push(
        "The cashier discount limit must be a number from 0 to 100 (up to 2 decimals).",
      );
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    values: {
      shop_name: shopName,
      address,
      phone,
      gstin,
      state_code: stateCode,
      gst_enabled: gstEnabled,
      prices_include_gst: pricesIncludeGst,
      invoice_prefix: prefix,
      cashier_max_discount_percent: discount,
    },
  };
}

// Lists the changes that deserve a "Are you sure?" before saving.
// Returns an array of plain-language warnings (empty if nothing risky changed).
export function getRiskyChanges(saved, form) {
  const warnings = [];
  const gstEnabled = form.gst_enabled === true;
  const pricesIncludeGst = form.prices_include_gst === true;
  const prefix = text(form.invoice_prefix).toUpperCase();

  if (saved.gst_enabled !== gstEnabled) {
    warnings.push(
      gstEnabled
        ? "GST billing will be turned ON. Every new bill will be a GST bill, with CGST and SGST (or IGST) shown separately."
        : "GST billing will be turned OFF. New bills will show only the plain total, without a GST breakup.",
    );
  }

  if (saved.prices_include_gst !== pricesIncludeGst) {
    warnings.push(
      pricesIncludeGst
        ? "Prices will be treated as INCLUDING GST on new GST bills."
        : "Prices will be treated as EXCLUDING GST on new GST bills. GST is added on top, so customers pay more for the same price tag.",
    );
  }

  if (saved.invoice_prefix !== prefix) {
    warnings.push(
      `New bills will use the prefix ${prefix || "(empty)"}, and their numbering starts again at 000001. Existing invoices keep their numbers.`,
    );
  }

  if (warnings.length > 0) {
    warnings.push("Bills that are already saved do not change.");
  }

  return warnings;
}

// Saves the shop settings (owner only). Returns the saved settings.
export async function saveShopSettings(form) {
  const { valid, errors, values } = validateShopSettingsForm(form);
  if (!valid) invalid(errors);

  const { data, error } = await supabase
    .from("shop_settings")
    .update({ ...values, updated_at: new Date().toISOString() })
    .eq("id", 1)
    .select(SETTINGS_COLUMNS);

  if (error) fail(error);
  if (!data || data.length === 0) {
    throw new Error("You do not have permission to change the shop settings.");
  }

  return normalizeSettings(data[0]);
}

/* ---------------------------------------------------------------------
   Staff (the profiles table)

   Logins are created with createCashier() below (the owner uses the
   "Add cashier" form in Settings). Every login gets a profile; this file
   lets the owner set the name, role and active status.

   A role or active change protects the database immediately, but the menu
   of someone who is already logged in updates the next time they sign in.
   --------------------------------------------------------------------- */

function normalizeStaff(row, myId) {
  return {
    id: row.id,
    full_name: row.full_name ?? "",
    email: row.email ?? "", // only available if the optional email migration is added
    has_email: "email" in row,
    role: row.role,
    role_label: ROLE_LABELS[row.role] ?? row.role,
    is_active: row.is_active === true,
    created_at: row.created_at,
    is_me: row.id === myId,
  };
}

// Lists everyone with a login (owner only; a cashier would only see themselves).
export async function listStaff() {
  const myId = await getCurrentUserId();

  let result = await supabase
    .from("profiles")
    .select("id, full_name, email, role, is_active, created_at")
    .order("created_at", { ascending: true });

  // The email column does not exist yet: load without it.
  // 42703 = PostgreSQL "undefined column"
  // PGRST204 = PostgREST "column not found in the schema cache"
  const missingColumn =
    result.error?.code === "42703" || result.error?.code === "PGRST204";
  if (missingColumn) {
    result = await supabase
      .from("profiles")
      .select("id, full_name, role, is_active, created_at")
      .order("created_at", { ascending: true });
  }

  if (result.error) fail(result.error);
  return (result.data ?? []).map((row) => normalizeStaff(row, myId));
}

// Changes a person's name, role and active status (owner only).
//   { id, fullName, role: 'owner' | 'cashier', isActive: true | false }
export async function updateStaff({ id, fullName, role, isActive }) {
  const name = text(fullName);
  if (!id) invalid("Please choose a person.");
  if (!name) invalid("Name is required.");
  if (name.length > 100) invalid("Name is too long (maximum 100 characters).");
  if (role !== "owner" && role !== "cashier")
    invalid("Role must be Owner or Cashier.");

  const myId = await getCurrentUserId();

  // You cannot lock yourself out.
  if (id === myId && (role !== "owner" || isActive !== true)) {
    invalid(
      "You cannot remove your own owner access or make your own account inactive.",
    );
  }

  const { data: current, error: currentError } = await supabase
    .from("profiles")
    .select("id, role, is_active")
    .eq("id", id)
    .maybeSingle();

  if (currentError) fail(currentError);
  if (!current) throw new Error("This person could not be found.");

  // There must always be at least one other active owner.
  const losingOwnerAccess =
    current.role === "owner" &&
    current.is_active &&
    (role !== "owner" || !isActive);
  if (losingOwnerAccess) {
    const { count, error: countError } = await supabase
      .from("profiles")
      .select("id", { count: "exact", head: true })
      .eq("role", "owner")
      .eq("is_active", true)
      .neq("id", id);

    if (countError) fail(countError);
    if (!count) invalid("There must always be at least one active owner.");
  }

  const { data, error } = await supabase
    .from("profiles")
    .update({ full_name: name, role, is_active: isActive === true })
    .eq("id", id)
    .select("id");

  if (error) fail(error);
  if (!data || data.length === 0) {
    throw new Error("You do not have permission to change this person.");
  }
}

/* ---------------------------------------------------------------------
   Adding a cashier (owner only)

   The login is created by the "create-cashier" Edge Function on Supabase's
   servers, NOT here. It checks that the caller is an active owner, creates
   a confirmed login, and always gives it the Cashier role. The browser never
   sees the service-role key, and the owner stays signed in (this page never
   calls sign-up).

   createCashier({ fullName, email, password, confirmPassword })
   Returns { id, email, full_name } of the new cashier.
   --------------------------------------------------------------------- */

// Turns the function's answer into a friendly Error.
function cashierError(error, body) {
  const code = body?.code ?? "";
  let message = "Something went wrong. Please try again.";

  if (code === "email_exists") {
    message = "A login with this email already exists.";
  } else if (code === "weak_password") {
    message =
      "That password is too weak. Use at least 8 characters with a mix of letters and numbers.";
  } else if (code === "invalid_input" && body?.error) {
    message = body.error;
  } else if (code === "forbidden") {
    message = "Only the shop owner can create cashier accounts.";
  } else if (code === "unauthorized" || error?.context?.status === 401) {
    message = "Your session has expired. Please sign in again.";
  } else if (error?.context?.status === 404) {
    message =
      "The create-cashier function has not been deployed in Supabase yet.";
  } else if (code === "server_error" && body?.error) {
    message = body.error;
  } else if (!code && error?.name !== "FunctionsHttpError") {
    // No answer came back, so the account may or may not have been created.
    message =
      "Cannot reach the server. The account may or may not have been created. Check the staff list before trying again.";
  }

  const friendly = new Error(message);
  friendly.original = error;
  return friendly;
}

export async function createCashier({
  fullName,
  email,
  password,
  confirmPassword,
}) {
  const name = text(fullName);
  const cleanEmail = text(email).toLowerCase();
  const pass = String(password ?? "");

  const errors = [];
  if (!name) errors.push("Name is required.");
  else if (name.length > 100)
    errors.push("Name is too long (maximum 100 characters).");

  if (!cleanEmail) errors.push("Email is required.");
  else if (cleanEmail.length > 254 || !EMAIL_PATTERN.test(cleanEmail))
    errors.push("Enter a valid email address.");

  if (pass.length < 8) {
    errors.push("The temporary password must have at least 8 characters.");
  } else if (pass.length > 72) {
    errors.push("The temporary password is too long (maximum 72 characters).");
  } else if (pass !== String(confirmPassword ?? "")) {
    errors.push("The two passwords do not match.");
  }

  if (errors.length > 0) invalid(errors);

  const { data, error } = await supabase.functions.invoke("create-cashier", {
    body: { full_name: name, email: cleanEmail, password: pass },
  });

  if (error) {
    let body = null;
    try {
      body = await error.context.json();
    } catch {
      // No readable answer (for example the connection failed).
    }
    // The password is never logged.
    console.error("[settingsService] create-cashier", error.name, body?.code);
    throw cashierError(error, body);
  }

  if (!data?.id) {
    throw new Error(
      "The server did not confirm the new account. Check the staff list before trying again.",
    );
  }

  return {
    id: data.id,
    email: data.email ?? cleanEmail,
    full_name: data.full_name ?? name,
  };
}

/* ---------------------------------------------------------------------
   My account
   --------------------------------------------------------------------- */

// Changes the password of the person who is logged in.
export async function changeMyPassword({ newPassword, confirmPassword }) {
  const password = String(newPassword ?? "");

  if (password.length < 8)
    invalid("The new password must have at least 8 characters.");
  if (password.length > 72)
    invalid("The new password is too long (maximum 72 characters).");
  if (password !== String(confirmPassword ?? ""))
    invalid("The two passwords do not match.");

  const { error } = await supabase.auth.updateUser({ password });
  if (error) fail(error);
}
