// Only the three ProjectCloud emails and their OTP settings belong in this patch.
import { readFileSync } from "node:fs";

const project = "eoneamhdbajbgvetxdav";
const url = `https://api.supabase.com/v1/projects/${project}/config/auth`;
const read = (path) => readFileSync(new URL("../supabase/" + path, import.meta.url), "utf8");
const config = read("config.toml");
const patch = {
  mailer_otp_exp: Number(config.match(/^otp_expiry = (\d+)/m)?.[1]),
  mailer_otp_length: Number(config.match(/^otp_length = (\d+)/m)?.[1]),
};
if (patch.mailer_otp_exp !== 600 || patch.mailer_otp_length !== 6)
  throw Error("Match the app and email copy before changing OTP settings.");
for (const name of ["confirmation", "magic_link", "recovery"]) {
  const section = config.split(`[auth.email.template.${name}]`)[1]?.split("[")[0];
  const subject = section?.match(/^subject = "([^"]+)"/m)?.[1];
  const html = read(`templates/${name}.html`);
  if (!subject || !html.includes("{{ .Token }}") || html.includes(".ConfirmationURL"))
    throw Error(`Invalid code template for ${name}`);
  patch[`mailer_subjects_${name}`] = subject;
  patch[`mailer_templates_${name}_content`] = html;
}

async function request(method) {
  const response = await fetch(url, {
    method, redirect: "error", signal: AbortSignal.timeout(20000),
    headers: { Authorization: `Bearer ${process.env.SUPABASE_ACCESS_TOKEN}`, "Content-Type": "application/json" },
    body: method === "PATCH" ? JSON.stringify(patch) : undefined,
  });
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    if (error?.code === "entitlement_required" || error?.error === "entitlement_required")
      throw Error("Supabase has locked email template editing on this plan. The default emails remain active.");
    throw Error(`Supabase Auth ${method} failed (HTTP ${response.status}).`);
  }
  if (method === "GET") return response.json();
}

console.log("ProjectCloud", project, Object.keys(patch));
if (process.argv.includes("--apply")) {
  if (!process.env.SUPABASE_ACCESS_TOKEN) throw Error("Set SUPABASE_ACCESS_TOKEN in the deployment environment.");
  const current = await request("GET");
  if (current.mailer_autoconfirm !== false) throw Error("Require email confirmation before deploying.");
  await request("PATCH");
  const saved = await request("GET");
  for (const [key, value] of Object.entries(patch)) {
    if (saved[key] !== value) throw Error(`Check the saved value for ${key}.`);
  }
  console.log("Verified all three email templates and OTP settings.");
} else {
  console.log("Local preview only. Use --apply when Supabase allows template editing. Delivery provider unchanged.");
}
