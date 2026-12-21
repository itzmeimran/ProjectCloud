import { ProfilePage } from "./ProfilePage";
import type { Props } from "../routes";
import { ShieldCheck, Lock, LogOut, UserRound, Clock, KeyRound, ChevronRight, type LucideIcon } from "lucide-react-native";
import React, { useState } from "react";
import { Platform, Switch, View } from "react-native";
import { SvgXml } from "react-native-svg";
import { Action, ButtonSurface, Label, Field, Sheet, useColors } from "../ui";
import { api, checked, verifyFactor, withIdentity } from "../services/supabase";
import { auth, useWorkspace, workspace } from "../services/workspace";

export function Security({ navigation }: Pick<Props<"Utility">, "navigation">) {
  const c = useColors();
  const [panel, setPanel] = useState<"factor" | "delay" | "sessions" | null>(null);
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
  function switchRow(title: string, value: boolean, change: (next: boolean) => void) {
    return (
      <View style={{ flexDirection: "row", alignItems: "center", minHeight: 53, gap: 10, borderBottomWidth: 1, borderColor: c.line }}>
        <View style={{ flex: 1 }}><Label size={14}>{title}</Label></View>
        <Switch accessibilityLabel={title} value={value} disabled={busy} onValueChange={change}
          trackColor={{ false: c.line, true: c.accent }} thumbColor="#ffffff" ios_backgroundColor={c.line} />
      </View>
    );
  }
  function row(title: string, Icon: LucideIcon, press: () => void, detail?: string) {
    return (
      <ButtonSurface disabled={busy} onPress={press} style={{ flexDirection: "row", alignItems: "center", minHeight: 66,
        paddingHorizontal: 10, gap: 12, borderBottomWidth: 1, borderColor: c.line }}>
        <View style={{ width: 40, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: c.tint }}>
          <Icon size={19} color={c.accent} />
        </View>
        <View style={{ flex: 1 }}><Label size={13} strong>{title}</Label>{detail && <Label size={12} muted>{detail}</Label>}</View>
        <ChevronRight size={17} color={c.muted} />
      </ButtonSurface>
    );
  }
  const delay = (minutes: number) => minutes === 0 ? "Immediately" : "After " + minutes + (minutes === 1 ? " minute" : " minutes");
  return (
    <ProfilePage title="Security and privacy" navigation={navigation}>
      {switchRow("Two-factor authentication", twoFactor, () => {
        setMessage("");
        setPanel("factor");
        if (!twoFactor) void run(enroll);
      })}
      {Platform.OS === "android" && switchRow("Biometric unlock", lockMinutes >= 0, enabled =>
        void run(() => auth.configureLock(enabled ? 0 : -1)))}
      <View>
        {Platform.OS === "android" && lockMinutes >= 0 && row("Auto-lock delay", Lock, () => setPanel("delay"), delay(lockMinutes))}
        {row("Connected devices", UserRound, () => navigation.push("Utility", { page: "Connected devices" }))}
        {row("Login activity", Clock, () => navigation.push("Utility", { page: "Login activity" }))}
        {row("Change password", KeyRound, () => navigation.push("Utility", { page: "Change password" }))}
        {row("Sign out other sessions", LogOut, () => { setMessage(""); setPanel("sessions"); })}
      </View>
      {!panel && !!message && <Label muted>{message}</Label>}
      {panel === "delay" && <Sheet title="Auto-lock delay" close={close}>
        {[0, 1, 5].map(n => <Action key={n} outline={lockMinutes !== n} disabled={busy} title={delay(n)} icon={Lock}
          onPress={() => run(async () => { await auth.configureLock(n); setPanel(null); })} />)}
        {!!message && <Label muted>{message}</Label>}
      </Sheet>}
      {panel === "sessions" && <Sheet title="Sign out other sessions?" close={close}>
        <Label muted>You’ll stay signed in on this device.</Label>
        <Action disabled={busy} title="Sign out other sessions" icon={LogOut} onPress={() => run(async () => {
          checked(await api.auth.signOut({ scope: "others" }));
          setPanel(null);
          setMessage("Other sessions signed out.");
        })} />
        {!!message && <Label muted>{message}</Label>}
      </Sheet>}
      {panel === "factor" && <Sheet title="Two-factor authentication" close={close}>
        {setup && <>
          <Label>Scan this code in your authenticator app or enter the setup key.</Label>
          <SvgXml xml={setup.xml} width={190} height={190} />
          <Label>{setup.secret}</Label>
        </>}
        {twoFactor && <Field hint="Current password" secret value={password} onChangeText={setPassword} />}
        {(setup || twoFactor) && <Field hint="Authenticator code" value={code} onChangeText={setCode} />}
        <Action disabled={busy || (!!setup || twoFactor) && (!code.trim() || twoFactor && !password)}
          icon={ShieldCheck} title={setup ? "Confirm setup" : twoFactor ? "Disable authenticator" : "Set up authenticator"}
          onPress={() => run(submit)} />
        <Label muted>If you lose your authenticator, contact the platform owner for identity verification.</Label>
        {!!message && <Label muted>{message}</Label>}
      </Sheet>}
    </ProfilePage>
  );
}
