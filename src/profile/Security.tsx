import {nativeMedia} from "../media/native";
import {PrivateCopies} from "./PrivateCopies";
import { SettingsGroup, SettingsRow, SettingsStatus, SettingsToggle } from "./SettingsGroup";
import { ProfilePage } from "./ProfilePage";
import { SignOutOthers } from "./SignOutOthers";
import type { Props } from "../routes";
import { ShieldCheck, ShieldAlert, Fingerprint, Lock, Monitor, Clock, KeyRound, Smartphone } from "lucide-react-native";
import React, { useState } from "react";
import { Clipboard, Platform, View } from "react-native";
import { Copy } from "lucide-react-native";
import { SvgXml } from "react-native-svg";
import { Action, Label, Field, Sheet } from "../ui";
import { PasswordField } from "../access/PasswordForm";
import { api, checked, verifyFactor, withIdentity } from "../services/supabase";
import { auth, useWorkspace, workspace } from "../services/workspace";

export function Security({ navigation }: Pick<Props<"Utility">, "navigation">) {
  const [panel, setPanel] = useState<"factor" | "delay" | null>(null);
  const twoFactor = useWorkspace(s => s.twoFactor);
  const email = useWorkspace(s => s.email);
  const lockMinutes = useWorkspace(s => s.lockMinutes);
  const [setup, setSetup] = useState<{
    id: string;
    secret: string;
    xml: string;
  }>();
  const [code, setCode] = useState(""),
    [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      await action();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Try again.");
    } finally {
      setBusy(false);
    }
  }
  async function enroll() {
    // An interrupted setup can leave an unverified factor. Replace it before retrying.
    const factors = checked(await api.auth.mfa.listFactors());
    for (const item of factors.all.filter(
      (f) => f.factor_type === "totp" && f.status === "unverified",
    ))
      checked(await api.auth.mfa.unenroll({ factorId: item.id }));
    const factor = checked(
      await api.auth.mfa.enroll({ factorType: "totp", issuer: "CloudSpace" }),
    );
    setSetup({
      id: factor.id,
      secret: factor.totp.secret,
      xml: factor.totp.qr_code.slice(factor.totp.qr_code.indexOf(",") + 1),
    });
  }
  async function submit() {
    if (setup) {
      await verifyFactor(api, setup.id, code);
      setSetup(undefined);
    } else if (twoFactor) {
      await withIdentity(email!, password, code, async (client) => {
        const factor = checked(await client.auth.mfa.listFactors()).totp[0];
        checked(await client.auth.mfa.unenroll({ factorId: factor.id }));
      });
      checked(await api.auth.refreshSession());
    } else {
      await enroll();
      return;
    }
    setCode("");
    setPassword("");
    await workspace.load();
    setPanel(null);
  }
  function close() {
    if (busy) return;
    setPanel(null);
    setSetup(undefined);
    setPassword("");
    setCode("");
    setMessage("");
  }
  const delay = (minutes: number) => minutes === 0 ? "Immediately" : "After " + minutes + (minutes === 1 ? " minute" : " minutes");
  return (
    <ProfilePage title="Security and privacy" navigation={navigation}>
      <View style={{ gap: 22, paddingBottom: 28 }}>
        <SettingsStatus
          icon={twoFactor ? ShieldCheck : ShieldAlert}
          tone={twoFactor ? "positive" : "attention"}
          title={twoFactor ? "Two-factor authentication is on" : "Two-factor authentication is off"}
          detail={twoFactor
            ? "Your authenticator adds a second step when you log in."
            : "Set up an authenticator to add a second step at login."}
        />
        <SettingsGroup title="Sign-in security">
          <SettingsToggle title="Two-factor authentication" icon={Smartphone} value={twoFactor}
            disabled={busy} onChange={enabled => {
              setMessage("");
              setPanel("factor");
              if (enabled) void run(enroll);
            }} />
          <SettingsRow title="Change password" icon={KeyRound} disabled={busy}
            onPress={() => navigation.push("Utility", { page: "Change password" })} />
        </SettingsGroup>
        {Platform.OS === "android" && (
          <SettingsGroup title="This device">
            <PrivateCopies/>
            <SettingsStatus icon={ShieldCheck} title="Screenshot protection is always on"
              detail="Android blocks screenshots and hides app screens in recordings." tone="positive" />
            <SettingsToggle title="App lock" detail="Use biometrics or your device screen lock. Foreground inactivity locks after at least one minute."
              icon={Fingerprint} value={lockMinutes >= 0} disabled={busy}
              onChange={enabled => void run(() => auth.configureLock(enabled ? 0 : -1))} />
            {lockMinutes >= 0 && <SettingsRow title="Auto-lock delay" icon={Lock}
              detail={delay(lockMinutes)} disabled={busy} onPress={() => { setMessage(""); setPanel("delay"); }} />}
          </SettingsGroup>
        )}
        <SettingsGroup title="Devices and activity">
          <SettingsRow title="Connected devices" icon={Monitor} disabled={busy}
            onPress={() => navigation.push("Utility", { page: "Connected devices" })} />
          <SettingsRow title="Login activity" icon={Clock} disabled={busy}
            onPress={() => navigation.push("Utility", { page: "Login activity" })} />
        </SettingsGroup>
        {!panel && !!message && <Label center muted size={13}>{message}</Label>}
        <SignOutOthers disabled={busy} />
      </View>
      {panel === "delay" && <Sheet title="Auto-lock delay" close={close} dismissible={!busy}>
        {[0, 1, 5].map(n => <Action key={n} outline={lockMinutes !== n} disabled={busy} title={delay(n)} icon={Lock}
          onPress={() => run(async () => { await auth.configureLock(n); setPanel(null); })} />)}
        {!!message && <Label muted>{message}</Label>}
      </Sheet>}
      {panel === "factor" && <Sheet title="Two-factor authentication" close={close} dismissible={!busy}>
        {setup && <>
          <Label>Scan this code in your authenticator app or enter the setup key.</Label>
          <View style={{ alignSelf: "center", backgroundColor: "#fff", padding: 12, borderRadius: 14 }}>
            <SvgXml xml={setup.xml} width={190} height={190} />
          </View>
          <Label center>{setup.secret}</Label>
          <Action small plain icon={Copy} title="Copy setup key" disabled={busy} onPress={() => run(async () => {
            if (nativeMedia?.copySetupKey) await nativeMedia.copySetupKey(setup.secret);
            else Clipboard.setString(setup.secret);
            setMessage("Setup key copied. Paste it into your authenticator app.");
          })} />
        </>}
        {twoFactor && <PasswordField current hint="Current password" placeholder="Enter your current password"
          value={password} onChangeText={setPassword} />}
        {(setup || twoFactor) && <Field variant="auth" otp hint="Authenticator code" value={code} onChangeText={setCode} />}
        <Action disabled={busy || (!!setup || twoFactor) && (!code.trim() || twoFactor && !password)}
          icon={ShieldCheck} title={setup ? "Confirm setup" : twoFactor ? "Disable authenticator" : "Set up authenticator"}
          onPress={() => run(submit)} />
        <Label muted>If you lose your authenticator, contact the platform owner for identity verification.</Label>
        {!!message && <Label muted>{message}</Label>}
      </Sheet>}
    </ProfilePage>
  );
}
