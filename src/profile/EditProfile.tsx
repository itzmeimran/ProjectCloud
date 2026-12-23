import React, { useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { Alert, Image, Platform, View } from "react-native";
import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";
import { FolderOpen, Images, Image as PhotoIcon, Save, Hourglass } from "lucide-react-native";
import type { Props } from "../routes";
import { Action, Field, Label, Row, Sheet } from "../ui";
import { api, checked, withIdentity } from "../services/supabase";
import { useWorkspace, workspace } from "../services/workspace";
import { EditableAvatar } from "./Avatar";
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
  const changingEmail = email.trim() !== profile.email;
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
  return (
    <Sheet dense inline title="Edit profile" close={navigation.goBack}>
      <View style={{ gap: 18 }}>
        <View style={{ alignItems: "center", gap: 12 }}>
          <EditableAvatar name={name} uri={draft?.uri ?? profile.cloudAvatar ?? profile.avatar}
            size={108} label="Change profile photo" disabled={busy} onPress={() => setShowSources(true)} />
          <Label muted size={13} center>JPG, PNG or WebP up to 10 MB</Label>
        </View>
        <View style={{ gap: 12 }}>
          <Field hint="Name" value={name} onChangeText={text => setName(text.slice(0, 50))} />
          <Field hint="Email address" email value={email} onChangeText={setEmail} />
          {changingEmail && <>
            <Field hint="Current password" secret value={current} onChangeText={setCurrent} />
            {profile.twoFactor && <Field hint="Authenticator code" otp value={code} onChangeText={setCode} />}
            <Label muted size={13}>Confirm your new address using the verification email.</Label>
          </>}
        </View>
        {!!error && <Label>{error}</Label>}
        <Action primary icon={busy ? Hourglass : Save} style={{ borderRadius: 11 }} title={busy ? "Please wait…" : "Save changes"} onPress={saveProfile}
          disabled={busy || !name.trim() || !/^\S+@\S+\.\S+$/.test(email.trim()) ||
            (changingEmail && (!current || (profile.twoFactor && !code.trim())))} />
      </View>
      {showSources && (
        <Sheet dense title="Choose profile photo" close={() => setShowSources(false)}>
          <Row title="Files" detail="Browse folders and downloads" icon={FolderOpen}
            onPress={() => choosePhoto("files")} />
          <Row title="Photos" detail="Choose from your photo library" icon={PhotoIcon}
            onPress={() => choosePhoto("photos")} />
          <Row title="Gallery" detail="Browse albums on your device" icon={Images}
            onPress={() => choosePhoto("gallery")} />
        </Sheet>
      )}
    </Sheet>
  );
}
