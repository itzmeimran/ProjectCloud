import * as DocumentPicker from "expo-document-picker";
import { Avatar } from "./Avatar";
import { preparePhoto, discardPhoto } from "./photo";
import { Alert, Image, Platform, Pressable, View } from "react-native";
import { UserRound, Lock, Trash2, ChevronRight } from "lucide-react-native";
import {
  Page,
  useColors,
  layout,
  Action,
  Label,
  Field,
  Sheet,
  report,
} from "../ui";
import React, { useState } from "react";
import { workspace, useWorkspace } from "../services/workspace";
import { api, checked, withIdentity } from "../services/supabase";
export type AccountMode =
  "Edit profile" | "Change password" | "Request account deletion";
export function AccountDialog({
  mode,
  close,
}: {
  mode: AccountMode;
  close: () => void;
}) {
  const profile = useWorkspace();
  const [name, setName] = useState(profile.name),
    [email, setEmail] = useState(profile.email ?? ""),
    [password, setPassword] = useState(""),
    [repeat, setRepeat] = useState("");
  const [current, setCurrent] = useState(""),
    [code, setCode] = useState("");
  const [draft, setDraft] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  React.useEffect(
    () => () => {
      if (Platform.OS === "web" && draft?.startsWith("blob:"))
        URL.revokeObjectURL(draft);
    },
    [draft],
  );
  async function choosePhoto() {
    try {
      const types = ["image/jpeg", "image/png", "image/webp"];
      const result = await DocumentPicker.getDocumentAsync({
        type: types,
        base64: false,
      });
      if (result.canceled) return;
      const file = result.assets[0];
      if (
        (file.mimeType
          ? !types.includes(file.mimeType)
          : !/\.(jpe?g|png|webp)$/i.test(file.name)) ||
        (file.size ?? 0) > 10 * 1024 * 1024
      )
        throw Error("Choose a JPG, PNG or WebP up to 10 MB.");
      setBusy(true);
      await Image.getSize(file.uri);
      setDraft(file.uri);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not open this picture.");
    } finally {
      setBusy(false);
    }
  }
  async function saveProfile() {
    setBusy(true);
    let avatar;
    try {
      avatar = draft ? await preparePhoto(draft) : undefined;
      if (email.trim() !== profile.email) {
        await withIdentity(profile.email!, current, code, async (client) => {
          checked(await client.auth.updateUser({ email: email.trim() }));
        });
      }
      const { user } = checked(await api.auth.getUser());
      checked(
        await api
          .from("cloud_profiles")
          .update({ display_name: name.trim() })
          .eq("user_id", user!.id)
          .select("user_id")
          .single(),
      );
      await workspace.preferences({
        name: name.trim(),
        ...(avatar ? { avatar } : {}),
      });
    } catch (e) {
      discardPhoto(avatar);
      setBusy(false);
      report(e);
      return;
    }
    close();
    if (avatar) discardPhoto(profile.avatar);
    if (email.trim() !== profile.email)
      Alert.alert(
        "Check your email",
        "Follow the confirmation instructions sent to your email addresses.",
      );
  }
  const credentials = (
    <>
      <Field
        hint="Current password"
        secret
        value={current}
        onChangeText={setCurrent}
      />
      {profile.twoFactor && (
        <Field hint="Authenticator code" value={code} onChangeText={setCode} />
      )}
    </>
  );
  async function sensitive() {
    setBusy(true);
    try {
      await withIdentity(profile.email!, current, code, async (client) => {
        if (mode === "Change password")
          checked(await client.auth.updateUser({ password }));
        else checked(await client.rpc("cloud_request_deletion"));
      });
      close();
      Alert.alert(
        mode === "Change password"
          ? "Password updated"
          : "Deletion request received",
      );
    } catch (e) {
      report(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet
      close={busy ? () => {} : close}
      title={mode === "Request account deletion" ? mode + "?" : mode}
    >
      {mode === "Edit profile" ? (
        <>
          <View style={[layout.row, { gap: 12 }]}>
            <Avatar name={name} uri={draft ?? profile.avatar} size={52} />
            <View style={{ flex: 1, gap: 4 }}>
              <Action
                title="Choose profile picture"
                disabled={busy}
                onPress={choosePhoto}
              />
              <Label muted size={12}>
                JPG, PNG or WebP, up to 10 MB.
              </Label>
            </View>
          </View>
          {error ? <Label>{error}</Label> : null}
          <Field
            hint="Name"
            value={name}
            onChangeText={(s) => setName(s.slice(0, 50))}
          />
          <Field
            hint="Email address"
            email
            value={email}
            onChangeText={setEmail}
          />
          {email.trim() !== profile.email && (
            <>
              {credentials}
              <Label muted>
                Confirm the change using the verification email.
              </Label>
            </>
          )}
          <Action
            title="Save changes"
            primary
            disabled={
              busy || !name.trim() || !/^\S+@\S+\.\S+$/.test(email.trim())
            }
            onPress={saveProfile}
          />
        </>
      ) : mode === "Change password" ? (
        <>
          {credentials}
          <Field
            hint="New password"
            value={password}
            onChangeText={setPassword}
            secret
          />
          <Field
            hint="Confirm password"
            value={repeat}
            onChangeText={setRepeat}
            secret
          />
          <Label muted>
            {repeat && password !== repeat
              ? "Both passwords must match."
              : "Use at least eight characters."}
          </Label>
          <Action
            primary
            title="Change password"
            disabled={busy || password.length < 8 || password !== repeat}
            onPress={sensitive}
          />
        </>
      ) : (
        <>
          <Label>
            The owner will review your request and coordinate removal of stored
            data.
          </Label>
          {credentials}

          <Action
            title="Submit deletion request"
            disabled={busy}
            primary
            onPress={sensitive}
          />
        </>
      )}
    </Sheet>
  );
}

export function AccountSettings() {
  const c = useColors();
  const [dialog, setDialog] = useState<AccountMode | null>(null);
  const actions = [
    ["Edit profile", UserRound],
    ["Change password", Lock],
    ["Request account deletion", Trash2],
  ] as const;
  return (
    <Page transparent gap={0}>
      <Label size={28} strong>
        Account settings
      </Label>
      <View style={{ marginTop: 8 }}>
        {actions.map(([title, Icon], i) => (
          <Pressable
            key={title}
            accessibilityRole="button"
            onPress={() => setDialog(title)}
            style={({ pressed }) => [
              layout.row,
              {
                minHeight: 74,
                paddingHorizontal: 10,
                borderTopWidth: i ? 1 : 0,
                borderColor: c.line,
                backgroundColor: pressed ? c.tint : "transparent",
              },
            ]}
          >
            <View
              style={{
                width: 40,
                height: 40,
                borderRadius: 10,
                backgroundColor: c.tint,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Icon size={20} color={c.accent} strokeWidth={1.5} />
            </View>
            <View style={{ flex: 1 }}>
              <Label size={13} strong>
                {title}
              </Label>
            </View>
            <ChevronRight color={c.ink} size={20} />
          </Pressable>
        ))}
      </View>
      {dialog && <AccountDialog mode={dialog} close={() => setDialog(null)} />}
    </Page>
  );
}
