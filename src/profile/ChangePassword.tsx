import React, { useState } from "react";
import { Alert } from "react-native";
import { KeyRound } from "lucide-react-native";
import type { Props } from "../routes";
import { checked, withIdentity } from "../services/supabase";
import { useWorkspace } from "../services/workspace";
import { Action, Field, Label, Page, report } from "../ui";
import { ProfilePageFrame } from "./ProfilePage";
import { PasswordField, PasswordHeader } from "../access/PasswordForm";

export function ChangePassword({ navigation }: Pick<Props<"Utility">, "navigation">) {
  const email = useWorkspace(s => s.email);
  const twoFactor = useWorkspace(s => s.twoFactor);
  const [current, setCurrent] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [busy, setBusy] = useState(false);
  const canSave = !!email && !!current && (!twoFactor || !!code.trim()) &&
    password.length >= 8 && password === repeat && !busy;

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
    <ProfilePageFrame navigation={navigation}>
      <Page transparent inset={26} gap={12} bottom={36}>
        <PasswordHeader />
        <PasswordField current hint="Current password" placeholder="Enter your current password"
          value={current} onChangeText={setCurrent} />
        {twoFactor && <Field variant="auth" hint="Authenticator code" placeholder="Enter your code" otp value={code} onChangeText={setCode} />}
        <PasswordField hint="New password" placeholder="At least 8 characters" value={password} onChangeText={setPassword} />
        <PasswordField hint="Confirm password" placeholder="Repeat your new password" value={repeat} onChangeText={setRepeat} />
        {!!password && password.length < 8 && <Label muted size={13}>Use at least eight characters.</Label>}
        {!!repeat && repeat !== password && <Label muted size={13}>Both passwords must match.</Label>}
        <Action primary style={{ minHeight: 50, marginTop: 6 }} icon={KeyRound}
          title={busy ? "Updating password…" : "Change password"} disabled={!canSave} onPress={save} />
      </Page>
    </ProfilePageFrame>
  );
}
