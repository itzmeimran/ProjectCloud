import React, { useState } from "react";
import { Lock } from "lucide-react-native";
import { api } from "../services/supabase";
import { Action, Field, Label, Sheet } from "../ui";

export function FilePassword({ id, name, sourceId, accept, close }: {
  id: string; name: string; sourceId: string; accept: () => void; close: () => void;
}) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function unlock() {
    if (busy || !password) return;
    setBusy(true);
    setMessage("");
    try {
      const { data, error } = await api.rpc("cloud_unlock_preview", {
        resource: id, source_id: sourceId, passphrase: password,
      });
      if (error) throw error;
      if (data === "ok") accept();
      else if (data === "wait") setMessage("Too many attempts. Try again in five minutes.");
      else if (data === "incorrect") setMessage("Incorrect password. Try again.");
      else setMessage("Access changed. Close this preview and check with the owner.");
    } catch {
      setMessage("Couldn’t verify the password. Check your connection and try again.");
    } finally {
      setPassword("");
      setBusy(false);
    }
  }
  return <Sheet title="Enter file password" close={close} dismissible={!busy} dense>
    <Label strong lines={2}>{name}</Label>
    <Field hint="File password" secret autoComplete="off" value={password} onChangeText={setPassword} />
    {!!message && <Label muted size={13}>{message}</Label>}
    <Action primary icon={Lock} title={busy ? "Checking…" : "Open file"} style={{ marginTop: 16 }} disabled={!password || busy} onPress={unlock} />
  </Sheet>;
}
