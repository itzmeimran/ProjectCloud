import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import Module, { createRequire } from "node:module";
import { test } from "node:test";
import { clipboardCode, codeDigits } from "../src/access/codeDigits";

test("OTP clipboard accepts complete codes and rejects unrelated text", () => {
  assert.equal(clipboardCode("012 345\n", 6), "012345");
  assert.equal(clipboardCode("000-007", 6), "000007");
  for (const text of ["", "123", "1234567", "abc123456"])
    assert.equal(clipboardCode(text, 6), undefined);
});

test("OTP typing, paste, autofill and backspace keep leading zeros", () => {
  assert.equal(codeDigits("", "0481 96", 6), "048196");
  assert.equal(codeDigits("12", "120481-96", 6), "048196");
  assert.equal(codeDigits("6", "6048196", 6), "048196");
  assert.equal(codeDigits("12", "10481962", 6), "048196");
  assert.equal(codeDigits("014", "01", 6), "01");
  assert.equal(codeDigits("", "01 24 56", 6), "012456");
  assert.equal(codeDigits("123456", "1234567", 6), "123456");
});

test("each Supabase template contains a single selectable code and no verification URL", () => {
  const config = readFileSync("supabase/config.toml", "utf8");
  assert.match(config, /otp_length = 6/);
  assert.match(config, /otp_expiry = 600/);
  for (const name of ["confirmation", "magic_link", "recovery"]) {
    const path = "supabase/templates/" + name + ".html";
    const template = readFileSync(path, "utf8");
    assert.ok(config.includes(path));
    assert.equal(template.split("{{ .Token }}").length, 2);
    assert.doesNotMatch(template, /ConfirmationURL|TokenHash|href=/);
    assert.match(template, />{{ \.Token }}<\/span>/);
    assert.match(template, /10 minutes/);
  }
});

test("Supabase requests separate registration and isolated recovery", async (t) => {
  const loader = Module as unknown as { _load: (name: string, ...args: unknown[]) => unknown };
  const load = loader._load;
  t.mock.method(loader, "_load", function (this: unknown, name: string, ...args: unknown[]) {
    if (name === "react-native") return { Platform: { OS: "web" } };
    if (name === "expo-secure-store" || name === "react-native-url-polyfill/auto") return {};
    return load.call(this, name, ...args);
  });
  const email = "demo@example.test";
  let mfa = false;
  const user = () => ({
    id: "demo",
    email,
    factors: mfa ? [{ id: "factor", status: "verified", factor_type: "totp" }] : [],
  });
  const calls: { path: string; body: Record<string, unknown> }[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    const path = new URL(url).pathname.split("/auth/v1/")[1];
    const body = JSON.parse(String(init.body || "{}"));
    calls.push({ path, body });
    if (path === "user") return Response.json(user());
    if (path === "logout") return new Response(null, { status: 204 });
    if (path === "verify") {
      if (body.token === "000000") return Response.json({ msg: "Expired" }, { status: 403 });
      return Response.json({
        user: user(),
        access_token: "e30.e30.YWJj",
        refresh_token: "test",
        expires_in: 3600,
        token_type: "bearer",
      });
    }
    return Response.json({});
  });
  const requireService = createRequire(__filename);
  const { api } = requireService("../src/services/supabase") as typeof import("../src/services/supabase");
  const { sendCode, verifyEmail, startRecovery } = requireService(
    "../src/services/emailCodes",
  ) as typeof import("../src/services/emailCodes");
  t.after(() => api.auth.stopAutoRefresh());
  await assert.rejects(verifyEmail(email, "12345678"), /6-digit/);
  await assert.rejects(verifyEmail(email, "000000"), /expired/);
  await sendCode("register", email);
  assert.equal(calls.at(-1)?.path, "resend");
  assert.ok(!calls.some(call => call.path === "otp"));
  assert.equal(calls.at(-1)?.body.type, "signup");
  await verifyEmail(email, "048196");
  assert.equal(calls.at(-1)?.body.type, "signup");
  await api.auth.signOut({ scope: "local" });
  await sendCode("recover", email);
  assert.equal(calls.at(-1)?.path, "recover");
  const session = await startRecovery(email, "048196");
  assert.equal(calls.findLast((call) => call.path === "verify")?.body.type, "recovery");
  assert.equal((await api.auth.getSession()).data.session, null);
  await assert.rejects(session.save("short"), /eight/);
  await session.save("replacement-password");
  assert.equal(calls.at(-1)?.body.password, "replacement-password");
  await session.close();
  mfa = true;
  const protectedSession = await startRecovery(email, "048196");
  assert.equal(protectedSession.needsFactor, true);
  await assert.rejects(protectedSession.save("replacement-password"), /authenticator/);
  await protectedSession.close();
  assert.equal((await api.auth.getSession()).data.session, null);
});
