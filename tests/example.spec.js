// @ts-check
import { test, expect } from "@playwright/test";

// Routes from src/App.jsx that are wrapped in ProtectedRoute.
const PROTECTED_ROUTES = [
  "/dashboard",
  "/billing",
  "/sales",
  "/returns",
  "/products",
  "/stock",
  "/reports",
  "/settings",
];

// Nothing here signs in or writes data. A fresh browser has no saved login.
test.describe("Clothify smoke tests (not signed in)", () => {
  test("app opens and lands on the login page without errors", async ({
    page,
  }) => {
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));

    await page.goto("/");

    // "/" matches the catch-all route -> /dashboard -> ProtectedRoute -> /login
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.locator("#email")).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("login page shows its main elements", async ({ page }) => {
    await page.goto("/login");

    await expect(page.locator(".brand-name")).toHaveText("Clothify");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

    await expect(page.locator("#email")).toBeEditable();
    await expect(page.locator("#email")).toHaveAttribute("type", "email");
    await expect(page.locator("#password")).toBeEditable();
    await expect(page.locator("#password")).toHaveAttribute("type", "password");
    await expect(page.locator("button.toggle-password")).toBeVisible();
    await expect(page.locator('button[type="submit"]')).toBeEnabled();
  });

  test("password show/hide button works", async ({ page }) => {
    await page.goto("/login");

    const password = page.locator("#password");
    const toggle = page.locator("button.toggle-password");

    await password.fill("not-a-real-password");
    await toggle.click();
    await expect(password).toHaveAttribute("type", "text");
    await toggle.click();
    await expect(password).toHaveAttribute("type", "password");
  });

  test("submitting an empty form shows an error and does not sign in", async ({
    page,
  }) => {
    await page.goto("/login");

    // Empty fields are rejected by the page itself before any request is sent.
    await page.locator('button[type="submit"]').click();

    await expect(page.getByRole("alert")).toBeVisible();
    await expect(page).toHaveURL(/\/login$/);
  });

  for (const route of PROTECTED_ROUTES) {
    test(`${route} redirects to the login page`, async ({ page }) => {
      await page.goto(route);

      await expect(page).toHaveURL(/\/login$/);
      await expect(page.locator("#email")).toBeVisible();
    });
  }

  test("an unknown address ends up on the login page", async ({ page }) => {
    await page.goto("/this-page-does-not-exist");

    await expect(page).toHaveURL(/\/login$/);
    await expect(page.locator("#email")).toBeVisible();
  });
});

// Pages that App.jsx wraps in ownerOnly(...). A cashier is sent to /dashboard.
const OWNER_ONLY_ROUTES = ["/products", "/stock", "/reports", "/settings"];

// Signs in through the real login form. Login.jsx sends a signed-in user to
// /dashboard when no other page was requested. Credentials come from the caller
// (always from environment variables) and are never written in this file.
/**
 * @param {import('@playwright/test').Page} page
 * @param {string} email
 * @param {string} password
 */
async function signInAs(page, email, password) {
  page.on("request", (request) => {
    const url = new URL(request.url());

    if (
      url.pathname.includes("/auth/v1/token") ||
      url.pathname.includes("/rest/v1/profiles")
    ) {
      console.log("[AUTH REQUEST]", url.pathname);
    }
  });

  page.on("response", (response) => {
    const url = new URL(response.url());

    if (
      url.pathname.includes("/auth/v1/token") ||
      url.pathname.includes("/rest/v1/profiles")
    ) {
      console.log("[AUTH RESPONSE]", response.status(), url.pathname);
    }
  });

  page.on("requestfailed", (request) => {
    const url = new URL(request.url());

    if (
      url.pathname.includes("/auth/v1/token") ||
      url.pathname.includes("/rest/v1/profiles")
    ) {
      console.log(
        "[AUTH REQUEST FAILED]",
        url.pathname,
        request.failure()?.errorText,
      );
    }
  });

  await page.goto("/login");
  await page.locator("#email").fill(email);
  await page.locator("#password").fill(password);
  await page.locator('button[type="submit"]').click();

  await expect(page).toHaveURL(/\/dashboard$/, {
    timeout: 15000,
  });
}
// Signs in with the test cashier from .env.test. These tests only read pages:
// they create, edit or delete nothing.
test.describe("Clothify cashier login", () => {
  const email = process.env.PLAYWRIGHT_TEST_EMAIL;
  const password = process.env.PLAYWRIGHT_TEST_PASSWORD;

  test.skip(
    !email || !password,
    "Set PLAYWRIGHT_TEST_EMAIL and PLAYWRIGHT_TEST_PASSWORD in .env.test",
  );

  /** @param {import('@playwright/test').Page} page */
  async function signIn(page) {
    await signInAs(page, email ?? "", password ?? "");
  }

  test("cashier can sign in and reaches the dashboard", async ({ page }) => {
    await signIn(page);

    // The login form is gone and the page was not sent back to /login.
    await expect(page.locator("#email")).toHaveCount(0);
    await expect(page).toHaveURL(/\/dashboard$/);
  });

  test("cashier cannot open owner-only pages", async ({ page }) => {
    await signIn(page);

    for (const route of OWNER_ONLY_ROUTES) {
      await page.goto(route);

      // ProtectedRoute sends a non-owner back to /dashboard, never to the page.
      await expect(page).toHaveURL(/\/dashboard$/);
      await expect(page.locator("#email")).toHaveCount(0);
    }
  });
});

// Signs in with the test owner from .env.test. These tests only read pages:
// they create, edit or delete nothing.
test.describe("Clothify owner login", () => {
  const email = process.env.PLAYWRIGHT_OWNER_EMAIL;
  const password = process.env.PLAYWRIGHT_OWNER_PASSWORD;

  test.skip(
    !email || !password,
    "Set PLAYWRIGHT_OWNER_EMAIL and PLAYWRIGHT_OWNER_PASSWORD in .env.test",
  );

  test("owner can sign in and reaches the dashboard", async ({ page }) => {
    await signInAs(page, email ?? "", password ?? "");

    await expect(page.locator("#email")).toHaveCount(0);
    await expect(page).toHaveURL(/\/dashboard$/);
  });

  for (const route of OWNER_ONLY_ROUTES) {
    test(`owner can open ${route} without being redirected`, async ({
      page,
    }) => {
      await signInAs(page, email ?? "", password ?? "");

      await page.goto(route);
      // The app checks the saved login and the profile before it decides to
      // redirect. Wait for that to finish, so a redirect cannot happen after
      // the checks below.
      await page.waitForLoadState("networkidle");
      await expect(page.locator(".page-loader")).toHaveCount(0);

      // Still on the requested page: not sent to /dashboard or /login.
      await expect(page).toHaveURL(new RegExp(`${route}$`));
      await expect(page.locator("#email")).toHaveCount(0);
    });
  }
});

