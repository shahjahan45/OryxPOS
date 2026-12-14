import {
  LayoutDashboard, ShoppingCart, Receipt, Package, Boxes, Truck, Users, Building2, Wallet, BarChart3, Settings,
  ScrollText, CreditCard, Home, Network, BellRing, Landmark, type LucideIcon,
} from "lucide-react";

export interface NavChild { href: string; label: string; perms?: string[] }
/** A sidebar entry. With `children` it opens a submenu; `href` is then the section's landing page. */
export interface NavItem { href: string; label: string; icon: LucideIcon; perms: string[]; group: string; children?: NavChild[] }

export const NAV: NavItem[] = [
  { href: "/home", label: "Home", icon: Home, perms: ["dashboard.view", "pos.sell"], group: "Overview" },
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, perms: ["dashboard.view"], group: "Overview" },
  { href: "/pos/home", label: "POS", icon: ShoppingCart, perms: ["pos.sell"], group: "Overview", children: [
    { href: "/pos/home", label: "POS home", perms: ["pos.sell"] },
    { href: "/pos/market", label: "Supermarket POS", perms: ["pos.sell"] },
    { href: "/pos", label: "Standard POS", perms: ["pos.sell"] },
  ] },
  { href: "/reminders", label: "Reminders", icon: BellRing, perms: ["dashboard.view", "pos.sell"], group: "Overview" },
  { href: "/sales", label: "Sales", icon: Receipt, perms: ["sales.view", "sales.view_own"], group: "Selling", children: [
    { href: "/sales", label: "Sales history" },
    { href: "/sales/quotations", label: "Quotations", perms: ["quotations.manage", "sales.view"] },
    { href: "/sales/digital-bills", label: "Digital bills", perms: ["sales.view"] },
    { href: "/sales/messages", label: "Communication log", perms: ["comms.view"] },
    { href: "/reports/daily-closing", label: "Daily closing", perms: ["reports.sales"] },
    { href: "/reports/shift-summary", label: "Cashier shifts", perms: ["reports.sales"] },
    { href: "/reports/cash-counts", label: "Cash count history", perms: ["reports.sales"] },
  ] },
  { href: "/customers", label: "Customers", icon: Users, perms: ["customers.view"], group: "Selling", children: [
    { href: "/customers", label: "All customers" },
    { href: "/customers/follow-ups", label: "Follow-ups", perms: ["customers.followup"] },
  ] },
  { href: "/registers", label: "Registers", icon: CreditCard, perms: ["registers.view", "pos.register"], group: "Selling" },
  { href: "/products", label: "Products", icon: Package, perms: ["products.view"], group: "Product setup", children: [
    { href: "/products", label: "All products" },
    { href: "/products/catalog", label: "Categories, brands & units" },
  ] },
  { href: "/inventory", label: "Stock", icon: Boxes, perms: ["inventory.view"], group: "Product setup", children: [
    { href: "/inventory", label: "Stock levels" },
    { href: "/inventory/adjustments", label: "Stock audit", perms: ["inventory.adjust", "inventory.view"] },
    { href: "/inventory/transfers", label: "Transfers", perms: ["inventory.transfer", "inventory.view"] },
  ] },
  { href: "/purchases", label: "Purchases", icon: Truck, perms: ["purchases.view"], group: "Buying", children: [
    { href: "/purchases", label: "Purchase history" },
    { href: "/purchases/new", label: "New purchase", perms: ["purchases.create"] },
    { href: "/purchases/orders", label: "Purchase orders" },
  ] },
  { href: "/suppliers", label: "Suppliers", icon: Building2, perms: ["suppliers.view"], group: "Buying" },
  { href: "/finance", label: "Cash & bank", icon: Landmark, perms: ["accounts.view", "cheques.manage", "assets.manage"], group: "Finance", children: [
    { href: "/finance", label: "Accounts", perms: ["accounts.view"] },
    { href: "/finance/cash-book", label: "Cash book", perms: ["accounts.view"] },
    { href: "/finance/cheques", label: "Cheques", perms: ["accounts.view", "cheques.manage"] },
    { href: "/finance/income", label: "Other income", perms: ["accounts.view"] },
    { href: "/finance/owner", label: "Owner capital", perms: ["accounts.view"] },
    { href: "/finance/assets", label: "Fixed assets", perms: ["accounts.view", "assets.manage"] },
  ] },
  { href: "/expenses", label: "Expenses", icon: Wallet, perms: ["expenses.view"], group: "Finance" },
  { href: "/reports", label: "Reports", icon: BarChart3, perms: ["reports.sales", "reports.financial", "reports.inventory", "purchases.view", "registers.view"], group: "Finance", children: [
    { href: "/reports", label: "All reports" },
    { href: "/reports/profit-loss", label: "Profit & loss", perms: ["reports.financial"] },
    { href: "/reports/sales-by-currency", label: "Sales by currency", perms: ["reports.sales"] },
    { href: "/reports/branch-comparison", label: "Branch comparison", perms: ["reports.financial"] },
  ] },
  { href: "/branches", label: "Branches", icon: Network, perms: ["branches.manage", "branches.all"], group: "Admin" },
  { href: "/settings", label: "Settings", icon: Settings, perms: ["settings.view", "users.view", "roles.manage", "branches.manage"], group: "Admin", children: [
    { href: "/settings", label: "Business", perms: ["settings.view"] },
    { href: "/settings/bill-designer", label: "Bill designer", perms: ["settings.view"] },
    { href: "/settings/printers", label: "Printers", perms: ["settings.view", "branches.manage"] },
    { href: "/settings/users", label: "Users & cashiers", perms: ["users.view"] },
    { href: "/settings/roles", label: "Roles & permissions", perms: ["roles.manage"] },
    { href: "/settings/system", label: "System & backup", perms: ["system.manage", "settings.view"] },
  ] },
  { href: "/audit", label: "Audit log", icon: ScrollText, perms: ["audit.view"], group: "Admin" },
];

/** Every page the user can open from the menu, flattened (for the command palette). */
export function navPages(perms: string[]) {
  const ok = (p?: string[]) => !p || p.some((x) => perms.includes(x));
  const out: { href: string; label: string; section: string; icon: LucideIcon }[] = [];
  for (const n of NAV) {
    if (!ok(n.perms)) continue;
    if (!n.children) out.push({ href: n.href, label: n.label, section: n.group, icon: n.icon });
    else for (const c of n.children) if (ok(c.perms)) out.push({ href: c.href, label: c.label === "All products" || c.label === "All reports" ? n.label : c.label, section: n.label, icon: n.icon });
  }
  return out;
}
