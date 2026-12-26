import "react-native-url-polyfill/auto";
import { createClient, processLock } from "@supabase/supabase-js";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
if (Platform.OS !== "web" && process.env.EXPO_PUBLIC_SIGNUP_REDIRECT_URL) {
  require("react-native-get-random-values");
}

const url =
  process.env.EXPO_PUBLIC_SUPABASE_URL ??
  "https://eoneamhdbajbgvetxdav.supabase.co";
const key =
  process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
  "sb_publishable_IHUmoI0nzAJMohXeug5a0w__kEKhWq2";
if (!url.startsWith("https://") || !key.startsWith("sb_publishable_")) {
  throw Error("Configure an HTTPS Supabase URL and publishable key.");
}
export const storageEndpoint = new URL("/functions/v1/cloud-storage",url).toString();
const native = Platform.OS !== "web";
// Bound the requests that can hold the sign-in form or startup screen open.
// Leave storage transfers and unrelated requests on their own time budgets.
export const sessionFetch: typeof fetch = async (input, init) => {
  const target = typeof input === "string" ? input : "url" in input ? input.url : input.href;
  if (!/\/(?:auth\/v1\/(?:token|user|factors|logout|otp|verify|signup|resend|recover)|rest\/v1\/rpc\/(?:cloud_account|cloud_device_control))(?:[/?]|$)/.test(target))
    return fetch(input, init);
  const signal = init?.signal ?? (typeof input !== "string" && "signal" in input ? input.signal : undefined);
  const controller = new AbortController();
  const cancel = () => controller.abort();
  if (signal?.aborted) cancel();
  else signal?.addEventListener("abort", cancel);
  const timer = setTimeout(cancel, 20_000);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
  }
};
export const api = createClient(url, key, {
  global: { fetch: sessionFetch },
  auth: {
    storageKey: "cloudspace.session",
    lock: processLock,
    detectSessionInUrl: false,
    persistSession: native,
    autoRefreshToken: true,
    storage: native
      ? {
          getItem: SecureStore.getItemAsync,
          setItem: SecureStore.setItemAsync,
          removeItem: SecureStore.deleteItemAsync,
        }
      : undefined,
  },
});
export function temporaryClient() {
  return createClient(url, key, {
    global: { fetch: sessionFetch },
    auth: {
      storageKey: "cloudspace.temporary." + Math.random(),
      persistSession: false,
      detectSessionInUrl: false,
      autoRefreshToken: false,
    },
  });
}

// Isolate signup from password recovery and changes to the active session.
// Only the SDK's device verifier survives an app restart.
export function createLinkClient(purpose: "signup" | "recovery") {
  const storageKey = "cloudspace." + purpose;
  const memory = new Map<string, string>();
  const verifier = storageKey + "-code-verifier";
  return createClient(url, key, {
    global: { fetch: sessionFetch },
    auth: {
      storageKey,
      flowType: "pkce",
      detectSessionInUrl: false,
      autoRefreshToken: false,
      persistSession: native,
      storage: native ? {
        getItem: (k) => k === verifier ? SecureStore.getItemAsync(k) : memory.get(k) ?? null,
        setItem: async (k, v) => { if (k === verifier) await SecureStore.setItemAsync(k, v); else memory.set(k, v); },
        removeItem: async (k) => { if (k === verifier) await SecureStore.deleteItemAsync(k); else memory.delete(k); },
      } : undefined,
    },
  });
}
type Failure = { message: string; status?: number };
export function checked<T extends { data: unknown; error: Failure | null }>(
  result: T,
): NonNullable<T["data"]>;
export function checked(result: { error: Failure | null }): void;
export function checked(result: { data?: unknown; error: Failure | null }) {
  if (result.error)
    throw Error(
      result.error.status === 429
        ? "Too many attempts. Try again later."
        : result.error.status === 0 || (result.error.status ?? 0) >= 500
        ? "The service isn’t responding. Please try again in a moment."
        : "Could not complete the request. Check your details and try again.",
    );
  return result.data;
}
export async function verifyFactor(
  client: typeof api,
  id: string,
  code: string,
) {
  const result = await client.auth.mfa.challengeAndVerify({
    factorId: id,
    code: code.trim(),
  });
  if (result.error && result.error.status !== 429)
    throw Error(
      "Verification failed. Enter a fresh authenticator code and try again.",
    );
  checked(result);
}
export async function withIdentity(
  email: string,
  password: string,
  code: string,
  run: (client: typeof api) => Promise<void>,
) {
  const client = temporaryClient();
  try {
    const { user } = checked(
      await client.auth.signInWithPassword({ email, password }),
    );
    const current = checked(await api.auth.getUser()).user;
    if (!user || user.id !== current?.id) throw Error("Sign in again.");
    const factor = checked(await client.auth.mfa.listFactors()).totp[0];
    if (factor) await verifyFactor(client, factor.id, code);
    await run(client);
  } finally {
    await client.auth.signOut({ scope: "local" });
  }
}
