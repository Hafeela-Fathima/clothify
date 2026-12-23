import { supabase } from "../supabase";

/* =====================================================================
   Clothify - Product service
   All Supabase calls for products, variants and product IDs live here.

   Functions that talk to the database THROW an Error with a friendly,
   ready-to-show message. In a page, use:

     try { ... } catch (error) { setMessage(error.message) }
   ===================================================================== */

// Product IDs and SKUs: capital letters, numbers, hyphen, underscore.
export const CODE_PATTERN = /^[A-Z0-9][A-Z0-9_-]*$/;
export const DEFAULT_LOW_STOCK_LEVEL = 5;

const PRODUCT_SELECT = `
  id, product_code, name, category, brand, description,
  base_price, gst_rate, hsn_code, is_active, created_at,
  product_variants (
    id, sku, size, colour, selling_price,
    stock_qty, low_stock_level, is_active
  )
`;

/* ---------------------------------------------------------------------
   Small helpers
   --------------------------------------------------------------------- */

export function normalizeCode(value) {
  return String(value ?? "")
    .trim()
    .toUpperCase();
}

function text(value) {
  return String(value ?? "").trim();
}

function isBlank(value) {
  return value === null || value === undefined || String(value).trim() === "";
}

const SIZE_ORDER = [
  "XXS",
  "XS",
  "S",
  "M",
  "L",
  "XL",
  "XXL",
  "2XL",
  "XXXL",
  "3XL",
  "4XL",
  "5XL",
  "FREE",
  "FREE SIZE",
  "ONE SIZE",
];

function compareSizes(a, b) {
  const x = text(a).toUpperCase();
  const y = text(b).toUpperCase();
  const xi = SIZE_ORDER.indexOf(x);
  const yi = SIZE_ORDER.indexOf(y);

  if (xi !== -1 && yi !== -1) return xi - yi;
  if (xi !== -1) return -1;
  if (yi !== -1) return 1;

  const xn = Number(x);
  const yn = Number(y);
  if (!Number.isNaN(xn) && !Number.isNaN(yn)) return xn - yn;

  return x.localeCompare(y);
}

function compareVariants(a, b) {
  return (
    compareSizes(a.size, b.size) || text(a.colour).localeCompare(text(b.colour))
  );
}

// Turns a database row into an easier shape for the screens.
function normalizeProduct(row) {
  const { product_variants: rawVariants, ...product } = row;

  const variants = (rawVariants ?? [])
    .map((v) => ({
      ...v,
      selling_price: v.selling_price === null ? null : Number(v.selling_price),
      stock_qty: Number(v.stock_qty),
      low_stock_level: Number(v.low_stock_level),
    }))
    .sort(compareVariants);

  const activeVariants = variants.filter((v) => v.is_active);

  return {
    ...product,
    base_price: Number(product.base_price),
    gst_rate: Number(product.gst_rate),
    variants,
    variant_count: activeVariants.length,
    total_stock: activeVariants.reduce((sum, v) => sum + v.stock_qty, 0),
    low_stock_count: activeVariants.filter(
      (v) => v.stock_qty <= v.low_stock_level,
    ).length,
  };
}

// The price a customer pays for one variant (its own price, or the product price).
export function effectivePrice(product, variant) {
  return variant?.selling_price ?? product.base_price;
}

/* ---------------------------------------------------------------------
   Friendly error messages
   --------------------------------------------------------------------- */

function extractDuplicateValue(details) {
  // details looks like: Key (sku)=(P-0001-M-BLU) already exists.
  const match = /=\((.+?)\)\s+already exists/i.exec(details || "");
  return match ? match[1] : "";
}

