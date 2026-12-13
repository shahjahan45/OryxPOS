"use client";
import * as React from "react";
import { toast } from "sonner";
import { ShieldCheck, ShieldOff, Copy, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { api, ApiError } from "@/lib/api-client";

function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const text = codes.join("\n");
  return (
    <div className="mt-5 space-y-3">
      <div className="rounded-lg border border-warning/30 bg-warning-soft p-3 text-[13px] text-warning">Save these recovery codes somewhere safe. Each one signs you in once if you lose your phone. They are shown only now.</div>
      <ul className="grid grid-cols-2 gap-2 rounded-lg border border-line bg-surface-2 p-3 font-mono text-sm">{codes.map((c) => <li key={c}>{c}</li>)}</ul>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={() => navigator.clipboard.writeText(text).then(() => toast.success("Copied"))}><Copy className="h-4 w-4" />Copy</Button>
        <Button variant="outline" size="sm" onClick={() => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text + "\n"], { type: "text/plain" })); a.download = "recovery-codes.txt"; a.click(); }}><Download className="h-4 w-4" />Download</Button>
        <Button size="sm" className="ml-auto" onClick={onDone}>I have saved them</Button>
      </div>
    </div>
  );
}

export function TwoFactorPanel({ enabled, codesLeft, required }: { enabled: boolean; codesLeft: number; required: boolean }) {
  const [setup, setSetup] = React.useState<{ secret: string; qr_data_url: string } | null>(null);
  const [code, setCode] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [codes, setCodes] = React.useState<string[] | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const call = async <T,>(name: string, body: Record<string, unknown>) => {
    setBusy(name); setError(null);
    try { return await api<T>("POST", "/api/v1/account/two-factor", body); }
    catch (e) { setError(e instanceof ApiError ? e.message : "Something went wrong."); return null; }
    finally { setBusy(null); }
  };
  const finish = () => { window.location.href = required ? "/" : "/account/security"; };

  if (codes) return <RecoveryCodes codes={codes} onDone={finish} />;

  if (enabled) {
    return (
      <div className="mt-5 space-y-4">
        <div className="flex items-center gap-2"><Badge tone="success">On</Badge><span className="text-sm text-muted">{codesLeft} recovery code{codesLeft === 1 ? "" : "s"} left</span></div>
        {error && <p className="rounded-lg bg-danger-soft px-3 py-2 text-[13px] text-danger" role="alert">{error}</p>}
        <Field label="Confirm with your password" htmlFor="tf-pw" hint="Needed to turn it off or to create new recovery codes">
          <Input id="tf-pw" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className="text-left" />
        </Field>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" disabled={!password} loading={busy === "rc"} onClick={async () => { const r = await call<{ recovery_codes: string[] }>("rc", { action: "recovery_codes", password }); if (r) setCodes(r.recovery_codes); }}>New recovery codes</Button>
          <Button variant="destructive" disabled={!password} loading={busy === "off"} onClick={async () => { const r = await call("off", { action: "disable", password }); if (r) { toast.success("Two-factor sign-in turned off"); finish(); } }}><ShieldOff className="h-4 w-4" />Turn off</Button>
        </div>
      </div>
    );
  }

  if (!setup) {
    return (
      <div className="mt-5 space-y-3">
        <div className="flex items-center gap-2"><Badge tone="neutral">Off</Badge></div>
        {error && <p className="rounded-lg bg-danger-soft px-3 py-2 text-[13px] text-danger" role="alert">{error}</p>}
        <Button loading={busy === "start"} onClick={async () => { const r = await call<{ secret: string; qr_data_url: string }>("start", { action: "start" }); if (r) setSetup(r); }}><ShieldCheck className="h-4 w-4" />Set up two-factor sign-in</Button>
      </div>
    );
  }

  return (
    <div className="mt-5 space-y-4">
      <ol className="list-decimal space-y-1 pl-5 text-sm text-muted">
        <li>Open your authenticator app and add an account.</li>
        <li>Scan this QR code, or type the key below.</li>
        <li>Enter the 6-digit code the app shows.</li>
      </ol>
      <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-start">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={setup.qr_data_url} alt="QR code for your authenticator app" width={180} height={180} className="rounded-lg border border-line bg-white p-1" />
        <div className="min-w-0 flex-1 space-y-3">
          <div><p className="text-xs text-muted">Set-up key</p><p className="break-all font-mono text-sm">{setup.secret.replace(/(.{4})/g, "$1 ").trim()}</p></div>
          {error && <p className="rounded-lg bg-danger-soft px-3 py-2 text-[13px] text-danger" role="alert">{error}</p>}
          <Field label="Code from the app" htmlFor="tf-code">
            <Input id="tf-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} className="text-center font-mono text-lg tracking-[0.3em]" placeholder="000000" />
          </Field>
          <Button className="w-full" disabled={code.length !== 6} loading={busy === "confirm"} onClick={async () => { const r = await call<{ recovery_codes: string[] }>("confirm", { action: "confirm", code }); if (r) { toast.success("Two-factor sign-in is on"); setCodes(r.recovery_codes); } }}>Verify and turn on</Button>
        </div>
      </div>
    </div>
  );
}