// Products page (owner only). Read-only: these tests never open the Add or Edit
// form and never click Make active / Make inactive, so no product is changed.
// They use the products that already exist in the database. If there are none,
// the tests that need data skip with a message.
test.describe("Clothify Products page (owner, read-only)", () => {
  const email = process.env.PLAYWRIGHT_OWNER_EMAIL;
  const password = process.env.PLAYWRIGHT_OWNER_PASSWORD;

  test.skip(
    !email || !password,
    "Set PLAYWRIGHT_OWNER_EMAIL and PLAYWRIGHT_OWNER_PASSWORD in .env.test",
  );

  /** @param {import('@playwright/test').Page} page */
  async function openProducts(page) {
    await signInAs(page, email ?? "", password ?? "");
    await page.goto("/products");
    // The h1 is shown as soon as the page opens, so the loading text is
    // already on screen at this point. Wait until the product list has loaded.
    await expect(
      page.getByRole("heading", { level: 1, name: "Products" }),
    ).toBeVisible();
    await expect(page.getByText("Loading products...")).toHaveCount(0);

    return {
      search: page.locator('input[aria-label="Search products"]'),
      clearButton: page
        .locator(".search-box")
        .getByRole("button", { name: "Clear" }),
      filters: page.getByRole("group", { name: "Filter by status" }),
      table: page.locator("table.products-table"),
      rows: page.locator("table.products-table tbody tr"),
    };
  }

  /**
   * @param {import('@playwright/test').Locator} filters
   * @param {RegExp} name
   */
  async function filterCount(filters, name) {
    const text = await filters
      .getByRole("button", { name })
      .locator(".segment-count")
      .innerText();
    return Number(text);
  }

  test("owner can open the Products page", async ({ page }) => {
    await openProducts(page);

    await expect(page).toHaveURL(/\/products$/);
    await expect(page.locator("#email")).toHaveCount(0);
  });

  test("products table is visible with its columns", async ({ page }) => {
    const { filters, table, rows } = await openProducts(page);
    test.skip(
      (await filters.count()) === 0 || (await table.count()) === 0,
      "No active products exist to show in the table",
    );

    await expect(table).toBeVisible();
    await expect(table.locator("thead th")).toContainText([
      "Product ID",
      "Product",
      "Category",
      "Price",
      "Total stock",
      "Status",
      "Actions",
    ]);
    expect(await rows.count()).toBeGreaterThan(0);
  });

  test("search field finds an existing product", async ({ page }) => {
    const { search, table, rows } = await openProducts(page);
    test.skip(
      (await table.count()) === 0,
      "No active products exist to search for",
    );

    await expect(search).toBeVisible();
    await expect(search).toBeEditable();

    // Use the name of the first product already in the list.
    const name = (
      await rows
        .first()
        .locator('td[data-label="Product"] .cell-title')
        .textContent()
    )?.trim();
    expect(name).toBeTruthy();

    await search.fill(name ?? "");

    const matching = rows.filter({
      has: page.locator(".cell-title", { hasText: name ?? "" }),
    });
    await expect(matching.first()).toBeVisible();
    await expect(page.locator("p.result-count")).toContainText("Showing");
  });

  test("clear search restores the full list", async ({ page }) => {
    const { search, clearButton, table, rows } = await openProducts(page);
    test.skip(
      (await table.count()) === 0,
      "No active products exist to search for",
    );

    const before = await rows.count();
    const name = (
      await rows
        .first()
        .locator('td[data-label="Product"] .cell-title')
        .textContent()
    )?.trim();

    await search.fill(name ?? "");
    await expect(clearButton).toBeVisible();
    await clearButton.click();

    await expect(search).toHaveValue("");
    await expect(clearButton).toHaveCount(0);
    await expect(rows).toHaveCount(before);
  });

  test("Active, Inactive and All filters work", async ({ page }) => {
    const { filters, table, rows } = await openProducts(page);
    test.skip((await filters.count()) === 0, "There are no products yet");

    const active = filters.getByRole("button", { name: /^Active\b/ });
    const inactive = filters.getByRole("button", { name: /^Inactive\b/ });
    const all = filters.getByRole("button", { name: /^All\b/ });

    const activeCount = await filterCount(filters, /^Active\b/);
    const inactiveCount = await filterCount(filters, /^Inactive\b/);
    const allCount = await filterCount(filters, /^All\b/);
    expect(activeCount + inactiveCount).toBe(allCount);

    // The page opens on Active.
    await expect(active).toHaveAttribute("aria-pressed", "true");
    if (activeCount > 0) {
      await expect(rows).toHaveCount(activeCount);
      await expect(table.locator('td[data-label="Status"]')).toHaveText(
        Array(activeCount).fill("Active"),
      );
    } else {
      await expect(
        page.getByText("There are no active products."),
      ).toBeVisible();
    }

    // Inactive: only inactive products, or the empty message.
    await inactive.click();
    await expect(inactive).toHaveAttribute("aria-pressed", "true");
    await expect(active).toHaveAttribute("aria-pressed", "false");
    if (inactiveCount > 0) {
      await expect(rows).toHaveCount(inactiveCount);
      await expect(table.locator('td[data-label="Status"]')).toHaveText(
        Array(inactiveCount).fill("Inactive"),
      );
    } else {
      await expect(
        page.getByText("There are no inactive products."),
      ).toBeVisible();
    }

    // All: every product.
    await all.click();
    await expect(all).toHaveAttribute("aria-pressed", "true");
    await expect(rows).toHaveCount(allCount);

    // Back to Active.
    await active.click();
    await expect(active).toHaveAttribute("aria-pressed", "true");
    if (activeCount > 0) await expect(rows).toHaveCount(activeCount);
  });

  test("a search with no matches shows the empty message", async ({ page }) => {
    const { search, filters, table, rows } = await openProducts(page);
    test.skip((await filters.count()) === 0, "There are no products yet");

    const missing = "zzz-no-such-product-playwright";
    await search.fill(missing);

    await expect(
      page.getByRole("heading", { name: "No products found" }),
    ).toBeVisible();
    await expect(
      page.getByText(`Nothing matches "${missing}" in the active list.`),
    ).toBeVisible();
    await expect(table).toHaveCount(0);

    // "Show all products" only resets the search box and the filter on screen.
    await page.getByRole("button", { name: "Show all products" }).click();
    await expect(search).toHaveValue("");
    await expect(
      filters.getByRole("button", { name: /^All\b/ }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(await rows.count()).toBeGreaterThan(0);
  });
});

// Stock page (owner only). Read-only tests: never save stock adjustments.
test.describe("Clothify Stock page (owner, read-only)", () => {
  const email = process.env.PLAYWRIGHT_OWNER_EMAIL;
  const password = process.env.PLAYWRIGHT_OWNER_PASSWORD;

  test.skip(
    !email || !password,
    "Set PLAYWRIGHT_OWNER_EMAIL and PLAYWRIGHT_OWNER_PASSWORD in .env.test",
  );

  /** @param {import('@playwright/test').Page} page */
  async function openStock(page) {
    await signInAs(page, email ?? "", password ?? "");
    await page.goto("/stock");

    await expect(
      page.getByRole("heading", { level: 1, name: "Stock" }),
    ).toBeVisible();
    await expect(page.getByText("Loading stock...")).toHaveCount(0);

    return {
      search: page.locator('input[aria-label="Search stock"]'),
      filters: page.getByRole("group", { name: "Filter by stock status" }),
      table: page.locator("table.data-table.products-table"),
      rows: page.locator("table.data-table.products-table tbody tr"),
      tabs: page.getByRole("group", { name: "Choose a view" }),
    };
  }

  test("owner can open Stock and see summary cards", async ({ page }) => {
    await openStock(page);

    await expect(page).toHaveURL(/\/stock$/);
    await expect(page.locator("#email")).toHaveCount(0);

    await expect(page.getByText("Variants (sizes and colours)")).toBeVisible();
    await expect(page.getByText("Total units in stock")).toBeVisible();
    await expect(page.locator(".quick-grid .quick-card")).toHaveCount(4);
  });

  test("stock table displays its columns when variants exist", async ({
    page,
  }) => {
    const { table, rows } = await openStock(page);

    test.skip(
      (await rows.count()) === 0,
      "No product variants exist to display",
    );

    await expect(table).toBeVisible();
    await expect(table.locator("thead th")).toContainText([
      "Product",
      "SKU",
      "Size / colour",
      "Stock",
      "Low at",
      "Status",
      "Actions",
    ]);
  });

  test("stock search finds an existing variant", async ({ page }) => {
    const { search, rows } = await openStock(page);

    test.skip(
      (await rows.count()) === 0,
      "No product variants exist to search for",
    );

    const name = (
      await rows.first().locator(".cell-title").textContent()
    )?.trim();

    expect(name).toBeTruthy();
    await search.fill(name ?? "");

    await expect(
      rows
        .filter({ has: page.locator(".cell-title", { hasText: name ?? "" }) })
        .first(),
    ).toBeVisible();

    await expect(page.locator("p.result-count")).toContainText("Showing");
  });

  test("stock status filters work", async ({ page }) => {
    const { filters, rows } = await openStock(page);

    test.skip(
      (await filters.count()) === 0,
      "Stock status filters are unavailable",
    );

    const all = filters.getByRole("button", { name: /^All\b/ });
    const low = filters.getByRole("button", { name: /^Low stock\b/ });
    const out = filters.getByRole("button", { name: /^Out of stock\b/ });
    const inStock = filters.getByRole("button", { name: /^In stock\b/ });

    await all.click();
    await expect(all).toHaveAttribute("aria-pressed", "true");

    await low.click();
    await expect(low).toHaveAttribute("aria-pressed", "true");

    await out.click();
    await expect(out).toHaveAttribute("aria-pressed", "true");

    await inStock.click();
    await expect(inStock).toHaveAttribute("aria-pressed", "true");
  });

  test("clear search restores the stock list", async ({ page }) => {
    const { search, rows } = await openStock(page);

    test.skip(
      (await rows.count()) === 0,
      "No product variants exist to search",
    );

    const firstName = (
      await rows.first().locator(".cell-title").textContent()
    )?.trim();

    await search.fill(firstName ?? "");

    const clearButton = page
      .locator(".search-box")
      .getByRole("button", { name: "Clear" });

    await expect(clearButton).toBeVisible();
    await clearButton.click();

    await expect(search).toHaveValue("");
    await expect(clearButton).toHaveCount(0);
  });

  test("movement history tab opens without changing stock", async ({
    page,
  }) => {
    const { tabs } = await openStock(page);

    const historyTab = tabs.getByRole("button", {
      name: "Movement history",
    });

    await historyTab.click();
    await expect(historyTab).toHaveAttribute("aria-pressed", "true");

    await expect(page.locator("#sh-type")).toBeVisible();
    await expect(page.locator("#sh-from")).toBeVisible();
    await expect(page.locator("#sh-to")).toBeVisible();

    await expect(page.getByRole("heading", { name: "Stock" })).toBeVisible();
  });

  test("movement history type filter is available", async ({ page }) => {
    const { tabs } = await openStock(page);

    await tabs
      .getByRole("button", {
        name: "Movement history",
      })
      .click();

    const typeFilter = page.locator("#sh-type");
    await expect(typeFilter).toBeVisible();

    // Selecting a filter only reads the matching movement history.
    const options = await typeFilter.locator("option").count();
    expect(options).toBeGreaterThan(0);
  });

  test("Refresh button is available", async ({ page }) => {
    await openStock(page);

    const refresh = page.getByRole("button", { name: "Refresh" });
    await expect(refresh).toBeVisible();
    await expect(refresh).toBeEnabled();

    await refresh.click();
    await expect(page.getByText("Loading stock...")).toHaveCount(0);
  });
});

// Reports page (owner only). Read-only: these tests only change the date range
// and the Daily / Monthly view on screen. They never depend on the database
// holding bills: tests that need bills look for some (This month, then Financial
// year, then all dates) and skip with a message when there are none.
test.describe("Clothify Reports page (owner, read-only)", () => {
  const email = process.env.PLAYWRIGHT_OWNER_EMAIL;
  const password = process.env.PLAYWRIGHT_OWNER_PASSWORD;

  test.skip(
    !email || !password,
    "Set PLAYWRIGHT_OWNER_EMAIL and PLAYWRIGHT_OWNER_PASSWORD in .env.test",
  );

  // Amounts are formatted like "₹1,234.50". Only the shape is checked.
  const MONEY = /₹[\s\u00a0]?[\d,]+\.\d{2}/;

  /** @param {import('@playwright/test').Page} page */
  async function waitForReport(page) {
    // Wait for a finished report, not just for the loading text to be gone:
    // either the "No sales found" message or the Daily / Monthly buttons.
    await expect(
      page
        .getByRole("heading", { name: "No sales found" })
        .or(page.getByRole("group", { name: "Report type" })),
    ).toBeVisible();
  }

  /** @param {import('@playwright/test').Page} page */
  async function openReports(page) {
    await signInAs(page, email ?? "", password ?? "");
    await page.goto("/reports");
    await expect(
      page.getByRole("heading", { level: 1, name: "Reports" }),
    ).toBeVisible();
    await waitForReport(page);

    const presets = page.getByRole("group", { name: "Quick date ranges" });
    const reportType = page.getByRole("group", { name: "Report type" });
    return {
      refresh: page.getByRole("button", { name: "Refresh" }),
      presets,
      preset: (/** @type {string} */ name) =>
        presets.getByRole("button", { name, exact: true }),
      from: page.locator("#report-from"),
      to: page.locator("#report-to"),
      reportType,
      daily: reportType.getByRole("button", { name: "Daily", exact: true }),
      monthly: reportType.getByRole("button", { name: "Monthly", exact: true }),
      cards: page.locator(".quick-grid .form-card"),
      reportTable: page.locator("table.products-table", {
        has: page.getByRole("columnheader", { name: "Bills", exact: true }),
      }),
      bestTable: page.locator("table.products-table", {
        has: page.getByRole("columnheader", { name: "Rank", exact: true }),
      }),
    };
  }

  /**
   * Looks for a date range that has bills. Returns false when there are none.
   * @param {import('@playwright/test').Page} page
   * @param {Awaited<ReturnType<typeof openReports>>} r
   */
  async function findSales(page, r) {
    if ((await r.reportType.count()) > 0) return true;

    await r.preset("Financial year").click();
    await waitForReport(page);
    if ((await r.reportType.count()) > 0) return true;

    await r.from.fill("2000-01-01"); // every bill up to today
    await waitForReport(page);
    return (await r.reportType.count()) > 0;
  }

  /** @param {import('@playwright/test').Locator} cells */
  async function sumOf(cells) {
    const texts = await cells.allInnerTexts();
    return texts.reduce((sum, text) => sum + Number(text), 0);
  }

  test("owner can open Reports and see the heading", async ({ page }) => {
    await openReports(page);

    await expect(page).toHaveURL(/\/reports$/);
    await expect(page.locator("#email")).toHaveCount(0);
    await expect(page.getByText("Daily and monthly sales.")).toBeVisible();
  });

  test("quick date range buttons work", async ({ page }) => {
    const r = await openReports(page);

    for (const name of ["Today", "This month", "Financial year"]) {
      await expect(r.preset(name)).toBeVisible();
      await expect(r.preset(name)).toBeEnabled();
    }

    // The page opens on This month.
    await expect(r.preset("This month")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(r.from).toHaveValue(/^\d{4}-\d{2}-01$/);

    // Today: the two dates are the same day.
    await r.preset("Today").click();
    await expect(r.preset("Today")).toHaveAttribute("aria-pressed", "true");
    await expect(r.from).toHaveValue(await r.to.inputValue());

    // Financial year starts on 1 April.
    await r.preset("Financial year").click();
    await expect(r.preset("Financial year")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(r.from).toHaveValue(/^\d{4}-04-01$/);

    // Back to This month.
    await r.preset("This month").click();
    await expect(r.preset("This month")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(r.from).toHaveValue(/^\d{4}-\d{2}-01$/);
    await waitForReport(page);
  });

  test("From and To dates can be changed and an empty range shows no sales", async ({
    page,
  }) => {
    const r = await openReports(page);

    for (const input of [r.from, r.to]) {
      await expect(input).toBeVisible();
      await expect(input).toBeEditable();
      await expect(input).toHaveAttribute("type", "date");
    }

    // A range in the year 2000 has no bills in any Clothify database.
    // (To is set first so the page never asks for the whole history.)
    await r.to.fill("2000-01-02");
    await r.from.fill("2000-01-01");
    await expect(r.from).toHaveValue("2000-01-01");
    await expect(r.to).toHaveValue("2000-01-02");

    // Typed dates no longer match any quick range.
    for (const name of ["Today", "This month", "Financial year"]) {
      await expect(r.preset(name)).toHaveAttribute("aria-pressed", "false");
    }

    await waitForReport(page);
    await expect(
      page.getByRole("heading", { name: "No sales found" }),
    ).toBeVisible();
    await expect(
      page.getByText("There are no bills between these dates."),
    ).toBeVisible();

    // Nothing that needs bills is shown.
    await expect(r.reportType).toHaveCount(0);
    await expect(r.cards).toHaveCount(0);
    await expect(
      page.getByRole("heading", { name: "Best-selling products" }),
    ).toHaveCount(0);

    // This month puts the normal range back.
    await r.preset("This month").click();
    await expect(r.preset("This month")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(r.from).toHaveValue(/^\d{4}-\d{2}-01$/);
  });

  test("Refresh button is available and reloads the report", async ({
    page,
  }) => {
    const r = await openReports(page);

    await expect(r.refresh).toBeVisible();
    await expect(r.refresh).toBeEnabled();

    await r.refresh.click();
    await waitForReport(page);

    // The report loaded again without an error, and the button is usable.
    await expect(r.refresh).toBeEnabled();
    await expect(page.locator(".alert-error")).toHaveCount(0);
    await expect(
      page.getByRole("heading", { name: "No sales found" }).or(r.reportType),
    ).toBeVisible();
  });

  test("sales summary cards and report table show when bills exist", async ({
    page,
  }) => {
    const r = await openReports(page);
    test.skip(!(await findSales(page, r)), "No bills exist to report on");

    // Six summary cards with their labels.
    await expect(r.cards).toHaveCount(6);
    await expect(r.cards.locator(".section-note")).toHaveText([
      "Total sales",
      "Returns",
      "Net sales (after returns)",
      "Number of bills",
      "Paid on these bills (after refunds)",
      "Pending balance",
    ]);

    // Only the shape of the values is checked, never the amounts.
    const values = r.cards.locator("h2");
    for (const index of [0, 1, 2, 4, 5]) {
      await expect(values.nth(index)).toHaveText(MONEY);
    }
    await expect(values.nth(3)).toHaveText(/^\d+$/);
    const billCount = Number(await values.nth(3).innerText());
    expect(billCount).toBeGreaterThan(0);

    // The report table: its columns, at least one row, and the bills add up.
    await expect(r.reportTable).toBeVisible();
    await expect(r.reportTable.locator("thead th")).toHaveText([
      "Date",
      "Bills",
      "Sales",
      "Returns",
      "Net sales",
      "Paid",
      "Pending",
    ]);
    expect(await r.reportTable.locator("tbody tr").count()).toBeGreaterThan(0);
    expect(
      await sumOf(r.reportTable.locator('tbody td[data-label="Bills"]')),
    ).toBe(billCount);
  });

  test("Daily and Monthly report views switch", async ({ page }) => {
    const r = await openReports(page);
    test.skip(!(await findSales(page, r)), "No bills exist to report on");

    const billCount = Number(await r.cards.locator("h2").nth(3).innerText());
    const firstHeader = r.reportTable.locator("thead th").first();
    const firstCell = r.reportTable
      .locator("tbody tr")
      .first()
      .locator("td")
      .first();

    // Daily is the default view.
    await expect(r.daily).toHaveAttribute("aria-pressed", "true");
    await expect(r.monthly).toHaveAttribute("aria-pressed", "false");
    await expect(firstHeader).toHaveText("Date");
    await expect(firstCell).toHaveText(/^\d{2}-\d{2}-\d{4}$/);
    expect(
      await sumOf(r.reportTable.locator('tbody td[data-label="Bills"]')),
    ).toBe(billCount);

    // Monthly: one row per month, the same bills.
    await r.monthly.click();
    await expect(r.monthly).toHaveAttribute("aria-pressed", "true");
    await expect(r.daily).toHaveAttribute("aria-pressed", "false");
    await expect(firstHeader).toHaveText("Month");
    await expect(firstCell).toHaveText(/\d{4}$/);
    expect(
      await sumOf(r.reportTable.locator('tbody td[data-label="Bills"]')),
    ).toBe(billCount);

    // Back to Daily.
    await r.daily.click();
    await expect(r.daily).toHaveAttribute("aria-pressed", "true");
    await expect(firstHeader).toHaveText("Date");
  });

  test("Best-selling products shows a table or an empty message", async ({
    page,
  }) => {
    const r = await openReports(page);
    test.skip(!(await findSales(page, r)), "No bills exist to report on");

    await expect(
      page.getByRole("heading", { name: "Best-selling products" }),
    ).toBeVisible();

    // Wait until the best sellers have really loaded: the table or the
    // empty-state message.
    const emptyMessage = page.getByText(
      "No items were sold between these dates, after returns.",
    );
    await expect(r.bestTable.or(emptyMessage)).toBeVisible();
    await expect(page.locator(".alert-error")).toHaveCount(0);

    // When there are best sellers: ranked, at most 10, highest first.
    if ((await r.bestTable.count()) > 0) {
      await expect(r.bestTable.locator("thead th")).toHaveText([
        "Rank",
        "Product",
        "Product ID",
        "Sold (after returns)",
      ]);

      const rows = r.bestTable.locator("tbody tr");
      const count = await rows.count();
      expect(count).toBeGreaterThan(0);
      expect(count).toBeLessThanOrEqual(10);

      await expect(r.bestTable.locator('td[data-label="Rank"]')).toHaveText(
        Array.from({ length: count }, (_, index) => String(index + 1)),
      );

      const sold = (
        await r.bestTable.locator('td[data-label="Sold"]').allInnerTexts()
      ).map(Number);
      sold.forEach((quantity) => expect(quantity).toBeGreaterThan(0));
      expect(sold).toEqual([...sold].sort((a, b) => b - a));
    }
  });
});

// Dashboard (/dashboard). Read-only: these tests only look at the page and press
// Refresh. Card titles and messages are translated, so the tests use the page
// structure (cards, headings, tables, links) and never check amounts or names.
test.describe("Clothify Dashboard (read-only)", () => {
  const owner = {
    email: process.env.PLAYWRIGHT_OWNER_EMAIL,
    password: process.env.PLAYWRIGHT_OWNER_PASSWORD,
  };
  const cashier = {
    email: process.env.PLAYWRIGHT_TEST_EMAIL,
    password: process.env.PLAYWRIGHT_TEST_PASSWORD,
  };

  // Amounts are formatted like "₹1,234.50". Only the shape is checked.
  const MONEY = /₹[\s\u00a0]?[\d,]+\.\d{2}/;

  /**
   * Signs in (the login lands on /dashboard) and returns the dashboard parts.
   * Summary cards are <div class="quick-card">; the quick links are
   * <a class="quick-card">, so the two are never mixed up.
   * @param {import('@playwright/test').Page} page
   * @param {{ email?: string, password?: string }} credentials
   */
  async function openDashboard(page, credentials) {
    await signInAs(page, credentials.email ?? "", credentials.password ?? "");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

    return {
      refresh: page.getByRole("button", { name: "Refresh" }),
      summaryCards: page.locator("div.quick-card"),
      // A card shows its number in an <h2> only after it has loaded.
      values: page.locator("div.quick-card h2"),
      quickLinks: page.locator(".quick-grid a.quick-card"),
    };
  }

  test("owner sees the dashboard cards and the low-stock section", async ({
    page,
  }) => {
    test.skip(
      !owner.email || !owner.password,
      "Set PLAYWRIGHT_OWNER_EMAIL and PLAYWRIGHT_OWNER_PASSWORD in .env.test",
    );
    const r = await openDashboard(page, owner);

    // Owner cards: today's sales, total sales, returns, products, low stock.
    await expect(r.summaryCards).toHaveCount(5);
    await expect(r.values).toHaveCount(5); // waits until every card has loaded
    await expect(page.locator(".alert-error")).toHaveCount(0);
    for (const index of [0, 1, 2]) {
      await expect(r.values.nth(index)).toHaveText(MONEY);
    }
    await expect(r.values.nth(3)).toHaveText(/^\d+$/);
    await expect(r.values.nth(4)).toHaveText(/^\d+$/);
    await expect(r.quickLinks.first()).toBeVisible();

    // Low-stock section: a table of items, or a message when nothing is low.
    const lowTotal = Number(await r.values.nth(4).innerText());
    const section = page
      .locator(".form-card")
      .filter({ has: page.locator("h3") });
    await expect(section).toBeVisible();
    const lowTable = section.locator("table.products-table");
    await expect(lowTable.or(section.locator("p.section-note"))).toBeVisible();

    if ((await lowTable.count()) > 0) {
      await expect(lowTable.locator("thead th")).toHaveText([
        "Product",
        "Size / colour",
        "Stock",
        "Status",
      ]);

      const rows = lowTable.locator("tbody tr");
      const count = await rows.count();
      expect(count).toBeGreaterThan(0);
      expect(count).toBeLessThanOrEqual(5); // the dashboard shows at most 5
      expect(count).toBeLessThanOrEqual(lowTotal);

      // Lowest stock first, and the badge matches the stock.
      const stock = (
        await lowTable.locator('td[data-label="Stock"]').allInnerTexts()
      ).map(Number);
      expect(stock).toEqual([...stock].sort((a, b) => a - b));
      for (let index = 0; index < count; index += 1) {
        await expect(
          rows
            .nth(index)
            .locator(stock[index] <= 0 ? ".badge-danger" : ".badge-warn"),
        ).toBeVisible();
      }

      await expect(section.locator('a[href="/stock"]')).toBeVisible();
    } else {
      expect(lowTotal).toBe(0);
    }
  });

  test("cashier sees the dashboard without owner-only information", async ({
    page,
  }) => {
    test.skip(
      !cashier.email || !cashier.password,
      "Set PLAYWRIGHT_TEST_EMAIL and PLAYWRIGHT_TEST_PASSWORD in .env.test",
    );
    const r = await openDashboard(page, cashier);

    // Cashier cards: sales today, total sales, returns, products. No low-stock card.
    await expect(r.summaryCards).toHaveCount(4);
    await expect(r.values).toHaveCount(4);
    await expect(page.locator(".alert-error")).toHaveCount(0);
    for (const index of [0, 1, 2]) {
      await expect(r.values.nth(index)).toHaveText(MONEY);
    }
    await expect(r.values.nth(3)).toHaveText(/^\d+$/);

    // No "items to restock" table, and no quick link to an owner-only page.
    await expect(page.locator("table.products-table")).toHaveCount(0);
    await expect(r.quickLinks.first()).toBeVisible();
    for (const route of OWNER_ONLY_ROUTES) {
      await expect(page.locator(`.quick-grid a[href="${route}"]`)).toHaveCount(
        0,
      );
    }
  });

  test("Refresh button reloads the dashboard", async ({ page }) => {
    test.skip(
      !owner.email || !owner.password,
      "Set PLAYWRIGHT_OWNER_EMAIL and PLAYWRIGHT_OWNER_PASSWORD in .env.test",
    );
    const r = await openDashboard(page, owner);

    await expect(r.values).toHaveCount(5);
    await expect(r.refresh).toBeVisible();
    await expect(r.refresh).toBeEnabled();

    // Pressing Refresh must send a new request for the sales figures.
    const [response] = await Promise.all([
      page.waitForResponse(
        (res) =>
          res.url().includes("/rest/v1/sale_balances") &&
          res.request().method() === "GET",
      ),
      r.refresh.click(),
    ]);
    expect(response.ok()).toBe(true);

    // The cards load again without an error, and the button is usable again.
    await expect(r.values).toHaveCount(5);
    await expect(page.locator(".alert-error")).toHaveCount(0);
    await expect(r.refresh).toBeEnabled();
  });
});

// Billing page (owner and cashier). Read-only with respect to Supabase:
// these tests never save bills, create payments, or change stock.
test.describe("Clothify Billing page (read-only)", () => {
  const owner = {
    email: process.env.PLAYWRIGHT_OWNER_EMAIL,
    password: process.env.PLAYWRIGHT_OWNER_PASSWORD,
  };
  const cashier = {
    email: process.env.PLAYWRIGHT_TEST_EMAIL,
    password: process.env.PLAYWRIGHT_TEST_PASSWORD,
  };

  /**
   * @param {import('@playwright/test').Page} page
   * @param {{ email?: string, password?: string }} credentials
   */
  async function openBilling(page, credentials) {
    await signInAs(page, credentials.email ?? "", credentials.password ?? "");
    await page.goto("/billing");

    await expect(
      page.getByRole("heading", { level: 1, name: "Billing" }),
    ).toBeVisible();

    // The search field appears only after products and shop settings load.
    await expect(page.locator("#bill-search")).toBeVisible();
    await expect(page.locator(".alert-error")).toHaveCount(0);

    return {
      search: page.locator("#bill-search"),
      sections: page.locator("section.form-section"),
      customerName: page.locator("#cust-name"),
      customerPhone: page.locator("#cust-phone"),
      notes: page.locator("#bill-notes"),
      billDiscount: page.locator("#bill-discount"),
      formActions: page.locator(".form-actions"),
    };
  }

  test("owner can open Billing", async ({ page }) => {
    test.skip(
      !owner.email || !owner.password,
      "Set PLAYWRIGHT_OWNER_EMAIL and PLAYWRIGHT_OWNER_PASSWORD in .env.test",
    );

    await openBilling(page, owner);
    await expect(page).toHaveURL(/\/billing$/);
    await expect(page.locator("#email")).toHaveCount(0);
  });

  test("cashier can open Billing", async ({ page }) => {
    test.skip(
      !cashier.email || !cashier.password,
      "Set PLAYWRIGHT_TEST_EMAIL and PLAYWRIGHT_TEST_PASSWORD in .env.test",
    );

    await openBilling(page, cashier);
    await expect(page).toHaveURL(/\/billing$/);
    await expect(page.locator("#email")).toHaveCount(0);
  });

  test("Billing displays its main sections and empty cart totals", async ({
    page,
  }) => {
    const r = await openBilling(page, owner);
    test.skip(
      !owner.email || !owner.password,
      "Owner test credentials are unavailable",
    );

    await expect(r.sections).toHaveCount(4);
    await expect(r.search).toBeEditable();
    await expect(r.customerName).toBeVisible();
    await expect(r.customerPhone).toBeVisible();
    await expect(r.notes).toBeVisible();
    await expect(r.billDiscount).toBeVisible();

    // An empty cart has no item rows and all monetary totals start at zero.
    await expect(page.locator("input[aria-label='Quantity']")).toHaveCount(0);
    await expect(
      page.locator("input[aria-label='Item discount in rupees']"),
    ).toHaveCount(0);
    await expect(page.locator('[aria-live="polite"] h2')).toContainText(
      "₹0.00",
    );

    // Save Bill is visible but disabled while the cart is empty.
    const saveButton = r.formActions.getByRole("button", {
      name: /save bill/i,
    });
    await expect(saveButton).toBeVisible();
    await expect(saveButton).toBeDisabled();
  });

  test("product search displays a no-match message for an unknown query", async ({
    page,
  }) => {
    const r = await openBilling(page, owner);
    test.skip(
      !owner.email || !owner.password,
      "Owner test credentials are unavailable",
    );

    await r.search.fill("zzz-no-such-clothify-product-playwright");

    const searchSection = r.sections.first();
    await expect(searchSection.locator(".section-note").last()).toBeVisible();
    await expect(searchSection.locator("table.products-table")).toHaveCount(0);
  });

  test("customer details and bill discount fields are editable", async ({
    page,
  }) => {
    const r = await openBilling(page, owner);
    test.skip(
      !owner.email || !owner.password,
      "Owner test credentials are unavailable",
    );

    await expect(r.customerName).toBeEditable();
    await expect(r.customerPhone).toBeEditable();
    await expect(r.notes).toBeEditable();
    await expect(r.billDiscount).toBeEditable();

    // These are local form values only; nothing is submitted.
    await r.customerName.fill("Playwright Read Only Check");
    await r.customerPhone.fill("9000000000");
    await r.notes.fill("Temporary browser test");
    await r.billDiscount.fill("0");

    await expect(r.customerName).toHaveValue("Playwright Read Only Check");
    await expect(r.customerPhone).toHaveValue("9000000000");
    await expect(r.notes).toHaveValue("Temporary browser test");
    await expect(r.billDiscount).toHaveValue("0");
  });

  test("Add Payment displays editable payment fields without saving", async ({
    page,
  }) => {
    const r = await openBilling(page, owner);
    test.skip(
      !owner.email || !owner.password,
      "Owner test credentials are unavailable",
    );

    const addPayment = page.getByRole("button", {
      name: /add payment/i,
    });
    await expect(addPayment).toBeVisible();
    await addPayment.click();

    await expect(page.locator("#method-1")).toBeVisible();
    await expect(page.locator("#amount-1")).toBeVisible();
    await expect(page.locator("#ref-1")).toBeVisible();

    await expect(page.locator("#method-1")).toBeEditable();
    await expect(page.locator("#amount-1")).toBeEditable();
    await expect(page.locator("#ref-1")).toBeEditable();

    // Local UI interaction only. Never click Save Bill.
    await page.locator("#method-1").selectOption("upi");
    await page.locator("#amount-1").fill("100");
    await page.locator("#ref-1").fill("PLAYWRIGHT-READ-ONLY");

    await expect(page.locator("#method-1")).toHaveValue("upi");
    await expect(page.locator("#amount-1")).toHaveValue("100");
    await expect(page.locator("#ref-1")).toHaveValue("PLAYWRIGHT-READ-ONLY");

    await expect(
      r.formActions.getByRole("button", { name: /save bill/i }),
    ).toBeDisabled();
  });

  test("Clear Bill button is available without triggering it", async ({
    page,
  }) => {
    const r = await openBilling(page, owner);
    test.skip(
      !owner.email || !owner.password,
      "Owner test credentials are unavailable",
    );

    const clearButton = r.formActions.getByRole("button", {
      name: /clear bill/i,
    });

    await expect(clearButton).toBeVisible();
    await expect(clearButton).toBeEnabled();

    // Deliberately do not click Clear Bill or Save Bill.
  });
});

const returnsOwner = {
  email: process.env.PLAYWRIGHT_OWNER_EMAIL,
  password: process.env.PLAYWRIGHT_OWNER_PASSWORD,
};

const returnsCashier = {
  email: process.env.PLAYWRIGHT_TEST_EMAIL,
  password: process.env.PLAYWRIGHT_TEST_PASSWORD,
};

test.describe("Clothify Returns page (read-only)", () => {
  /**
   * @param {import('@playwright/test').Page} page
   * @param {{ email?: string, password?: string }} credentials
   */
  async function openReturns(page, credentials) {
    await signInAs(page, credentials.email ?? "", credentials.password ?? "");

    await page.goto("/returns");

    await expect(
      page.getByRole("heading", { level: 1, name: "Returns" }),
    ).toBeVisible();

    await expect(
      page.getByRole("group", { name: "Return type" }),
    ).toBeVisible();
  }

  test("owner can open Returns", async ({ page }) => {
    test.skip(
      !returnsOwner.email || !returnsOwner.password,
      "Owner test credentials are unavailable",
    );

    await openReturns(page, returnsOwner);
    await expect(page).toHaveURL(/\/returns$/);
    await expect(page.locator("#email")).toHaveCount(0);
  });

  test("cashier can open Returns", async ({ page }) => {
    test.skip(
      !returnsCashier.email || !returnsCashier.password,
      "Cashier test credentials are unavailable",
    );

    await openReturns(page, returnsCashier);
    await expect(page).toHaveURL(/\/returns$/);
    await expect(page.locator("#email")).toHaveCount(0);
  });

  test("Cash Refund is selected by default", async ({ page }) => {
    test.skip(
      !returnsOwner.email || !returnsOwner.password,
      "Owner test credentials are unavailable",
    );

    await openReturns(page, returnsOwner);

    const returnType = page.getByRole("group", {
      name: "Return type",
    });

    await expect(
      returnType.getByRole("button", { name: "Cash Refund" }),
    ).toHaveAttribute("aria-pressed", "true");

    await expect(
      page.getByRole("group", { name: "Choose a view" }),
    ).toBeVisible();

    await expect(
      page.getByRole("button", { name: "Overview", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
  });

  test("Cash Refund tabs switch between Overview, New return and History", async ({
    page,
  }) => {
    test.skip(
      !returnsOwner.email || !returnsOwner.password,
      "Owner test credentials are unavailable",
    );

    await openReturns(page, returnsOwner);

    const tabs = page.getByRole("group", { name: "Choose a view" });

    await tabs.getByRole("button", { name: "New return" }).click();

    await expect(
      page.getByRole("region", { name: "Find the original bill" }),
    ).toBeVisible();

    await tabs.getByRole("button", { name: "History" }).click();

    await expect(
      page.getByRole("searchbox", { name: "Search returns" }),
    ).toBeVisible();

    await tabs.getByRole("button", { name: "Overview" }).click();

    await expect(
      page.getByRole("region", { name: "Recent returns" }),
    ).toBeVisible();
  });

  test("New return displays the original bill search controls", async ({
    page,
  }) => {
    test.skip(
      !returnsOwner.email || !returnsOwner.password,
      "Owner test credentials are unavailable",
    );

    await openReturns(page, returnsOwner);

    await page
      .getByRole("group", { name: "Choose a view" })
      .getByRole("button", { name: "New return" })
      .click();

    await expect(
      page.getByRole("region", { name: "Find the original bill" }),
    ).toBeVisible();

    await expect(
      page.getByRole("searchbox", { name: "Invoice number" }),
    ).toBeEditable();

    await expect(page.getByRole("button", { name: "Find bill" })).toBeEnabled();
  });

  test("empty invoice search shows validation without searching", async ({
    page,
  }) => {
    test.skip(
      !returnsOwner.email || !returnsOwner.password,
      "Owner test credentials are unavailable",
    );

    await openReturns(page, returnsOwner);

    await page
      .getByRole("group", { name: "Choose a view" })
      .getByRole("button", { name: "New return" })
      .click();

    await page.getByRole("button", { name: "Find bill" }).click();

    await expect(page.getByRole("alert")).toContainText(
      "Type the invoice number to search.",
    );
  });

  test("History displays search and date filters", async ({ page }) => {
    test.skip(
      !returnsOwner.email || !returnsOwner.password,
      "Owner test credentials are unavailable",
    );

    await openReturns(page, returnsOwner);

    await page
      .getByRole("group", { name: "Choose a view" })
      .getByRole("button", { name: "History" })
      .click();

    await expect(
      page.getByRole("searchbox", { name: "Search returns" }),
    ).toBeVisible();

    await expect(page.getByLabel("From")).toBeVisible();
    await expect(page.getByRole("textbox", { name: "To" })).toBeVisible();
  });

  test("Overview period filters are available", async ({ page }) => {
    test.skip(
      !returnsOwner.email || !returnsOwner.password,
      "Owner test credentials are unavailable",
    );

    await openReturns(page, returnsOwner);

    const periods = page.getByRole("group", {
      name: "Choose a period",
    });

    await expect(periods.getByRole("button", { name: "Today" })).toBeVisible();

    await expect(
      periods.getByRole("button", { name: "Last 30 days" }),
    ).toBeVisible();

    await expect(
      periods.getByRole("button", { name: "All time" }),
    ).toBeVisible();

    await periods.getByRole("button", { name: "All time" }).click();

    await expect(
      periods.getByRole("button", { name: "All time" }),
    ).toHaveAttribute("aria-pressed", "true");
  });
});

test.describe("Clothify Exchange panel (read-only)", () => {
  const ownerEmail = process.env.PLAYWRIGHT_OWNER_EMAIL;
  const ownerPassword = process.env.PLAYWRIGHT_OWNER_PASSWORD;
  const cashierEmail = process.env.PLAYWRIGHT_TEST_EMAIL;
  const cashierPassword = process.env.PLAYWRIGHT_TEST_PASSWORD;

  async function openExchange(page, email, password) {
    test.skip(!email || !password, "Test credentials are not configured");

    await signInAs(page, email, password);
    await page.goto("/returns");

    await page
      .getByRole("button", {
        name: "Exchange",
        exact: true,
      })
      .click();
  }

  test("Owner can open the Exchange panel", async ({ page }) => {
    await openExchange(page, ownerEmail, ownerPassword);

    // Cash Refund search is hidden when Exchange is selected.
    await expect(
      page.getByPlaceholder("Invoice number, for example"),
    ).toBeHidden();

    // Exchange's own invoice search is visible.
    await expect(page.getByPlaceholder("Enter invoice number")).toBeVisible();

    await expect(
      page.getByRole("button", { name: /find bill/i }),
    ).toBeVisible();
  });

  test("Cashier can open the Exchange panel", async ({ page }) => {
    await openExchange(page, cashierEmail, cashierPassword);

    // Cash Refund search is hidden when Exchange is selected.
    await expect(
      page.getByPlaceholder("Invoice number, for example"),
    ).toBeHidden();

    // Exchange's own invoice search is visible.
    await expect(page.getByPlaceholder("Enter invoice number")).toBeVisible();

    await expect(
      page.getByRole("button", { name: /find bill/i }),
    ).toBeVisible();
  });

  test("Blank invoice search shows validation", async ({ page }) => {
    await openExchange(page, ownerEmail, ownerPassword);

    await page
      .getByRole("button", {
        name: /find bill/i,
      })
      .click();

    await expect(page.getByRole("alert")).toBeVisible();
  });

  test("Exchange History section is available", async ({ page }) => {
    await openExchange(page, ownerEmail, ownerPassword);

    await expect(
      page.getByRole("heading", { name: "Exchange history" }),
    ).toBeVisible();
  });
});
