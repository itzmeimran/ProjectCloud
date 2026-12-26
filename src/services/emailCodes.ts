import { api, checked, createLinkClient, temporaryClient, verifyFactor } from "./supabase";

export const emailCodeLength = 6;
// Enable only after the hosted page is published and allowlisted in Supabase.
export const signupRedirect = process.env.EXPO_PUBLIC_SIGNUP_REDIRECT_URL || undefined;
if (signupRedirect && !/^https:\/\/[a-z0-9.-]+\/verified\.html$/i.test(signupRedirect))
  throw Error("Use the HTTPS ProjectCloud verification page.");
export type EmailFlow = "register" | "recover";
export const registrationClient = signupRedirect ? createLinkClient("signup") : api;
export const recoveryRedirect = signupRedirect?.replace("verified.html", "reset.html");
let resetClient = recoveryRedirect ? createLinkClient("recovery") : undefined;
let pending: { id: number; code: string } | undefined;
let nextId = 0;

export function queueRecovery(code: string) {
  pending = { id: ++nextId, code };
  return pending.id;
}

export async function openRecovery(id: number) {
  if (!resetClient || pending?.id !== id || checked(await api.auth.getSession()).session)
    throw Error("Request another reset link.");
  if (pending?.id !== id) throw Error("Use the latest link.");
  const { code } = pending;
  pending = undefined;
  const exchangingClient = resetClient;
  resetClient = createLinkClient("recovery");
  const data = checked(await exchangingClient.auth.exchangeCodeForSession(code));
  if (!("redirectType" in data) || data.redirectType !== "PASSWORD_RECOVERY" || !data.session) {
    await exchangingClient.auth.signOut({ scope: "local" });
    throw Error("Invalid reset link.");
  }
  return prepareRecovery(exchangingClient, true);
}

let exchanging = false;
export async function finishSignup(code: string) {
  if (!signupRedirect || !/^[a-zA-Z0-9_-]{20,256}$/.test(code)) return false;
  if (exchanging) return true;
  exchanging = true;
  try {
    if (checked(await api.auth.getSession()).session) return true;
    const { session, user } = checked(await registrationClient.auth.exchangeCodeForSession(code));
    if (!session || !user?.email_confirmed_at) return false;
    if (checked(await api.auth.getSession()).session) return true;
    return !!checked(
      await api.auth.setSession({
        access_token: session.access_token,
        refresh_token: session.refresh_token,
      }),
    ).session;
  } catch {
    return false;
  } finally {
    exchanging = false;
  }
}

export async function sendCode(flow: EmailFlow, email: string) {
  const result =
    flow === "register"
      ? await api.auth.resend({ type: "signup", email, options: { emailRedirectTo: signupRedirect } })
      : resetClient
        ? await resetClient.auth.resetPasswordForEmail(email, { redirectTo: recoveryRedirect })
        : await api.auth.resetPasswordForEmail(email);
  // Do not disclose whether an address belongs to an account.
  if (result.error?.code === "user_not_found") return;
  checked(result);
}

async function verify(client: typeof api, email: string, token: string, type: "signup" | "recovery") {
  if (!new RegExp(`^\\d{${emailCodeLength}}$`).test(token))
    throw Error(`Enter the ${emailCodeLength}-digit code from your email.`);
  const result = await client.auth.verifyOtp({ email, token, type });
  if (result.error?.code === "otp_expired" || result.error?.status === 403)
    throw Error("That code is incorrect or expired. Try the latest code or request a new one.");
  if (!checked(result).session) throw Error("Request a new code and try again.");
}

export function verifyEmail(email: string, code: string) {
  return verify(api, email, code, "signup");
}

// Keep recovery credentials out of the persisted client and workspace listener.
export async function startRecovery(email: string, code: string) {
  const client = temporaryClient();
  await verify(client, email, code, "recovery");
  return prepareRecovery(client, false);
}

async function prepareRecovery(client: typeof api, autoLogin: boolean) {
  let transferred = false;
  const close = async () => {
    if (!transferred) await client.auth.signOut({ scope: "local" });
  };
  try {
    const factor = checked(await client.auth.mfa.listFactors()).totp[0];
    let verified = !factor;
    return {
      close,
      needsFactor: !!factor,
      async confirmFactor(token: string) {
        if (factor) await verifyFactor(client, factor.id, token);
        verified = true;
      },
      async save(password: string) {
        if (!verified) throw Error("Enter your authenticator code first.");
        if (password.length < 8) throw Error("Use at least eight characters.");
        const result = await client.auth.updateUser({ password });
        if (result.error?.code === "same_password") throw Error("Choose a different password.");
        checked(result);
        if (!autoLogin) return false;
        try {
          const { session } = checked(await client.auth.getSession());
          if (!session || checked(await api.auth.getSession()).session) return false;
          transferred = true;
          const signed = await api.auth.setSession({
            access_token: session.access_token,
            refresh_token: session.refresh_token,
          });
          transferred = !!signed.data.session;
          return transferred;
        } catch {
          transferred = false;
          return false;
        }
      },
    };
  } catch (error) {
    await close();
    throw error;
  }
}
