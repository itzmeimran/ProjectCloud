import { SafeAreaView } from "react-native-safe-area-context";
import { Backdrop } from "../Artwork";
import {
  SkipForward, UserPlus, LogIn, LoaderCircle, Mail, KeyRound, ShieldCheck,
  ChevronLeft,
  ArrowRight,
} from "lucide-react-native";
import { BrandMark } from "../BrandMark";
import { LibraryIllustration } from "./LibraryIllustration";
import { BackupIllustration } from "./BackupIllustration";
import { SharingIllustration } from "./SharingIllustration";
import { WelcomeIllustration } from "./WelcomeIllustration";
import { RecoveryIllustration } from "./RecoveryIllustration";
import { PasswordField, PasswordHeader } from "./PasswordForm";
import { AccountIllustration } from "./AccountIllustration";
import React, { useState } from "react";
import { Text, View } from "react-native";
import { Action, brand, Field, fonts, Label, Page, report, typeSize, useColors } from "../ui";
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
  const [email, setEmail] = useState(mode === "Forgot password" ? route.params.email ?? "" : ""),
    [password, setPassword] = useState(""),
    [name, setName] = useState(""),
    [code, setCode] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [step, setStep] = useState(0);
  const challenge = useWorkspace((s) => s.challenge);
  const [resending, setResending] = useState(false);
  const [unverifiedEmail, setUnverifiedEmail] = useState<string>();
  const [totp, setTotp] = useState("");
  const flow = route.params.flow;
  const welcome = mode === "Welcome",
    forgot = mode === "Forgot password",
    reset = mode === "Reset password",
    verify = mode === "Verify",
    register = mode === "Register",
    login = mode === "Sign in";
  const accountForm = register || login || forgot;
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
    setUnverifiedEmail(undefined);
    setBusy(true);
    try {
      const address = (accountForm ? email : route.params.email ?? "").trim();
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
      } else {
        const result = await api.auth.signInWithPassword({ email: address, password });
        if (result.error?.code === "email_not_confirmed") {
          setUnverifiedEmail(address);
          return;
        }
        checked(result);
      }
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
  const title =
    verify && flow === "register"
      ? "Verify your email"
      : register
        ? "Create account"
        : login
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
          {mode === "Introduction" ? (
            <>
              <BrandMark size={32} />
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                style={{ flexShrink: 1, fontFamily: fonts.heading, fontSize: typeSize(20), letterSpacing: -1, color: c.ink }}
              >
                ProjectCloud
              </Text>
            </>
          ) : (
            <>
              <Action iconOnly plain title="Back" icon={ChevronLeft} onPress={back} />
              {verify && <Label strong size={16}>{brand}</Label>}
            </>
          )}
          {mode === "Introduction" && step < steps.length - 1 && (
            <Action
              small plain
              style={{ marginLeft: "auto", gap: 4 }}
              title="Skip"
              icon={SkipForward}
              iconPosition="end"
              onPress={() => navigation.replace("Access", { mode: "Welcome" })}
            />
          )}
        </View>
        <Page transparent inset={26} gap={welcome || accountForm || reset ? 12 : 15}>
          {children}
        </Page>
      </SafeAreaView>
    );
  }
  if (mode === "Introduction")
    return renderAccess(
      <>
        <View style={{ height: 172, alignItems: "center", justifyContent: "center" }}>
          {step === 0 && <LibraryIllustration />}
          {step === 1 && <BackupIllustration />}
          {step === 2 && <SharingIllustration />}
        </View>
        <Label center size={28} strong>
          {steps[step][0]}
        </Label>
        <View style={{ marginTop: -4, marginBottom: 8 }}>
          <Label center muted size={14}>
            {steps[step][1]}
          </Label>
        </View>
        <View
          accessible
          accessibilityLabel={`Step ${step + 1} of ${steps.length}`}
          style={{ flexDirection: "row", justifyContent: "center", gap: 6, marginBottom: 10 }}
        >
          {steps.map(([title], index) => (
            <View key={title} style={{
              width: step === index ? 20 : 6, height: 6, borderRadius: 3,
              backgroundColor: step === index ? c.accent : c.line,
            }} />
          ))}
        </View>
        <Action
          primary
          style={{ minHeight: 50 }}
          iconPosition="end"
          icon={ArrowRight}
          title={step === steps.length - 1 ? "Get started" : "Next"}
          onPress={() =>
            step === steps.length - 1
              ? navigation.replace("Access", { mode: "Welcome" })
              : setStep(step + 1)
          }
        />
      </>,
    );
  return renderAccess(
    <>
      {welcome ? (
        <>
          <WelcomeIllustration />
          <View style={{ gap: 8, marginBottom: 18 }}>
            <Text style={{ textAlign: "center", color: c.ink, fontFamily: fonts.heading,
              fontSize: typeSize(26), letterSpacing: -0.8 }}>
              Welcome to ProjectCloud
            </Text>
            <Label center muted size={14}>
              Keep your files and photos together, wherever you go.
            </Label>
          </View>
          <Action
            primary
            style={{ minHeight: 50 }}
            icon={UserPlus}
            title="Create an account"
            onPress={() => navigation.push("Access", { mode: "Register" })}
          />
          <Action
            outline
            style={{ minHeight: 50 }}
            icon={LogIn}
            title="Log in"
            onPress={() => navigation.push("Access", { mode: "Sign in" })}
          />
        </>
      ) : (
        <>
          {reset ? <PasswordHeader reset /> : accountForm ? (
            <>
              {forgot ? <RecoveryIllustration /> : <AccountIllustration register={register} />}
              <View style={{ gap: 6, marginBottom: 8 }}>
                <Text style={{ textAlign: "center", color: c.ink, fontFamily: fonts.heading,
                  fontSize: typeSize(26), letterSpacing: -0.8 }}>
                  {forgot ? "Forgot password?" : register ? "Create your account" : "Welcome back"}
                </Text>
                <Label center muted size={14}>
                  {forgot
                    ? "Enter your account email to receive a password reset code."
                    : register
                      ? "Use the email address on your ProjectCloud invitation."
                      : "Log in to your ProjectCloud account."}
                </Label>
              </View>
              {register && (
                <Field variant="auth" hint="Your name" placeholder="Full name" autoComplete="name" value={name} onChangeText={setName} />
              )}
            </>
          ) : (
            <>
              <View style={{ alignItems: "center", marginTop: 22, marginBottom: 4 }}>
                <BrandMark size={140} />
              </View>
              <Label center size={28} strong>
                {title}
              </Label>
              <View style={{ marginTop: -4, marginBottom: 16 }}>
                <Label center muted size={14}>
                  {flow === "login"
                    ? "Enter the current code from your authenticator."
                    : "Enter the one-time code sent to " + route.params.email + " to verify your account."}
                </Label>
              </View>
            </>
          )}
          {accountForm && (
            <Field
              hint="Email address"
              email
              variant="auth"
              placeholder="you@example.com"
              autoComplete={login ? "username" : "email"}
              value={email}
              onChangeText={value => {
                setEmail(value);
                setUnverifiedEmail(undefined);
              }}
            />
          )}
          {reset && (
            <Field variant="auth" hint="Email reset code" placeholder="Enter the code from your email"
              otp value={code} onChangeText={setCode} />
          )}
          {!forgot && !verify && (
            <PasswordField current={login} hint={reset ? "New password" : "Password"}
              placeholder={login ? "Enter your password" : "At least 8 characters"}
              value={password} onChangeText={setPassword} />
          )}
          {login && (
            <Action plain small icon={KeyRound} title="Forgot password?"
              style={{ alignSelf: "flex-end", marginTop: -8, paddingHorizontal: 0 }}
              disabled={busy}
              onPress={() => navigation.push("Access", { mode: "Forgot password", email: email.trim() })} />
          )}
          {verify && (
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
              variant="auth"
              hint="Authenticator code (if enabled)"
              placeholder="Code from your authenticator"
              otp
              value={totp}
              onChangeText={setTotp}
            />
          )}
          {(flow === "login" || reset) && (
            <Label muted size={13}>
              Lost your authenticator? Contact the ProjectCloud owner to restore access.
              Never share passwords or codes.
            </Label>
          )}
          {!!error && <Label>{error}</Label>}
          {login && unverifiedEmail && unverifiedEmail === email.trim() && (
            <View style={{ gap: 2 }}>
              <Label center muted size={14}>Verify your email to log in.</Label>
              <Action
                plain small
                icon={ShieldCheck}
                title="Enter or resend verification code"
                disabled={busy}
                onPress={() => navigation.push("Access", {
                  mode: "Verify",
                  email: unverifiedEmail,
                  flow: "register",
                })}
              />
            </View>
          )}
          <Action
            primary
            style={accountForm || reset ? { minHeight: 50, marginTop: login ? 0 : 6 } : undefined}
            icon={busy ? LoaderCircle : forgot ? Mail : reset ? KeyRound : verify ? ShieldCheck : register ? UserPlus : LogIn}
            title={
              busy
                ? "Please wait"
                : forgot
                  ? "Send reset code"
                  : reset
                    ? "Save password"
                    : verify
                      ? "Verify code"
                      : title
            }
            disabled={busy || resending || (verify && !code.trim())}
            onPress={submit}
          />
          {forgot && (
            <Action plain small icon={ChevronLeft} title="Back to log in" disabled={busy}
              onPress={() => navigation.canGoBack()
                ? navigation.goBack()
                : navigation.replace("Access", { mode: "Sign in" })} />
          )}
          {(register || login) && (
            <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "center" }}>
              <Label muted size={13}>{register ? "Already have an account?" : "New to ProjectCloud?"}</Label>
              <Action plain small icon={register ? LogIn : UserPlus} title={register ? "Log in" : "Create an account"} disabled={busy}
                onPress={() => navigation.replace("Access", { mode: register ? "Sign in" : "Register" })} />
            </View>
          )}
          {verify && flow === "register" && (
            <Action
              plain
              icon={Mail}
              title={resending ? "Sending..." : "Resend code"}
              disabled={busy || resending}
              onPress={resend}
            />
          )}
        </>
      )}
    </>,
  );
}
