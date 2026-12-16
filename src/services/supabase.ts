import "react-native-url-polyfill/auto";
import { createClient, processLock } from "@supabase/supabase-js";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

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
export const api = createClient(url, key, {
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
    auth: {
      storageKey: "cloudspace.temporary." + Math.random(),
      persistSession: false,
      detectSessionInUrl: false,
      autoRefreshToken: false,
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
