import { describe, it, expect, afterAll } from "vitest";
import { sql } from "@/server/db";
import { login, loadSession, logout, changePassword, passwordProblems } from "@/server/auth";
import { AppError } from "@/server/errors";
import { makeUser, mainBranch } from "./helpers";

afterAll(async () => { await sql.end({ timeout: 5 }); });
const meta = (ip: string) => ({ ip, userAgent: "vitest" });
async function code(p: Promise<unknown>) { try { await p; return "ok"; } catch (e) { return (e as AppError).code; } }

describe("authentication", () => {
  it("signs in with username or email and creates a revocable session", async () => {
    await makeUser("t.auth", "cashier", [await mainBranch()]);
    const r = await login("T.Auth", "Test@12345", meta("10.0.0.1"), "pos");
    expect(r.token).toBeTruthy();
    const s = await loadSession(r.token);
    expect(s?.username).toBe("t.auth");
    const [row] = await sql`select id from sessions order by created_at desc limit 1`;
    expect(row.id).not.toBe(r.token); // only a hash is stored
    await logout(r.token);
    expect(await loadSession(r.token)).toBeNull();
    expect((await login("t.auth@test.local", "Test@12345", meta("10.0.0.1"), "pos")).token).toBeTruthy();
  });

  it("uses one generic message for unknown users and wrong passwords", async () => {
    expect(await code(login("nobody", "x", meta("10.0.0.2"), "pos"))).toBe("INVALID_CREDENTIALS");
    expect(await code(login("t.auth", "wrong", meta("10.0.0.2"), "pos"))).toBe("INVALID_CREDENTIALS");
  });

  it("locks an account after 5 failed attempts", async () => {
    await makeUser("t.lock", "cashier", [await mainBranch()]);
    for (let i = 0; i < 5; i++) await code(login("t.lock", "bad", meta("10.0.0.3"), "pos"));
    expect(await code(login("t.lock", "Test@12345", meta("10.0.0.3"), "pos"))).toBe("ACCOUNT_LOCKED");
  });

  it("limits repeated failures per IP but never successful sign-ins", async () => {
    for (let i = 0; i < 30; i++) expect(await code(login("t.auth", "Test@12345", meta("10.0.0.4"), "pos"))).toBe("ok");
    for (let i = 0; i < 20; i++) await code(login(`ghost${i}`, "bad", meta("10.0.0.5"), "pos"));
    expect(await code(login("t.auth", "Test@12345", meta("10.0.0.5"), "pos"))).toBe("RATE_LIMITED");
  });

  it("enforces the password policy and revokes other sessions on change", async () => {
    expect(passwordProblems("short1")).toBeTruthy();
    expect(passwordProblems("lettersonly")).toBeTruthy();
    expect(passwordProblems("Good-pass-123")).toBeNull();
    const a = await login("t.auth", "Test@12345", meta("10.0.0.6"), "pos");
    const b = await login("t.auth", "Test@12345", meta("10.0.0.6"), "pos");
    const user = (await loadSession(a.token))!;
    await changePassword(user, "Test@12345", "Newpass-2026", meta("10.0.0.6"));
    expect(await loadSession(b.token)).toBeNull();
  });
});
