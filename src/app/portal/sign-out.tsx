"use client";
import { LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api-client";

export function PortalSignOut({ label = "Sign out" }: { label?: string }) {
  return <Button variant="outline" size="sm" onClick={async () => { await api("POST", "/api/v1/auth/logout").catch(() => {}); window.location.href = "/login"; }}><LogOut className="h-4 w-4" />{label}</Button>;
}
