import React, { useState } from "react";
import { Alert, View } from "react-native";
import { Trash2 } from "lucide-react-native";
import type { Props } from "../routes";
import { checked, withIdentity } from "../services/supabase";
import { useWorkspace } from "../services/workspace";
import { Action, Field, Label, layout, report, useColors } from "../ui";
import { ProfilePage } from "./ProfilePage";

export function RequestAccountDeletion({ navigation }: Pick<Props<"Utility">, "navigation">) {
  const c = useColors();
  const email = useWorkspace(s => s.email);
  const twoFactor = useWorkspace(s => s.twoFactor);
  const [current, setCurrent] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const canSubmit = !!email && !!current && (!twoFactor || !!code.trim()) && !busy;

  async function submit() {
    if (!email || !canSubmit) return;
    setBusy(true);
    try {
      await withIdentity(email, current, code.trim(), async client => {
        checked(await client.rpc("cloud_request_deletion"));
      });
      setCurrent("");
      setCode("");
      if (navigation.isFocused()) navigation.goBack();
      Alert.alert("Deletion request received");
    } catch (error) {
      report(error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <ProfilePage title="Request account deletion" navigation={navigation}>
      <Label muted size={14}>The owner will review your request and coordinate removal of your stored data.</Label>
      <View style={[layout.card, { gap: 16, backgroundColor: c.card, borderColor: c.line, borderWidth: 1 }]}>
        <Field hint="Current password" secret value={current} onChangeText={setCurrent} />
        {twoFactor && <Field hint="Authenticator code" otp value={code} onChangeText={setCode} />}
      </View>
      <Action primary icon={Trash2} title={busy ? "Submitting request…" : "Submit deletion request"}
        disabled={!canSubmit} onPress={submit} />
    </ProfilePage>
  );
}
