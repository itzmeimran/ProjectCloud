import { BrandHeader, headerHeight } from "../BrandTitle";
import { SafeAreaView } from "react-native-safe-area-context";
import { Backdrop } from "../Artwork";
import {
  SkipForward,
  UserPlus,
  LogIn,
  LoaderCircle,
  Mail,
  KeyRound,
  ShieldCheck,
  ChevronLeft,
  ArrowRight,
} from "lucide-react-native";
import { VerifyCode } from "./VerifyCode";
import { registrationClient, recoveryRedirect, sendCode, signupRedirect } from "../services/emailCodes";
import { LibraryIllustration } from "./LibraryIllustration";
import { BackupIllustration } from "./BackupIllustration";
import { SharingIllustration } from "./SharingIllustration";
import { WelcomeIllustration } from "./WelcomeIllustration";
import { RecoveryIllustration } from "./RecoveryIllustration";
import { PasswordField } from "./PasswordForm";
import { AccountIllustration } from "./AccountIllustration";
import React, { useState } from "react";
import { Text, View } from "react-native";
import { Action, Field, fonts, Label, Page, report, typeSize, useColors } from "../ui";
import { Props } from "../routes";
import { auth, useWorkspace } from "../services/workspace";
import { api, checked } from "../services/supabase";
export function Access({ route, navigation }: Props<"Access">) {
  const mode = route.params.mode,
    c = useColors();
  const [email, setEmail] = useState(route.params.email ?? ""),
    [password, setPassword] = useState(""),
    [name, setName] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [step, setStep] = useState(0);
  const challenge = useWorkspace((s) => s.challenge);
  const [unverifiedEmail, setUnverifiedEmail] = useState<string>();
  const welcome = mode === "Welcome",
    forgot = mode === "Forgot password",
    verify = mode === "Verify" || mode === "Reset password",
    register = mode === "Register",
    login = mode === "Sign in";
  async function submit() {
    if (busy) return;
    setError("");
    setUnverifiedEmail(undefined);
    setBusy(true);
    try {
      const address = email.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) throw Error("Enter a valid email address.");
      if (forgot) {
        await sendCode("recover", address);
        if (!navigation.isFocused()) return;
        navigation.push("Access", {
          mode: "Reset password",
          flow: "recover",
          email: address,
          sentAt: Date.now(),
        });
      } else if (register) {
        if (password.length < 8) throw Error("Use at least eight characters.");
        if (!name.trim()) throw Error("Enter your display name.");
        const result = await registrationClient.auth.signUp({
          email: address,
          password,
          options: { emailRedirectTo: signupRedirect, data: { display_name: name.trim() } },
        });
        if (result.error && result.error.code !== "user_already_exists") checked(result);
        if (!navigation.isFocused() || result.data.session) return;
        navigation.replace("Access", {
          mode: "Verify",
          flow: "register",
          sentAt: Date.now(),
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
    ["Your files, together", "Keep photos, documents, and projects in a single personal library."],
    ["Back up what matters", "Choose which photos to back up and when to use Wi-Fi."],
    ["Share on your terms", "Invite people, choose their permissions, and control when a link expires."],
  ];
  function renderAccess(children: React.ReactNode) {
    function back() {
      if (challenge) {
        void auth.logout().catch(report);
        return;
      }
      if (verify && route.params.flow === "register" && route.params.sentAt) {
        navigation.replace("Access", {
          mode: "Register",
          email: route.params.email,
        });
        return;
      }
      if (mode === "Introduction" && step > 0) setStep(step - 1);
      else if (navigation.canGoBack()) navigation.goBack();
      else if (!welcome) navigation.replace("Access", { mode: "Welcome" });
    }
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }}>
        <Backdrop />
        <BrandHeader back={mode === "Introduction" || welcome ? undefined : back}>
          {mode === "Introduction" && step < steps.length - 1 && (
            <Action
              small
              plain
              style={{ marginLeft: "auto", gap: 4 }}
              title="Skip"
              icon={SkipForward}
              iconPosition="end"
              onPress={() => navigation.replace("Access", { mode: "Welcome" })}
            />
          )}
        </BrandHeader>
        <Page
          transparent
          centerContent={!welcome && mode !== "Introduction"}
          bottom={verify && route.params.flow === "login" ? 14 + headerHeight : undefined}
          inset={26}
          gap={mode === "Introduction" ? 15 : 12}
        >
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
            <View
              key={title}
              style={{
                width: step === index ? 20 : 6,
                height: 6,
                borderRadius: 3,
                backgroundColor: step === index ? c.accent : c.line,
              }}
            />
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
  if (verify) return renderAccess(<VerifyCode route={route} navigation={navigation} />);
  return renderAccess(
    <>
      {welcome ? (
        <>
          <WelcomeIllustration />
          <View style={{ gap: 8, marginBottom: 18 }}>
            <Text
              style={{
                textAlign: "center",
                color: c.ink,
                fontFamily: fonts.heading,
                fontSize: typeSize(26),
                letterSpacing: -0.8,
              }}
            >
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
          {forgot ? <RecoveryIllustration /> : <AccountIllustration register={register} />}
          <View style={{ gap: 6, marginBottom: 8 }}>
            <Text
              style={{
                textAlign: "center",
                color: c.ink,
                fontFamily: fonts.heading,
                fontSize: typeSize(26),
                letterSpacing: -0.8,
              }}
            >
              {forgot ? "Forgot password?" : register ? "Create your account" : "Welcome back"}
            </Text>
            <Label center muted size={14}>
              {forgot
                ? recoveryRedirect
                  ? "We’ll email you a link to reset your password."
                  : "Enter your account email to receive a password reset code."
                : register
                  ? "Use the email address on your ProjectCloud invitation."
                  : route.params.passwordChanged
                    ? "Password updated. Log in to continue."
                    : "Enter your email and password to log in."}
            </Label>
          </View>
          {register && (
            <Field
              variant="auth"
              hint="Your name"
              placeholder="Full name"
              autoComplete="name"
              value={name}
              onChangeText={setName}
            />
          )}
          <Field
            hint="Email address"
            email
            variant="auth"
            placeholder="you@example.com"
            autoComplete={login ? "username" : "email"}
            value={email}
            onChangeText={(value) => {
              setEmail(value);
              setUnverifiedEmail(undefined);
            }}
          />
          {(register || login) && (
            <PasswordField
              current={login}
              hint="Password"
              placeholder={login ? "Enter your password" : "At least 8 characters"}
              value={password}
              onChangeText={setPassword}
            />
          )}
          {login && (
            <Action
              plain
              small
              icon={KeyRound}
              title="Forgot password?"
              style={{ alignSelf: "flex-end", marginTop: -8, paddingHorizontal: 0 }}
              disabled={busy}
              onPress={() => {
                setPassword("");
                navigation.push("Access", { mode: "Forgot password", email: email.trim() });
              }}
            />
          )}
          {!!error && (
            <Text accessibilityRole="alert" style={{ color: c.danger, textAlign: "center" }}>
              {error}
            </Text>
          )}
          {login && unverifiedEmail && unverifiedEmail === email.trim() && (
            <View style={{ gap: 2 }}>
              <Label center muted size={14}>
                Verify your email to log in.
              </Label>
              <Action
                plain
                small
                icon={ShieldCheck}
                title={
                  signupRedirect ? "Check your verification email" : "Enter or resend verification code"
                }
                disabled={busy}
                onPress={() =>
                  navigation.push("Access", {
                    mode: "Verify",
                    email: unverifiedEmail,
                    flow: "register",
                  })
                }
              />
            </View>
          )}
          <Action
            primary
            style={{ minHeight: 50, marginTop: 6 }}
            icon={busy ? LoaderCircle : forgot ? Mail : register ? UserPlus : LogIn}
            title={
              busy
                ? "Please wait"
                : forgot
                  ? recoveryRedirect
                    ? "Send reset link"
                    : "Send reset code"
                  : register
                    ? "Create account"
                    : "Log in"
            }
            disabled={busy}
            onPress={submit}
          />
          {forgot && (
            <Action
              plain
              small
              icon={ChevronLeft}
              title="Back to log in"
              disabled={busy}
              onPress={() =>
                navigation.canGoBack()
                  ? navigation.goBack()
                  : navigation.replace("Access", { mode: "Sign in" })
              }
            />
          )}
          {(register || login) && (
            <View
              style={{
                flexDirection: "row",
                flexWrap: "wrap",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Label muted size={13}>
                {register ? "Already have an account?" : "New to ProjectCloud?"}
              </Label>
              <Action
                plain
                small
                icon={register ? LogIn : UserPlus}
                title={register ? "Log in" : "Create an account"}
                disabled={busy}
                onPress={() => navigation.replace("Access", { mode: register ? "Sign in" : "Register" })}
              />
            </View>
          )}
        </>
      )}
    </>,
  );
}