function friendlyProductError(error) {
  const message = error?.message || "";
  const lower = message.toLowerCase();
  const details = error?.details || "";
  const code = error?.code || "";

  if (lower.includes("failed to fetch") || lower.includes("network")) {
    return "Cannot reach the server. Please check your internet connection.";
  }

  if (code === "23505") {
    const value = extractDuplicateValue(details);
    if (message.includes("products_product_code_key")) {
      return value
        ? `The product ID "${value}" is already used. Please choose a different ID.`
        : "This product ID is already used. Please choose a different ID.";
    }
    if (message.includes("product_variants_sku_key")) {
      return value
        ? `The SKU "${value}" is already used. Every variant needs its own SKU.`
        : "This SKU is already used. Every variant needs its own SKU.";
    }
    if (message.includes("size_colour")) {
      return "This product already has a variant with the same size and colour.";
    }
    return "This record already exists.";
  }

  if (code === "23514") {
    if (message.includes("products_product_code_format")) {
      return "The product ID can only use capital letters, numbers, hyphens and underscores (2 to 30 characters).";
    }
    if (message.includes("product_variants_sku_check")) {
      return "The SKU must be in capital letters, with no spaces at the start or end.";
    }
    if (message.includes("products_name_check"))
      return "Product name is required.";
    if (message.includes("products_base_price_check"))
      return "Selling price cannot be negative.";
    if (message.includes("products_gst_rate_check"))
      return "GST rate must be between 0 and 40.";
    if (message.includes("stock_qty"))
      return "Stock quantity cannot be negative.";
    if (
      message.includes("product_variants_size_check") ||
      message.includes("product_variants_colour_check")
    ) {
      return "Every variant needs a size and a colour.";
    }
    return "One of the values is not allowed. Please check the form.";
  }

  if (code === "22003") return "One of the numbers is too large.";
  if (code === "22P02") return "One of the numbers is not valid.";
  if (code === "42501") return "You do not have permission to do this.";

  // Messages we wrote ourselves inside the database functions and triggers.
  if (code === "P0001") return message;

  return "Something went wrong. Please try again.";
}

function fail(error) {
  console.error("[productService]", error);
  const friendly = new Error(friendlyProductError(error));
  friendly.original = error;
  throw friendly;
}

/* ---------------------------------------------------------------------
   Reading products
   --------------------------------------------------------------------- */

// Loads all products with their variants (newest first).
// Fine for a normal shop (up to about 1,000 products). We can add paging later.
export async function listProducts() {
  const { data, error } = await supabase
    .from("products")
    .select(PRODUCT_SELECT)
    .order("created_at", { ascending: false });

  if (error) fail(error);
  return (data ?? []).map(normalizeProduct);
}

// Search and filter on the products already loaded (instant, no extra request).
// status: 'active' | 'inactive' | 'all'
export function filterProducts(
  products,
  { search = "", status = "active" } = {},
) {
  const words = String(search).toLowerCase().split(/\s+/).filter(Boolean);

  return products.filter((product) => {
    if (status === "active" && !product.is_active) return false;
    if (status === "inactive" && product.is_active) return false;
    if (words.length === 0) return true;

    const haystack = [
      product.product_code,
      product.name,
      product.category,
      product.brand,
      product.description,
      ...product.variants.flatMap((v) => [v.sku, v.size, v.colour]),
    ]
      .join(" ")
      .toLowerCase();

    return words.every((word) => haystack.includes(word));
  });
}

// Loads ONE product with its variants and cost price (cost is owner-only).
export async function getProduct(id) {
  const [productResult, costResult] = await Promise.all([
    supabase.from("products").select(PRODUCT_SELECT).eq("id", id).maybeSingle(),
    supabase
      .from("product_costs")
      .select("cost_price")
      .eq("product_id", id)
      .maybeSingle(),
  ]);

  if (productResult.error) fail(productResult.error);
  if (!productResult.data) throw new Error("This product could not be found.");
  if (costResult.error) fail(costResult.error);

  return {
    ...normalizeProduct(productResult.data),
    cost_price: Number(costResult.data?.cost_price ?? 0),
  };
}

/* ---------------------------------------------------------------------
   Product IDs and SKUs
   --------------------------------------------------------------------- */

// Asks the database for the next unused product ID, for example "P-0007".
// Each call uses up one number, so call it once when the form opens,
// not on every keystroke.
export async function suggestProductCode() {
  const { data, error } = await supabase.rpc("next_product_code");
  if (error) fail(error);
  return data;
}

// Builds a SKU suggestion such as "P-0007-M-BLU" (pure function, no database).
export function suggestSku(productCode, size, colour) {
  const clean = (value) =>
    text(value)
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "");

  const parts = [
    normalizeCode(productCode),
    clean(size).slice(0, 6),
    clean(colour).slice(0, 3),
  ].filter(Boolean);

  return parts.join("-");
}

