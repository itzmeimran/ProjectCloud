import React, { useState } from "react";
import { Alert, Image, Platform, View } from "react-native";
import * as DocumentPicker from "expo-document-picker";
import { ImagePlus, Save } from "lucide-react-native";
import type { Props } from "../routes";
import { Action, Field, Label, layout, useColors } from "../ui";
import { api, checked, withIdentity } from "../services/supabase";
import { useWorkspace, workspace } from "../services/workspace";
import { Avatar } from "./Avatar";
import { maxPhotoBytes, photoTypes, type PhotoType, uploadProfilePhoto } from "./profilePhoto";
import { ProfilePage } from "./ProfilePage";

export function EditProfile({ navigation }: Pick<Props<"Utility">, "navigation">) {
  const c = useColors();
  const profile = useWorkspace();
  const [name, setName] = useState(profile.name);
  const [email, setEmail] = useState(profile.email ?? "");
  const [current, setCurrent] = useState("");
  const [code, setCode] = useState("");
  const [draft, setDraft] = useState<{ uri: string; type: PhotoType }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const changingEmail = email.trim() !== profile.email;
  React.useEffect(
    () => () => {
      if (Platform.OS === "web" && draft?.uri.startsWith("blob:"))
        URL.revokeObjectURL(draft.uri);
    },
    [draft],
  );
  async function choosePhoto() {
    setBusy(true);
    let candidate: string | undefined;
    try {
      const types = [...new Set(Object.values(photoTypes))].filter(type => type !== undefined);
      const result = await DocumentPicker.getDocumentAsync({
        type: types,
        base64: false,
        copyToCacheDirectory: true,
      });
      if (result.canceled) return;
      const file = result.assets[0];
      candidate = file.uri;
      const type = types.find(type => type === file.mimeType) ??
        photoTypes[file.name.split(".").pop()?.toLowerCase() ?? ""];
      if (!type || (file.size ?? 0) > maxPhotoBytes)
        throw Error("Choose a JPG, PNG or WebP up to 10 MB.");
      await Image.getSize(file.uri);
      setDraft({ uri: file.uri, type });
      candidate = undefined;
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not open this picture.");
    } finally {
      if (Platform.OS === "web" && candidate?.startsWith("blob:"))
        URL.revokeObjectURL(candidate);
      setBusy(false);
    }
  }
  async function saveProfile() {
    const account = profile.mediaAccount;
    if (!account || busy) return;
    setBusy(true);
    setError("");
    try {
      const requireAccount = () => {
        const current = useWorkspace.getState();
        if (current.mediaAccount !== account || current.locked)
          throw Error("The active account changed.");
      };
      requireAccount();
      if (email.trim() !== profile.email) {
        await withIdentity(profile.email!, current, code, async (client) => {
          checked(await client.auth.updateUser({ email: email.trim() }));
        });
      }
      requireAccount();
      if (name.trim() !== profile.name) {
        checked(
          await api
            .from("cloud_profiles")
            .update({ display_name: name.trim() })
            .eq("user_id", account)
            .select("user_id")
            .single(),
        );
        requireAccount();
        await workspace.preferences({ name: name.trim() });
      }
      if (draft) {
        requireAccount();
        const cloudAvatar = await uploadProfilePhoto(account, draft.uri, draft.type);
        requireAccount();
        useWorkspace.setState({ cloudAvatar });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save your profile.");
      return;
    } finally {
      setBusy(false);
    }
    if (navigation.isFocused()) navigation.goBack();
    if (email.trim() !== profile.email)
      Alert.alert(
        "Check your email",
        "Follow the confirmation instructions sent to your email addresses.",
      );
  }
  const panel = [layout.card, { backgroundColor: c.card, borderColor: c.line, borderWidth: 1 }];
  return (
    <ProfilePage title="Edit profile" navigation={navigation}>
      <View style={panel}>
        <View style={[layout.row, { flexWrap: "wrap" }]}>
          <Avatar name={name} uri={draft?.uri ?? profile.cloudAvatar ?? profile.avatar} size={64} />
          <View style={{ flexGrow: 1, flexBasis: 160, gap: 6 }}>
            <Action outline icon={ImagePlus} title="Change photo" disabled={busy} onPress={choosePhoto} />
            <Label muted size={12}>JPG, PNG or WebP, up to 10 MB.</Label>
          </View>
        </View>
      </View>
      <View style={[...panel, { gap: 16 }]}>
        <Field hint="Name" value={name} onChangeText={text => setName(text.slice(0, 50))} />
        <Field hint="Email address" email value={email} onChangeText={setEmail} />
        {changingEmail && <>
          <Field hint="Current password" secret value={current} onChangeText={setCurrent} />
          {profile.twoFactor && <Field hint="Authenticator code" otp value={code} onChangeText={setCode} />}
          <Label muted size={13}>Confirm your new address using the verification email.</Label>
        </>}
      </View>
      {!!error && <Label>{error}</Label>}
      <Action primary icon={Save} title={busy ? "Please wait…" : "Save changes"} onPress={saveProfile}
        disabled={busy || !name.trim() || !/^\S+@\S+\.\S+$/.test(email.trim()) ||
          (changingEmail && (!current || (profile.twoFactor && !code.trim())))} />
    </ProfilePage>
  );
}
