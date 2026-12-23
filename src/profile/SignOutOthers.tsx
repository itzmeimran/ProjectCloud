import React, { useState } from "react";
import { LogOut } from "lucide-react-native";
import { ConfirmationSheet } from "../ConfirmationSheet";
import { api, checked } from "../services/supabase";
import { Action, Label } from "../ui";

export function SignOutOthers({ disabled, onSuccess }: { disabled?: boolean; onSuccess?: () => void }) {
  const [visible, show] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  async function signOut() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      checked(await api.auth.signOut({ scope: "others" }));
      show(false);
      setDone(true);
      onSuccess?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t sign out other sessions. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return <>
    {done && <Label center muted size={13}>Other sessions signed out.</Label>}
    <Action outline danger icon={LogOut} title="Sign out other sessions" disabled={disabled || busy}
      style={{ minHeight: 50 }} onPress={() => { setError(""); setDone(false); show(true); }} />
    {visible && <ConfirmationSheet title="Sign out other sessions?"
      message="You’ll stay signed in here. All other sessions will need to sign in again."
      icon={LogOut} confirmLabel="Sign out others" busy={busy} error={error}
      onCancel={() => show(false)} onConfirm={signOut} />}
  </>;
}
