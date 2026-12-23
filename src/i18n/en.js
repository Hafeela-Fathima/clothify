// English interface text.
// Keys are flat strings like "nav.dashboard". Add new keys here AND in ta.js.
const en = {
  // Language switcher
  "language.label": "Language",

  // Sidebar navigation
  "nav.dashboard": "Dashboard",
  "nav.billing": "Billing",
  "nav.products": "Products",
  "nav.stock": "Stock",
  "nav.sales": "Sales History",
  "nav.returns": "Returns",
  "nav.reports": "Reports",
  "nav.settings": "Settings",

  // Layout (sidebar and top bar)
  "layout.openMenu": "Open menu",
  "layout.closeMenu": "Close menu",
  "layout.mainNavigation": "Main navigation",
  "layout.defaultUserName": "User",

  // Roles (display text only; the stored role value never changes)
  "role.owner": "Owner",
  "role.cashier": "Cashier",

  // Sign out
  "auth.signOut": "Sign out",
  "auth.signingOut": "Signing out...",
  // Login page
  "login.brandHeadline": "Billing and stock, made simple for your shop.",
  "login.brandPoint1": "Fast billing with GST or non-GST invoices",
  "login.brandPoint2": "Stock tracked by size and colour",
  "login.brandPoint3": "Daily and monthly sales reports",
  "login.brandFooter": "Shop Billing & Inventory",
  "login.welcome": "Welcome back",
  "login.subtitle": "Sign in to your Clothify account",
  "login.email": "Email",
  "login.password": "Password",
  "login.passwordPlaceholder": "Enter your password",
  "login.showPassword": "Show password",
  "login.hidePassword": "Hide password",
  "login.signIn": "Sign in",
  "login.signingIn": "Signing in...",
  "login.help":
    "Forgot your password or need an account? Please contact the shop owner.",
  "login.loading": "Loading",

  // Login errors
  "login.error.missingFields": "Please enter both your email and password.",
  "login.error.invalidCredentials":
    "Incorrect email or password. Please try again.",
  "login.error.emailNotConfirmed":
    "This account's email is not confirmed yet. Please contact the shop owner.",
  "login.error.rateLimit":
    "Too many attempts. Please wait a minute and try again.",
  "login.error.network":
    "Cannot reach the server. Please check your internet connection.",
  "login.error.generic":
    "Something went wrong while signing in. Please try again.",
  "login.error.profileLoad":
    "We could not load your account details. Please check your connection and try again.",
  "login.error.notSetUp":
    "Your account has not been set up yet. Please contact the shop owner.",
  "login.error.deactivated":
    "This account has been deactivated. Please contact the shop owner.",
  // Settings page
  "settings.title": "Settings",
  "settings.tab.shop": "Shop",
  "settings.tab.billing": "GST & billing",
  "settings.tab.staff": "Staff",
  "settings.tab.account": "Account",
  "settings.shopDetails": "Shop details",
  // ===== Settings (expanded) =====
  "settings.subtitle":
    "Shop details, GST and billing rules, staff and your account.",
  "settings.problems": "Please fix these problems:",
  "settings.shop.printedNote":
    "These details are printed on every new invoice.",
  "settings.shop.englishNote":
    "Shop name and address are printed on invoices exactly as you type them. Enter them in English if you want the whole invoice to stay in English.",
  "settings.shop.gstinHint": "Needed when GST billing is turned on.",
  "settings.shop.stateCodeHint":
    "Must match the first two digits of the GSTIN.",
  "settings.billingRules": "Billing rules",
  "settings.gst.enableTitle": "Turn on GST billing.",
  "settings.gst.enableText":
    "New bills show the taxable amount and CGST + SGST (or IGST). When this is off, bills show only the plain total.",
  "settings.gst.inclTitle": "Prices already include GST.",
  "settings.gst.inclText":
    "Untick if your price tags are without GST and the tax should be added on top. This only matters when GST billing is on.",
  "settings.gst.needsShopDetails":
    "Add your GSTIN and state code in the {tab} tab and save them first. GST bills cannot be created without them.",
  "settings.prefix.label": "Invoice prefix *",
  "settings.prefix.example": "Example invoice number:",
  "settings.discount.label": "Cashier discount limit (%) *",
  "settings.discount.hint":
    "The most discount a cashier can give on one bill. The owner has no limit.",
  "settings.confirmTitle": "Please confirm these changes",
  "settings.staff.intro":
    "To add a new person, create their login in Supabase (Authentication, then Users, then Add user). They appear here as a Cashier, and you can then set their name and role.",
  "settings.staff.noEmails":
    "Emails are not shown here, so give each person a clear name.",
  "settings.staff.confirmOwner":
    "Make {name} an Owner?\n\nOwners can see and change everything, including prices, stock, reports and settings.",
  "settings.staff.confirmInactive":
    "Make {name} inactive?\n\nThey will no longer be able to use the app. Their past bills stay safe, and you can activate them again any time.",
  "settings.account.title": "My account",
  "settings.account.signedIn": "Signed in as",
  "settings.account.changePassword": "Change password",
  "settings.account.newPassword": "New password *",
  "settings.account.confirmPassword": "Confirm new password *",
  "settings.account.passwordHint": "At least 8 characters.",
  "settings.account.showPasswords": "Show passwords",

  // ===== Settings messages (matched by their exact English text) =====
  "settings.msg.shopSaved":
    "Shop details saved. They will appear on new invoices.",
  "settings.msg.billingSaved":
    "GST and billing settings saved. New bills will use them.",
  "settings.msg.passwordChanged": "Your password has been changed.",
  "settings.msg.staffSaved":
    "Saved changes for {name}. A role or status change reaches their menu the next time they sign in.",
  "settings.msg.shopNameRequired": "Shop name is required.",
  "settings.msg.shopNameLong":
    "Shop name is too long (maximum 100 characters).",
  "settings.msg.addressLong": "Address is too long (maximum 300 characters).",
  "settings.msg.phoneInvalid":
    "Phone can only have numbers, spaces and + - ( ) (maximum 20 characters).",
  "settings.msg.gstinRequired":
    "GSTIN is required when GST billing is turned on.",
  "settings.msg.gstinInvalid":
    "GSTIN is not valid. It has 15 characters, for example 33AAAAA0000A1Z5.",
  "settings.msg.stateRequired":
    "State code is required when GST billing is turned on.",
  "settings.msg.stateFormat":
    "State code must be 2 digits, for example 33 for Tamil Nadu.",
  "settings.msg.stateMismatch":
    "The state code ({code}) must match the first two digits of the GSTIN ({gstin}).",
  "settings.msg.prefixInvalid":
    "Invoice prefix must be 1 to 10 letters or numbers, for example INV.",
  "settings.msg.discountRequired":
    "Enter the cashier discount limit (0 to 100).",
  "settings.msg.discountRange":
    "The cashier discount limit must be a number from 0 to 100 (up to 2 decimals).",
  "settings.msg.warnGstOn":
    "GST billing will be turned ON. Every new bill will be a GST bill, with CGST and SGST (or IGST) shown separately.",
  "settings.msg.warnGstOff":
    "GST billing will be turned OFF. New bills will show only the plain total, without a GST breakup.",
  "settings.msg.warnInclusive":
    "Prices will be treated as INCLUDING GST on new GST bills.",
  "settings.msg.warnExclusive":
    "Prices will be treated as EXCLUDING GST on new GST bills. GST is added on top, so customers pay more for the same price tag.",
  "settings.msg.warnPrefix":
    "New bills will use the prefix {prefix}, and their numbering starts again at 000001. Existing invoices keep their numbers.",
  "settings.msg.warnSaved": "Bills that are already saved do not change.",
  "settings.msg.choosePerson": "Please choose a person.",
  "settings.msg.nameRequired": "Name is required.",
  "settings.msg.nameLong": "Name is too long (maximum 100 characters).",
  "settings.msg.roleInvalid": "Role must be Owner or Cashier.",
  "settings.msg.selfLockout":
    "You cannot remove your own owner access or make your own account inactive.",
  "settings.msg.lastOwner": "There must always be at least one active owner.",
  "settings.msg.personNotFound": "This person could not be found.",
  "settings.msg.noPermissionPerson":
    "You do not have permission to change this person.",
  "settings.msg.pwShort": "The new password must have at least 8 characters.",
  "settings.msg.pwLong":
    "The new password is too long (maximum 72 characters).",
  "settings.msg.pwMismatch": "The two passwords do not match.",
  "settings.msg.pwWeak":
    "That password is too weak. Use at least 8 characters with a mix of letters and numbers.",
  "settings.msg.pwSame":
    "The new password must be different from your current one.",
  "settings.msg.pwReauth":
    "For safety, please sign out, sign in again, and then change your password.",
  "settings.msg.discountBetween":
    "The cashier discount limit must be between 0 and 100.",
  "settings.msg.valueNotAllowed":
    "One of the values is not allowed. Please check the form.",
  "settings.msg.noPermission": "You do not have permission to change this.",
  "settings.msg.noPermissionShop":
    "You do not have permission to change the shop settings.",
  "settings.msg.somethingWrong": "Something went wrong. Please try again.",

  // ===== Dashboard =====
  "dashboard.welcome": "Welcome, {name}",
  "dashboard.glanceOwner": "Your shop at a glance.",
  "dashboard.glanceCashier": "Your bills at a glance.",
  "dashboard.todaySales": "Today's Sales",
  "dashboard.mySalesToday": "My Sales Today",
  "dashboard.totalSales": "Total Sales",
  "dashboard.myTotalSales": "My Total Sales",
  "dashboard.totalReturns": "Total Returns",
  "dashboard.returnsOnMyBills": "Returns on My Bills",
  "dashboard.totalProducts": "Total Products",
  "dashboard.lowStockAlerts": "Low Stock Alerts",
  "dashboard.billOne": "{count} bill",
  "dashboard.billMany": "{count} bills",
  "dashboard.afterReturns": "After returns: {amount}",
  "dashboard.withReturns": "{bills} with returns",
  "dashboard.productsDetail": "{active} active · {inactive} inactive",
  "dashboard.lowStockDetail": "{outOfStock} out of stock · {low} low",
  "dashboard.itemsToRestock": "Items to restock",
  "dashboard.noLowItems": "No items are low on stock.",
  "dashboard.outOfStock": "Out of stock",
  "dashboard.lowStock": "Low stock",
  "dashboard.viewStockOne": "View stock ({total} alert)",
  "dashboard.viewStockMany": "View stock ({total} alerts)",
  "dashboard.loading": "Loading...",
  "dashboard.desc.billing": "Create bills and take payments",
  "dashboard.desc.products": "Add and edit products and SKUs",
  "dashboard.desc.stock": "Stock by size and colour",
  "dashboard.desc.sales": "Past bills, payments and returns",
  "dashboard.desc.returns": "Take items back and refund customers",
  "dashboard.desc.reports": "Daily and monthly reports",
  "dashboard.desc.settings": "Shop details, GST and users",

  // ===== Billing =====
  "billing.subtitle": "Create bills and take payments.",
  "billing.gstNotReadyAlert":
    "GST is on, but the shop GSTIN or state code is not set. Bills cannot be saved until the owner sets them.",
  "billing.problem.gstNotReady":
    "GST is on, but the shop GSTIN or state code is not set.",
  "billing.problem.noItems": "Add at least one item.",
  "billing.problem.fixItems": "Please fix the items marked in red.",
  "billing.problem.discountNegative": "The bill discount must be 0 or more.",
  "billing.problem.discountTooBig":
    "The bill discount is more than the bill amount.",
  "billing.problem.discountLimit":
    "A discount of more than {max}% needs the owner. This bill has {percent}%.",
  "billing.problem.paymentAmount":
    "Enter an amount for every payment, or remove it.",
  "billing.problem.overpaid":
    "Payments are more than the total. Enter only the amount for this bill.",
  "billing.problem.customerNeeded":
    "Enter the customer name or phone for a bill that is not fully paid.",
  "billing.line.unavailable":
    "This item is no longer available. Please remove it.",
  "billing.line.quantity": "Enter a whole quantity of 1 or more.",
  "billing.line.stock": "Only {stock} in stock.",
  "billing.line.discountNegative": "Discount must be 0 or more.",
  "billing.line.discountTooBig": "Discount is more than the price.",
  "billing.line.unavailableName": "Unavailable item",
  "billing.oldBill.title": "This bill was NOT newly saved.",
  "billing.oldBill.text":
    "An earlier attempt had already saved the bill below. If it is the same sale, press Clear bill. If it is a different sale, press Save bill again.",
  "billing.totalLabel": "Total",
  "billing.paid": "Paid",
  "billing.paidNow": "Paid now",
  "billing.balance": "Balance",
  "billing.loadingInvoice": "Loading invoice...",
  "billing.invoiceLoadFailed":
    "The bill is saved, but the invoice could not be loaded.",
  "billing.clearConfirm": "Clear this bill?",
  "billing.clearConfirmRetry":
    "This bill may already be saved. Check the sales records before billing these items again. Clear anyway?",
  "billing.addItems": "Add items",
  "billing.searchLabel": "Search by name, SKU, size or colour",
  "billing.noMatches": "No matching items.",
  "billing.showing":
    "Showing {shown} of {total}. Type more to narrow the list.",
  "billing.billItems": "Bill items",
  "billing.noItemsYet": "No items yet. Search above and press Add.",
  "billing.col.product": "Product",
  "billing.col.sizeColour": "Size / colour",
  "billing.col.price": "Price",
  "billing.col.stock": "Stock",
  "billing.col.quantity": "Quantity",
  "billing.col.discountRupees": "Discount (₹)",
  "billing.col.discount": "Discount",
  "billing.col.amount": "Amount",
  "billing.customer": "Customer",
  "billing.customerNote":
    "Name or phone is required if the bill is not fully paid.",
  "billing.customerEnglishNote":
    "Customer name and notes are printed on the invoice exactly as you type them. Use English if the invoice must be in English.",
  "billing.name": "Name",
  "billing.phone": "Phone",
  "billing.customerGstin": "Customer GSTIN (optional)",
  "billing.stateCodeOptional": "State code (optional)",
  "billing.notesOptional": "Notes (optional)",
  "billing.discountPayment": "Discount and payment",
  "billing.billDiscount": "Discount on the whole bill (₹)",
  "billing.discountLimitHint":
    "Your limit for all discounts together is {max}%.",
  "billing.methodLabel": "Method",
  "billing.method.cash": "Cash",
  "billing.method.upi": "UPI",
  "billing.method.card": "Card",
  "billing.amountRupees": "Amount (₹)",
  "billing.reference": "Reference (optional)",
  "billing.addPaymentHint":
    "Add a payment only after you have received the money. Leave empty for an unpaid bill.",
  "billing.subtotal": "Subtotal",
  "billing.discount": "Discount",
  "billing.taxable": "Taxable amount",
  "billing.gstIncluded": "(included in prices)",
  "billing.btn.add": "Add",
  "billing.btn.remove": "Remove",
  "billing.btn.addPayment": "+ Add payment",
  "billing.btn.removePayment": "Remove payment",
  "billing.btn.clearBill": "Clear bill",
  "billing.btn.saveBill": "Save bill",
  "billing.btn.saving": "Saving...",
  "billing.btn.retrySave": "Retry save",
  "billing.btn.printBill": "Print Bill",
  "billing.btn.outOfStock": "Out of stock",
};

export default en;
