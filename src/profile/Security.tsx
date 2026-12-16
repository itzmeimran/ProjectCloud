import { ShieldCheck, LockKeyholeOpen, Lock, LogOut } from "lucide-react-native";
import React, { useState } from "react";
import { Platform } from "react-native";
import { SvgXml } from "react-native-svg";
import { Action, Label, Field } from "../ui";
import { api, checked, verifyFactor, withIdentity } from "../services/supabase";
import { auth, useWorkspace, workspace } from "../services/workspace";

export function Security() {
  const { twoFactor, email, lockMinutes } = useWorkspace();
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
  }
  return (
    <>
      <Label strong>Two-factor authentication</Label>
      <Label>
        {twoFactor ? "Authenticator enabled" : "Authenticator disabled"}
      </Label>
      {setup && (
        <>
          <SvgXml xml={setup.xml} width={190} height={190} />
          <Label>Manual setup key</Label>
          <Label>{setup.secret}</Label>
        </>
      )}
      {twoFactor && (
        <Field
          hint="Current password"
          secret
          value={password}
          onChangeText={setPassword}
        />
      )}
      {(setup || twoFactor) && (
        <Field hint="Authenticator code" value={code} onChangeText={setCode} />
      )}
      <Action
        disabled={busy}
        icon={ShieldCheck}
        title={
          setup
            ? "Confirm setup"
            : twoFactor
              ? "Disable authenticator"
              : "Set up authenticator"
        }
        onPress={() => run(submit)}
      />
      <Label muted>
        If you lose your authenticator, contact the platform owner for identity
        verification.
      </Label>
      {Platform.OS === "android" && (
        <>
          <Label strong>Device lock</Label>
          <Label>
            {lockMinutes < 0
              ? "Off"
              : lockMinutes === 0
                ? "Lock immediately on leaving"
                : "Lock after " + lockMinutes + " minutes away"}
          </Label>
          {[-1, 0, 1, 5]
            .filter((n) => n !== lockMinutes)
            .map((n) => (
              <Action
                key={n}
                disabled={busy}
                icon={n < 0 ? LockKeyholeOpen : Lock}
                title={
                  n < 0
                    ? "Turn off device lock"
                    : n === 0
                      ? "Lock immediately"
                      : "Lock after " + n + " min"
                }
                onPress={() => run(() => auth.configureLock(n))}
              />
            ))}
        </>
      )}
      <Action
        disabled={busy}
        icon={LogOut}
        title="Sign out other sessions"
        onPress={() =>
          run(async () => {
            checked(await api.auth.signOut({ scope: "others" }));
            setMessage("Other sessions signed out.");
          })
        }
      />
      {!!message && <Label>{message}</Label>}
    </>
  );
}