// Live "is this ID free?" checks for the form. The database still has the
// final say when saving, so these are only for quick feedback.
export async function isProductCodeAvailable(code) {
  const clean = normalizeCode(code);
  if (!clean) return false;

  const { data, error } = await supabase
    .from("products")
    .select("id")
    .eq("product_code", clean)
    .maybeSingle();

  if (error) fail(error);
  return !data;
}

export async function isSkuAvailable(sku) {
  const clean = normalizeCode(sku);
  if (!clean) return false;

  const { data, error } = await supabase
    .from("product_variants")
    .select("id")
    .eq("sku", clean)
    .maybeSingle();

  if (error) fail(error);
  return !data;
}

/* ---------------------------------------------------------------------
   Form shape (used by the Product form)

   {
     id, product_code, name, category, brand, description,
     base_price, cost_price, gst_rate, hsn_code, is_active,
     variants: [
       { id, sku, size, colour, selling_price,
         stock_qty, low_stock_level, is_active, skuTouched }
     ]
   }

   Input values are kept as strings while the person types.
   `skuTouched` is only for the screen: once the person types their own
   SKU, the form stops auto-suggesting one.
   --------------------------------------------------------------------- */

export function createEmptyVariant(lowStockLevel = DEFAULT_LOW_STOCK_LEVEL) {
  return {
    id: null,
    sku: "",
    size: "",
    colour: "",
    selling_price: "",
    stock_qty: "0",
    low_stock_level: String(lowStockLevel),
    is_active: true,
    skuTouched: false,
  };
}

export function createEmptyProductForm() {
  return {
    id: null,
    product_code: "",
    name: "",
    category: "",
    brand: "",
    description: "",
    base_price: "",
    cost_price: "",
    gst_rate: "0",
    hsn_code: "",
    is_active: true,
    variants: [],
  };
}

// Converts a loaded product (from getProduct) into form values for editing.
export function productToForm(product) {
  return {
    id: product.id,
    product_code: product.product_code,
    name: product.name,
    category: product.category ?? "",
    brand: product.brand ?? "",
    description: product.description ?? "",
    base_price: String(product.base_price),
    cost_price: String(product.cost_price ?? 0),
    gst_rate: String(product.gst_rate ?? 0),
    hsn_code: product.hsn_code ?? "",
    is_active: product.is_active,
    variants: product.variants.map((v) => ({
      id: v.id,
      sku: v.sku,
      size: v.size,
      colour: v.colour,
      selling_price: v.selling_price === null ? "" : String(v.selling_price),
      stock_qty: String(v.stock_qty),
      low_stock_level: String(v.low_stock_level),
      is_active: v.is_active,
      skuTouched: true,
    })),
  };
}

/* ---------------------------------------------------------------------
   Checking the form before saving
   --------------------------------------------------------------------- */

const MAX_MONEY = 10000000;

