import { TabsNav } from "@/components/shared/tabs-nav";
export const InventoryTabs = () => <TabsNav tabs={[{ href: "/inventory", label: "Stock levels" }, { href: "/inventory/adjustments", label: "Adjustments" }, { href: "/inventory/transfers", label: "Transfers" }]} />;
