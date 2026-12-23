import {
  DashboardIcon,
  BillingIcon,
  ProductsIcon,
  StockIcon,
  SalesIcon,
  ReportsIcon,
  SettingsIcon,
} from "../components/Icons";

export const navItems = [
  {
    to: "/dashboard",
    label: "Dashboard",
    description: "Overview of your shop today",
    icon: DashboardIcon,
    roles: ["owner", "cashier"],
  },
  {
    to: "/billing",
    label: "Billing",
    description: "Create bills and take payments",
    icon: BillingIcon,
    roles: ["owner", "cashier"],
  },
  {
    to: "/products",
    label: "Products",
    description: "Add and edit products and SKUs",
    icon: ProductsIcon,
    roles: ["owner"],
  },
  {
    to: "/stock",
    label: "Stock",
    description: "Stock by size and colour",
    icon: StockIcon,
    roles: ["owner"],
  },
  {
    to: "/sales",
    label: "Sales History",
    description: "Past bills, payments and returns",
    icon: SalesIcon,
    roles: ["owner", "cashier"],
  },
  {
    to: "/returns",
    label: "Returns",
    description: "Take items back and refund customers",
    icon: SalesIcon,
    roles: ["owner", "cashier"],
  },
  {
    to: "/reports",
    label: "Reports",
    description: "Daily and monthly reports",
    icon: ReportsIcon,
    roles: ["owner"],
  },
  {
    to: "/settings",
    label: "Settings",
    description: "Shop details, GST and users",
    icon: SettingsIcon,
    roles: ["owner"],
  },
];