// Returns { valid: boolean, errors: string[] }
export function validateProductForm(form) {
  const errors = [];
  const isNew = !form.id;

  // Product ID (cannot be changed later, so only checked for new products)
  if (isNew) {
    const code = normalizeCode(form.product_code);
    if (!code) {
      errors.push("Product ID is required.");
    } else if (
      code.length < 2 ||
      code.length > 30 ||
      !CODE_PATTERN.test(code)
    ) {
      errors.push(
        "Product ID can only use capital letters, numbers, hyphens and underscores (2 to 30 characters).",
      );
    }
  }

  if (!text(form.name)) errors.push("Product name is required.");

  const price = Number(form.base_price);
  if (
    isBlank(form.base_price) ||
    !Number.isFinite(price) ||
    price < 0 ||
    price > MAX_MONEY
  ) {
    errors.push("Enter a valid selling price (0 or more).");
  }

  if (!isBlank(form.cost_price)) {
    const cost = Number(form.cost_price);
    if (!Number.isFinite(cost) || cost < 0 || cost > MAX_MONEY) {
      errors.push("Cost price must be 0 or more.");
    }
  }

  if (!isBlank(form.gst_rate)) {
    const gst = Number(form.gst_rate);
    if (!Number.isFinite(gst) || gst < 0 || gst > 40) {
      errors.push("GST rate must be between 0 and 40.");
    }
  }

  // Variants
  const variants = form.variants ?? [];
  if (variants.length === 0) {
    errors.push("Add at least one size and colour variant.");
  }

  const seenSkus = new Set();
  const seenCombos = new Set();

  variants.forEach((variant, index) => {
    const label = `Variant ${index + 1}`;
    const size = text(variant.size);
    const colour = text(variant.colour);

    if (!size) errors.push(`${label}: size is required.`);
    if (!colour) errors.push(`${label}: colour is required.`);

    const sku = normalizeCode(variant.sku);
    if (!variant.id) {
      if (!sku) {
        errors.push(`${label}: SKU is required.`);
      } else if (sku.length > 40 || !CODE_PATTERN.test(sku)) {
        errors.push(
          `${label}: SKU can only use capital letters, numbers, hyphens and underscores (up to 40 characters).`,
        );
      }
    }

    if (sku) {
      if (seenSkus.has(sku))
        errors.push(`${label}: the SKU "${sku}" is used twice in this form.`);
      seenSkus.add(sku);
    }

    if (size && colour) {
      const combo = `${size.toLowerCase()}|${colour.toLowerCase()}`;
      if (seenCombos.has(combo)) {
        errors.push(`${label}: ${size} / ${colour} is added twice.`);
      }
      seenCombos.add(combo);
    }

    if (!isBlank(variant.selling_price)) {
      const own = Number(variant.selling_price);
      if (!Number.isFinite(own) || own < 0 || own > MAX_MONEY) {
        errors.push(
          `${label}: the variant price must be 0 or more (or leave it empty).`,
        );
      }
    }

    // Opening stock is only set when a variant is first created.
    if (!variant.id && !isBlank(variant.stock_qty)) {
      const stock = Number(variant.stock_qty);
      if (!Number.isInteger(stock) || stock < 0 || stock > 1000000) {
        errors.push(`${label}: stock must be a whole number, 0 or more.`);
      }
    }

    if (!isBlank(variant.low_stock_level)) {
      const level = Number(variant.low_stock_level);
      if (!Number.isInteger(level) || level < 0 || level > 1000000) {
        errors.push(
          `${label}: low-stock level must be a whole number, 0 or more.`,
        );
      }
    }
  });

  return { valid: errors.length === 0, errors };
}

/* ---------------------------------------------------------------------
   Saving
   --------------------------------------------------------------------- */

function buildPayload(form) {
  const product = {
    id: form.id || null,
    product_code: normalizeCode(form.product_code),
    name: text(form.name),
    category: text(form.category),
    brand: text(form.brand),
    description: text(form.description),
    base_price: Number(form.base_price),
    cost_price: isBlank(form.cost_price) ? 0 : Number(form.cost_price),
    gst_rate: isBlank(form.gst_rate) ? 0 : Number(form.gst_rate),
    hsn_code: text(form.hsn_code),
    is_active: form.is_active !== false,
  };

  const variants = (form.variants ?? []).map((v) => {
    const row = {
      id: v.id || null,
      size: text(v.size),
      colour: text(v.colour),
      selling_price: isBlank(v.selling_price) ? null : Number(v.selling_price),
      low_stock_level: isBlank(v.low_stock_level)
        ? DEFAULT_LOW_STOCK_LEVEL
        : Number(v.low_stock_level),
      is_active: v.is_active !== false,
    };

    // SKU and opening stock are only sent for NEW variants.
    // For existing variants the database never changes them from this form.
    if (!v.id) {
      row.sku = normalizeCode(v.sku);
      row.stock_qty = isBlank(v.stock_qty) ? 0 : Number(v.stock_qty);
    }

    return row;
  });

  return { product, variants };
}

// Creates or updates a product with all its variants in one safe step.
// Returns the product's id.
export async function saveProduct(form) {
  const { valid, errors } = validateProductForm(form);
  if (!valid) {
    const validationError = new Error(errors[0]);
    validationError.validationErrors = errors;
    throw validationError;
  }

  const { product, variants } = buildPayload(form);

  const { data, error } = await supabase.rpc("save_product", {
    p_product: product,
    p_variants: variants,
  });

  if (error) fail(error);
  return data;
}

// Marks a product active or inactive (products are never deleted).
export async function setProductActive(id, isActive) {
  const { data, error } = await supabase
    .from("products")
    .update({ is_active: isActive })
    .eq("id", id)
    .select("id");

  if (error) fail(error);
  if (!data || data.length === 0) {
    throw new Error("You do not have permission to change this product.");
  }
}
