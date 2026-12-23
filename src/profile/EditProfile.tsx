import React, { useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { Image, Keyboard, Platform, View } from "react-native";
import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";
import { Check, FolderOpen, Images, Image as PhotoIcon, Save, Hourglass, MailCheck, Undo2 } from "lucide-react-native";
import type { Props } from "../routes";
import { Action, Field, Label, Sheet } from "../ui";
import { PasswordField } from "../access/PasswordForm";
import { api, checked, withIdentity } from "../services/supabase";
import { useWorkspace, workspace } from "../services/workspace";
import { ProfileAvatar } from "./ProfileHeader";
import { SettingsGroup, SettingsRow, SettingsStatus } from "./SettingsGroup";
import { maxPhotoBytes, photoTypes, type PhotoType, uploadProfilePhoto } from "./profilePhoto";

export function EditProfile({ navigation }: Pick<Props<"Utility">, "navigation">) {
  const profile = useWorkspace(useShallow(({ name, email, mediaAccount, cloudAvatar, avatar, twoFactor }) =>
    ({ name, email, mediaAccount, cloudAvatar, avatar, twoFactor })));
  const [name, setName] = useState(profile.name);
  const [email, setEmail] = useState(profile.email ?? "");
  const [current, setCurrent] = useState("");
  const [code, setCode] = useState("");
  const [draft, setDraft] = useState<{ uri: string; type: PhotoType }>();
  const [busy, setBusy] = useState(false);
  const [showSources, setShowSources] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const changingEmail = email.trim() !== (profile.email ?? "");
  const hasChanges = changingEmail || name.trim() !== profile.name || !!draft;
  const validEmail = /^\S+@\S+\.\S+$/.test(email.trim());
  React.useEffect(
    () => () => {
      if (Platform.OS === "web" && draft?.uri.startsWith("blob:"))
        URL.revokeObjectURL(draft.uri);
    },
    [draft],
  );
  async function choosePhoto(source: "files" | "photos" | "gallery") {
    if (busy) return;
    setBusy(true);
    let candidate: string | undefined;
    try {
      const types = [...new Set(Object.values(photoTypes))].filter(type => type !== undefined);
      const result = source === "files"
        ? await DocumentPicker.getDocumentAsync({
            type: types,
            base64: false,
            copyToCacheDirectory: true,
          })
        : await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ["images"],
            legacy: Platform.OS === "android" && source === "gallery",
            quality: 1,
          });
      if (result.canceled) return;
      const file = result.assets[0];
      candidate = file.uri;
      const filename = "name" in file ? file.name : file.fileName;
      const size = "name" in file ? file.size : file.fileSize;
      const type = types.find(type => type === file.mimeType) ??
        photoTypes[(filename || file.uri).split(".").pop()?.toLowerCase() ?? ""];
      if (!type || (size ?? 0) > maxPhotoBytes)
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
      setShowSources(false);
      setBusy(false);
    }
  }
  async function saveProfile() {
    const account = profile.mediaAccount;
    if (!account || busy || !hasChanges) return;
    Keyboard.dismiss();
    setBusy(true);
    setError("");
    try {
      const requireAccount = () => {
        const current = useWorkspace.getState();
        if (current.mediaAccount !== account || current.locked)
          throw Error("The active account changed.");
      };
      requireAccount();
      if (changingEmail) {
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
    if (changingEmail) {
      setCurrent("");
      setCode("");
      setSent(true);
    } else if (navigation.isFocused()) navigation.goBack();
  }
  if (sent) return (
    <Sheet dense inline title="Edit profile" close={navigation.goBack}>
      <View style={{ gap: 18 }}>
        <SettingsStatus icon={MailCheck} tone="positive" title="Check your email"
          detail="Follow the confirmation instructions sent to your email addresses to finish the change." />
        <Action primary icon={Check} title="Done" onPress={navigation.goBack} />
      </View>
    </Sheet>
  );
  return (
    <Sheet dense inline title="Edit profile" dismissible={!busy} close={navigation.goBack}>
      <View style={{ gap: 18, paddingHorizontal: 6 }}>
        <View style={{ alignItems: "center", gap: 4 }}>
          <ProfileAvatar name={name || profile.name} uri={draft?.uri ?? profile.cloudAvatar ?? profile.avatar}
            label="Change profile photo" disabled={busy} onPress={() => { Keyboard.dismiss(); setShowSources(true); }} />
          {draft ? <Action small plain icon={Undo2} title="Undo photo change" disabled={busy} onPress={() => setDraft(undefined)} />
            : <Label muted size={13} center>Tap the photo to change it</Label>}
        </View>
        <View pointerEvents={busy ? "none" : "auto"} style={{ gap: 14 }}>
          <Field variant="auth" hint="Display name" placeholder="Your name" autoComplete="name"
            value={name} onChangeText={text => setName(text.slice(0, 50))} />
          <Field variant="auth" hint="Email address" placeholder="Your email address" autoComplete="email"
            email value={email} onChangeText={setEmail} />
          {changingEmail && <>
            <Label muted size={13}>{validEmail ? "Confirm your identity to change your email address." : "Enter a valid email address."}</Label>
            <PasswordField current hint="Current password" placeholder="Enter your current password" value={current} onChangeText={setCurrent} />
            {profile.twoFactor && <Field variant="auth" hint="Authenticator code" placeholder="Enter your code" otp value={code} onChangeText={setCode} />}
          </>}
        </View>
        {!!error && <View accessibilityLiveRegion="polite"><Label size={14} center>{error}</Label></View>}
        <Action primary icon={busy ? Hourglass : Save} style={{ minHeight: 50 }} title={busy ? "Please wait…" : "Save changes"} onPress={saveProfile}
          disabled={busy || !hasChanges || !name.trim() || !validEmail ||
            (changingEmail && (!current || (profile.twoFactor && !code.trim())))} />
      </View>
      {showSources && (
        <Sheet dense title="Choose profile photo" dismissible={!busy} close={() => setShowSources(false)}>
          <View style={{ gap: 14, paddingTop: 10 }}>
            <Label muted size={13}>JPG, PNG or WebP up to 10 MB</Label>
            <SettingsGroup>
              <SettingsRow title="Files" detail="Browse folders and downloads" icon={FolderOpen}
                disabled={busy} onPress={() => choosePhoto("files")} />
              <SettingsRow title="Photos" detail="Choose from your photo library" icon={PhotoIcon}
                disabled={busy} onPress={() => choosePhoto("photos")} />
              <SettingsRow title="Gallery" detail="Browse albums on your device" icon={Images}
                disabled={busy} onPress={() => choosePhoto("gallery")} />
            </SettingsGroup>
          </View>
        </Sheet>
      )}
    </Sheet>
  );
}
