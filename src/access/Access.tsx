import { SafeAreaView } from "react-native-safe-area-context";
import { Backdrop } from "../Artwork";
import {
  SkipForward, UserPlus, LogIn, EyeOff, Eye, LoaderCircle, Mail, KeyRound, ShieldCheck,
  ChevronLeft,
  CloudUpload,
  ArrowRight,
  Folder,
  Share2,
} from "lucide-react-native";
import { BrandMark } from "../BrandMark";
import React, { useState } from "react";
import { View } from "react-native";
import { Action, brand, Field, Label, Page, report, useColors } from "../ui";
import { Props } from "../routes";
import { auth, useWorkspace } from "../services/workspace";
import {
  api,
  checked,
  temporaryClient,
  verifyFactor,
} from "../services/supabase";
export function Access({ route, navigation }: Props<"Access">) {
  const mode = route.params.mode,
    c = useColors();
  const [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [name, setName] = useState(""),
    [code, setCode] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [step, setStep] = useState(0),
    [show, setShow] = useState(false);
  const challenge = useWorkspace((s) => s.challenge);
  const [resending, setResending] = useState(false);
  const [totp, setTotp] = useState("");
  const flow = route.params.flow;
  const welcome = mode === "Welcome",
    forgot = mode === "Forgot password",
    reset = mode === "Reset password",
    verify = mode === "Verify",
    register = mode === "Register";
  async function resend() {
    if (busy || resending || !route.params.email) return;
    setResending(true);
    try {
      checked(
        await api.auth.resend({ type: "signup", email: route.params.email }),
      );
      setError("If confirmation is pending, check your inbox for a new code.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setResending(false);
    }
  }
  async function submit() {
    setError("");
    setBusy(true);
    try {
      const address = (route.params.email || email).trim();
      if (verify) {
        if (!/^\d{6,10}$/.test(code.trim()))
          throw Error("Enter the numeric code you received.");
        if (flow === "login") await verifyFactor(api, challenge, code);
        else
          checked(
            await api.auth.verifyOtp({
              email: address,
              token: code.trim(),
              type: "signup",
            }),
          );
        return;
      }
      if (!/^\S+@\S+\.\S+$/.test(address))
        throw Error("Enter a valid email address.");
      if (forgot) {
        const result = await api.auth.resetPasswordForEmail(address);
        if (
          result.error?.status === 429 ||
          (result.error && !result.error.status)
        )
          checked(result);
        navigation.push("Access", {
          mode: "Reset password",
          email: address,
          flow: "recover",
        });
        return;
      }
      if ((register || reset) && password.length < 8)
        throw Error("Use at least eight characters.");
      if (reset) {
        const recovery = temporaryClient();
        try {
          checked(
            await recovery.auth.verifyOtp({
              email: address,
              token: code.trim(),
              type: "recovery",
            }),
          );
          const factor = checked(await recovery.auth.mfa.listFactors()).totp[0];
          if (factor) await verifyFactor(recovery, factor.id, totp);
          checked(await recovery.auth.updateUser({ password }));
        } finally {
          await recovery.auth.signOut({ scope: "local" });
        }
        navigation.replace("Access", { mode: "Sign in" });
      } else if (register) {
        if (!name.trim()) throw Error("Enter your display name.");
        const result = await api.auth.signUp({
          email: address,
          password,
          options: { data: { display_name: name.trim() } },
        });
        if (result.error && result.error.code !== "user_already_exists")
          checked(result);
        navigation.replace("Access", {
          mode: "Verify",
          flow: "register",
          email: address,
        });
      } else
        checked(
          await api.auth.signInWithPassword({ email: address, password }),
        );
      setPassword("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const steps = [
    [
      "Your files, together",
      "Keep photos, documents, and projects in a single personal library.",
    ],
    [
      "Back up what matters",
      "Choose which photos to back up and when to use Wi-Fi.",
    ],
    [
      "Share on your terms",
      "Invite people, choose their permissions, and control when a link expires.",
    ],
  ];
  const SymbolIcon = [Folder, CloudUpload, Share2][step];
  const title =
    verify && flow === "register"
      ? "Verify your email"
      : register
        ? "Sign up"
        : mode === "Sign in"
          ? "Log in"
          : mode;
  function renderAccess(children: React.ReactNode) {
    function back() {
      if (challenge) {
        void auth.logout().catch(report);
        return;
      }
      if (mode === "Introduction" && step > 0) setStep(step - 1);
      else if (navigation.canGoBack()) navigation.goBack();
      else
        navigation.replace("Access", {
          mode: welcome ? "Introduction" : "Welcome",
        });
    }
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }}>
        <Backdrop />
        <View
          style={{
            paddingHorizontal: 22,
            paddingBottom: 8,
            minHeight: 56,
            flexDirection: "row",
            alignItems: "center",
            gap: 6,
          }}
        >
          <Action iconOnly plain title="Back" icon={ChevronLeft} onPress={back} />
          <Label strong size={16}>
            {brand}
          </Label>
        </View>
        <Page transparent inset={26} gap={welcome ? 12 : 15}>
          {children}
        </Page>
      </SafeAreaView>
    );
  }
  if (mode === "Introduction")
    return renderAccess(
      <>
        <View
          style={{
            alignSelf: "center",
            marginTop: 30,
            marginBottom: 8,
            backgroundColor: c.tint,
            borderRadius: 24,
            width: 88,
            height: 88,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <SymbolIcon size={44} strokeWidth={1.7} color={c.accent} />
        </View>
        <Label center size={28} strong>
          {steps[step][0]}
        </Label>
        <View style={{ marginTop: -4, marginBottom: 8 }}>
          <Label center muted size={14}>
            {steps[step][1]}
          </Label>
        </View>
        <Label muted size={11} strong>
          {step + 1} / 3
        </Label>
        <Action
          primary
          iconPosition="end"
          icon={ArrowRight}
          title={step === 2 ? "Get started" : "Next"}
          onPress={() =>
            step === 2
              ? navigation.replace("Access", { mode: "Welcome" })
              : setStep(step + 1)
          }
        />
        <Action
          plain
          icon={SkipForward} iconPosition="end"
          title="Skip introduction"
          onPress={() => navigation.replace("Access", { mode: "Welcome" })}
        />
      </>,
    );
  return renderAccess(
    <>
      <View
        style={{
          alignItems: "center",
          marginTop: 22,
          marginBottom: welcome ? 7 : 4,
        }}
      >
        <BrandMark size={140} />
      </View>
      {welcome ? (
        <>
          <Label center strong size={28}>
            Welcome to {brand}
          </Label>
          <View style={{ marginBottom: 7 }}>
            <Label center muted size={14}>
              Your files, photos, and shared projects in one place.
            </Label>
          </View>
          <Action
            primary
            icon={UserPlus}
            title="Create an account"
            onPress={() => navigation.push("Access", { mode: "Register" })}
          />
          <Action
            outline
            icon={LogIn}
            title="Log in"
            onPress={() => navigation.push("Access", { mode: "Sign in" })}
          />
          {["Google", "Apple"].map((provider) => (
            <Action
              outline
              key={provider}
              icon={LogIn}
              title={"Continue with " + provider}
              onPress={() => setError(provider + " sign-in is unavailable.")}
            />
          ))}
          {!!error && (
            <Label center muted>
              {error}
            </Label>
          )}
        </>
      ) : (
        <>
          <Label center size={28} strong>
            {title}
          </Label>
          <View style={{ marginTop: -4, marginBottom: 16 }}>
            <Label center muted size={14}>
              {reset
                ? "Enter your recovery email code and a new password."
                : verify
                  ? flow === "login"
                    ? "Enter the current code from your authenticator."
                    : "Enter the one-time code sent to " +
                      route.params.email +
                      " to verify your account."
                  : "Use your CloudSpace email address."}
            </Label>
          </View>
          {register && (
            <Field hint="Your name" value={name} onChangeText={setName} />
          )}
          {register && (
            <Label muted>
              Use the email address on your CloudSpace invitation.
            </Label>
          )}
          {!reset && !verify && (
            <Field
              hint="Email address"
              email
              value={email}
              onChangeText={setEmail}
            />
          )}
          {!forgot && !verify && (
            <Field
              secret={!show}
              hint={reset ? "New password" : "Password"}
              value={password}
              onChangeText={setPassword}
            />
          )}
          {!forgot && !verify && (
            <View style={{ alignSelf: "flex-start", marginLeft: -16 }}>
              <Action
                plain
                icon={show ? EyeOff : Eye}
                title={show ? "Hide password" : "Show password"}
                onPress={() => setShow(!show)}
              />
            </View>
          )}
          {(verify || reset) && (
            <Field
              hint={
                flow === "login"
                  ? "Authenticator code"
                  : "Email verification code"
              }
              otp
              value={code}
              onChangeText={setCode}
            />
          )}
          {reset && (
            <Field
              hint="Authenticator code (if enrolled)"
              otp
              value={totp}
              onChangeText={setTotp}
            />
          )}
          {(flow === "login" || reset) && (
            <Label muted>
              Lost your authenticator? Contact the CloudSpace owner to verify
              your identity and restore access. Never share passwords or codes.
            </Label>
          )}
          {!!error && <Label>{error}</Label>}
          <Action
            primary
            icon={busy ? LoaderCircle : forgot ? Mail : reset ? KeyRound : verify ? ShieldCheck : register ? UserPlus : LogIn}
            title={
              busy
                ? "Please wait"
                : forgot
                  ? "Send recovery email"
                  : reset
                    ? "Save password"
                    : verify
                      ? "Verify code"
                      : title
            }
            disabled={busy || resending || (verify && !code.trim())}
            onPress={submit}
          />
          {verify && flow === "register" && (
            <Action
              plain
              icon={Mail}
              title={resending ? "Sending..." : "Resend code"}
              disabled={busy || resending}
              onPress={resend}
            />
          )}
          {mode === "Sign in" && (
            <Action
              plain
              icon={ShieldCheck}
              title="Enter or resend verification code"
              disabled={!email.trim()}
              onPress={() =>
                navigation.push("Access", {
                  mode: "Verify",
                  email: email.trim(),
                  flow: "register",
                })
              }
            />
          )}
          {mode === "Sign in" && (
            <Action
              plain
              icon={KeyRound}
              title="Forgot password?"
              onPress={() =>
                navigation.push("Access", { mode: "Forgot password" })
              }
            />
          )}
        </>
      )}
    </>,
  );
}
