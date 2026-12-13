import {
  ShoppingCart, Receipt, Users, CreditCard, Package, Boxes, SlidersHorizontal, ArrowLeftRight, Truck, PackagePlus, ClipboardList,
  Building2, Wallet, BarChart3, CalendarCheck2, TrendingUp, HandCoins, Landmark, Network, UserCog, Printer, Coins, Settings, ScrollText,
  LayoutDashboard, Timer, Search, ScanBarcode, LayoutGrid, type LucideIcon,
} from "lucide-react";

export interface Tile { href: string; label: string; icon: LucideIcon; color: string; perms: string[]; section: string }

/** Every module as a launcher tile. Colours are Tailwind gradient stops; text stays in neutral ink. */
export const TILES: Tile[] = [
  { href: "/pos/home", label: "POS home", icon: ShoppingCart, color: "from-rose-500 to-red-600", perms: ["pos.sell"], section: "Selling" },
  { href: "/pos/market", label: "Supermarket POS", icon: ScanBarcode, color: "from-orange-500 to-red-600", perms: ["pos.sell"], section: "Selling" },
  { href: "/pos", label: "Standard POS", icon: LayoutGrid, color: "from-pink-500 to-rose-600", perms: ["pos.sell"], section: "Selling" },
  { href: "/sales", label: "Sales history", icon: Receipt, color: "from-sky-500 to-blue-600", perms: ["sales.view", "sales.view_own"], section: "Selling" },
  { href: "/customers", label: "Customers", icon: Users, color: "from-violet-500 to-purple-600", perms: ["customers.view"], section: "Selling" },
  { href: "/registers", label: "Cash registers", icon: CreditCard, color: "from-emerald-500 to-green-600", perms: ["registers.view", "pos.register"], section: "Selling" },
  { href: "/reports/daily-closing", label: "Daily closing", icon: CalendarCheck2, color: "from-teal-500 to-cyan-600", perms: ["reports.sales"], section: "Selling" },
  { href: "/reports/shift-summary", label: "Cashier shifts", icon: Timer, color: "from-amber-500 to-orange-600", perms: ["reports.sales"], section: "Selling" },
  { href: "/products", label: "Products", icon: Package, color: "from-orange-500 to-amber-600", perms: ["products.view"], section: "Inventory" },
  { href: "/inventory", label: "Stock levels", icon: Boxes, color: "from-lime-500 to-green-600", perms: ["inventory.view"], section: "Inventory" },
  { href: "/inventory/adjustments", label: "Stock audit", icon: SlidersHorizontal, color: "from-cyan-500 to-sky-600", perms: ["inventory.adjust", "inventory.view"], section: "Inventory" },
  { href: "/inventory/transfers", label: "Transfers", icon: ArrowLeftRight, color: "from-indigo-500 to-blue-600", perms: ["inventory.transfer"], section: "Inventory" },
  { href: "/purchases/new", label: "New purchase", icon: PackagePlus, color: "from-fuchsia-500 to-pink-600", perms: ["purchases.create"], section: "Buying" },
  { href: "/purchases", label: "Purchase history", icon: Truck, color: "from-yellow-500 to-amber-600", perms: ["purchases.view"], section: "Buying" },
  { href: "/purchases/orders", label: "Purchase orders", icon: ClipboardList, color: "from-blue-500 to-indigo-600", perms: ["purchases.view"], section: "Buying" },
  { href: "/suppliers", label: "Suppliers", icon: Building2, color: "from-stone-500 to-neutral-700", perms: ["suppliers.view"], section: "Buying" },
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, color: "from-blue-500 to-violet-600", perms: ["dashboard.view"], section: "Finance" },
  { href: "/expenses", label: "Expenses", icon: Wallet, color: "from-red-500 to-rose-600", perms: ["expenses.view"], section: "Finance" },
  { href: "/reports", label: "Reports", icon: BarChart3, color: "from-amber-500 to-yellow-600", perms: ["reports.sales", "reports.financial", "reports.inventory"], section: "Finance" },
  { href: "/reports/profit-loss", label: "Net profit", icon: TrendingUp, color: "from-green-500 to-emerald-600", perms: ["reports.financial"], section: "Finance" },
  { href: "/reports/receivables", label: "Creditors", icon: HandCoins, color: "from-purple-500 to-fuchsia-600", perms: ["reports.financial"], section: "Finance" },
  { href: "/reports/sales-by-currency", label: "Currency sales", icon: Landmark, color: "from-sky-500 to-cyan-600", perms: ["reports.sales"], section: "Finance" },
  { href: "/branches", label: "Branches", icon: Network, color: "from-indigo-500 to-violet-600", perms: ["branches.manage", "branches.all"], section: "Admin" },
  { href: "/settings/users", label: "Staff & cashiers", icon: UserCog, color: "from-slate-500 to-slate-700", perms: ["users.view"], section: "Admin" },
  { href: "/settings/bill-designer", label: "Bill designer", icon: Printer, color: "from-pink-500 to-rose-600", perms: ["settings.view"], section: "Admin" },
  { href: "/settings/currencies", label: "Currencies", icon: Coins, color: "from-yellow-500 to-orange-600", perms: ["settings.view"], section: "Admin" },
  { href: "/settings", label: "Settings", icon: Settings, color: "from-gray-500 to-gray-700", perms: ["settings.view"], section: "Admin" },
  { href: "/audit", label: "Activity log", icon: ScrollText, color: "from-teal-500 to-emerald-600", perms: ["audit.view"], section: "Admin" },
  { href: "/search", label: "Search", icon: Search, color: "from-blue-400 to-sky-600", perms: ["dashboard.view", "pos.sell"], section: "Admin" },
];

export const USAGE_KEY = "pos.usage";
