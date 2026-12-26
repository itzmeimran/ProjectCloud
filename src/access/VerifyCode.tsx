import React, { useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";
import { KeyRound, LoaderCircle, Mail, ShieldCheck } from "lucide-react-native";
import { Action, Label, OtpInput, useColors } from "../ui";
import type { Props } from "../routes";
import { api, verifyFactor } from "../services/supabase";
import {
  emailCodeLength,
  openRecovery,
  recoveryRedirect,
  sendCode,
  signupRedirect,
  startRecovery,
  verifyEmail,
} from "../services/emailCodes";
import { useWorkspace } from "../services/workspace";
import { PasswordField, PasswordHeader } from "./PasswordForm";

type Recovery = Awaited<ReturnType<typeof startRecovery>>;

function Resend({
  sentAt,
  disabled,
  onPress,
  link,
}: {
  link: boolean;
  sentAt: number;
  disabled: boolean;
  onPress: () => void;
}) {
  const [now, setNow] = useState(Date.now);
  const seconds = Math.max(0, Math.ceil((sentAt + 60000 - now) / 1000));
  useEffect(() => {
    if (!seconds) return;
    const timer = setTimeout(() => setNow(Date.now()), 1000);
    return () => clearTimeout(timer);
  }, [seconds, now]);
  return (
    <Action
      plain
      small
      icon={Mail}
      title={`Resend ${link ? "link" : "code"}${seconds ? " in " + seconds + "s" : ""}`}
      disabled={disabled || seconds > 0}
      onPress={onPress}
    />
  );
}

export function VerifyCode({ route, navigation }: Props<"Access">) {
  const { email = "", flow = "register" } = route.params;
  const challenge = useWorkspace((s) => s.challenge);
  const c = useColors();
  const [sentAt, setSentAt] = useState(route.params.sentAt ?? 0);
  const [stage, setStage] = useState<"email" | "factor" | "password">(
    flow === "login" ? "factor" : "email",
  );
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const recovery = useRef<Recovery | null>(null);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      void recovery.current?.close();
    };
  }, []);

  const id = route.params.recoveryId;
  const [invalidLink, setInvalidLink] = useState(false);
  useEffect(() => {
    if (!id) return;
    let active = true;
    void Promise.resolve().then(async () => {
      if (!active) return;
      try {
        const session = await openRecovery(id);
        if (!active || !navigation.isFocused()) return void session.close();
        recovery.current = session;
        setStage(session.needsFactor ? "factor" : "password");
      } catch {
        if (active) setInvalidLink(true);
      }
    });
    return () => {
      active = false;
    };
  }, [id, navigation]);

  const waiting = flow === "recover" && !!recoveryRedirect && stage === "email";
  const linkSignup = flow === "register" && !!signupRedirect;
  const factor = stage === "factor";
  const saving = stage === "password";
  const length = factor ? 6 : emailCodeLength;
  async function submit(resend = false) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (flow === "login") {
        await verifyFactor(api, challenge, code);
      } else if (resend) {
        await sendCode(flow, email);
        setSentAt(Date.now());
        setCode("");
      } else if (flow !== "recover") {
        await verifyEmail(email, code);
      } else if (saving) {
        if (await recovery.current!.save(password)) return;
        setPassword("");
        if (navigation.isFocused())
          navigation.reset({
            index: 1,
            routes: [
              { name: "Access", params: { mode: "Welcome" } },
              {
                name: "Access",
                params: { mode: "Sign in", email, passwordChanged: true },
              },
            ],
          });
      } else if (factor) {
        await recovery.current!.confirmFactor(code);
        setCode("");
        setStage("password");
      } else {
        const session = await startRecovery(email, code);
        if (!mounted.current || !navigation.isFocused()) {
          await session.close();
          return;
        }
        recovery.current = session;
        setCode("");
        setStage(session.needsFactor ? "factor" : "password");
      }
    } catch (e) {
      setError((e as Error).message);
      if (!resend) setCode("");
    } finally {
      setBusy(false);
    }
  }

  if (waiting)
    return (
      <>
        <Mail size={48} color={c.accent} style={{ alignSelf: "center" }} />
        <Label center strong size={26}>
          {invalidLink ? "Request a new link" : id ? "Checking your link…" : "Check your email"}
        </Label>
        {invalidLink ? (
          <>
            <Label center muted>
              This link expired or was opened on a different device. Request a new link on this phone.
            </Label>
            <Action
              primary
              icon={Mail}
              title="Request another link"
              onPress={() => navigation.replace("Access", { mode: "Forgot password" })}
            />
          </>
        ) : (
          !id && (
            <>
              <Label center muted>
                If you have an account, we’ll send a reset link to
              </Label>
              <Label center strong>
                {email}
              </Label>
              <Label center muted>
                Open the latest link on this phone and tap Open ProjectCloud to choose a new password.
              </Label>
              {!!error && <Label center>{error}</Label>}
              <Resend link key={sentAt} sentAt={sentAt} disabled={busy} onPress={() => submit(true)} />
              <Action
                outline
                icon={Mail}
                title="Change email"
                disabled={busy}
                onPress={() => navigation.goBack()}
              />
            </>
          )
        )}
      </>
    );
  return (
    <>
      {saving ? (
        <>
          <PasswordHeader reset />
          <PasswordField
            hint="New password"
            placeholder="At least 8 characters"
            value={password}
            onChangeText={(value) => {
              setPassword(value);
              setError("");
            }}
          />
        </>
      ) : (
        <>
          <View
            style={{
              alignSelf: "center",
              width: 84,
              height: 84,
              borderRadius: 42,
              backgroundColor: c.tint,
              alignItems: "center",
              justifyContent: "center",
              marginBottom: 4,
            }}
          >
            {factor ? <ShieldCheck size={36} color={c.accent} /> : <Mail size={36} color={c.accent} />}
          </View>
          <View style={{ gap: 8, marginBottom: 8 }}>
            <Label center strong size={26}>
              {linkSignup
                ? "Check your email"
                : factor
                  ? "Two-step verification"
                  : flow === "register"
                    ? "Verify your email"
                    : "Check your email"}
            </Label>
            <Label center muted size={14}>
              {linkSignup
                ? "Open the confirmation link to finish setting up your ProjectCloud account."
                : factor
                  ? "Enter the current code from your authenticator."
                  : flow === "register"
                    ? "Enter the code sent to your email to finish creating your account."
                    : `If you have an account, look for a ${emailCodeLength}-digit code at`}
            </Label>
            {!factor && (
              <Label center strong size={15}>
                {email}
              </Label>
            )}
          </View>
          {linkSignup ? (
            <Label center muted size={14}>
              Tap Open ProjectCloud on this phone to sign in automatically.
            </Label>
          ) : (
            <OtpInput
              key={stage}
              hint={
                factor ? "Authenticator code" : flow === "recover" ? "Password reset code" : "Email code"
              }
              length={length}
              value={code}
              disabled={busy}
              onChangeText={(value) => {
                setCode(value);
                setError("");
              }}
            />
          )}
          {factor && (
            <Label muted size={13}>
              Lost your authenticator? Contact the ProjectCloud owner to restore access.
            </Label>
          )}
        </>
      )}
      {!!error && (
        <Text accessibilityRole="alert" style={{ color: c.danger, textAlign: "center" }}>
          {error}
        </Text>
      )}
      <Action
        primary
        style={{ minHeight: 50, marginTop: 6 }}
        icon={busy ? LoaderCircle : saving ? KeyRound : ShieldCheck}
        title={linkSignup ? "Go to login" : busy ? "Please wait" : saving ? "Save password" : "Verify code"}
        disabled={busy || (!linkSignup && (saving ? !password : code.length !== length))}
        onPress={() => (linkSignup ? navigation.replace("Access", { mode: "Sign in", email }) : submit())}
      />
      {stage === "email" && (
        <Resend
          link={linkSignup}
          key={sentAt}
          sentAt={sentAt}
          disabled={busy}
          onPress={() => submit(true)}
        />
      )}
    </>
  );
}
