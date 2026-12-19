import React, { useState } from "react";
import { Alert, View } from "react-native";
import { KeyRound } from "lucide-react-native";
import type { Props } from "../routes";
import { checked, withIdentity } from "../services/supabase";
import { useWorkspace } from "../services/workspace";
import { Action, Field, Label, layout, report, useColors } from "../ui";
import { ProfilePage } from "./ProfilePage";

export function ChangePassword({ navigation }: Pick<Props<"Utility">, "navigation">) {
  const c = useColors();
  const email = useWorkspace(s => s.email);
  const twoFactor = useWorkspace(s => s.twoFactor);
  const [current, setCurrent] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [busy, setBusy] = useState(false);
  const canSave = !!email && !!current && (!twoFactor || !!code.trim()) &&
    password.length >= 8 && password === repeat && !busy;
  const card = [layout.card, { gap: 16, backgroundColor: c.card, borderColor: c.line, borderWidth: 1 }];

  async function save() {
    if (!email || !canSave) return;
    setBusy(true);
    try {
      await withIdentity(email, current, code.trim(), async client => {
        checked(await client.auth.updateUser({ password }));
      });
      setCurrent("");
      setCode("");
      setPassword("");
      setRepeat("");
      if (navigation.isFocused()) navigation.goBack();
      Alert.alert("Password updated");
    } catch (error) {
      report(error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <ProfilePage title="Change password" navigation={navigation}>
      <View style={card}>
        <Field hint="Current password" secret value={current} onChangeText={setCurrent} />
        {twoFactor && <Field hint="Authenticator code" otp value={code} onChangeText={setCode} />}
      </View>
      <View style={card}>
        <Field hint="New password" secret value={password} onChangeText={setPassword} />
        <Field hint="Confirm password" secret value={repeat} onChangeText={setRepeat} />
        <Label muted size={13}>{repeat && repeat !== password ? "Both passwords must match." : "Use at least eight characters."}</Label>
      </View>
      <Action primary icon={KeyRound} title={busy ? "Updating password…" : "Change password"} disabled={!canSave} onPress={save} />
    </ProfilePage>
  );
}
