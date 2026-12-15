import React, { useState } from "react";
import { View } from "react-native";
import {
  Cloud,
  ArrowRight,
  FolderOpen,
  Layers3,
  ShieldCheck,
} from "lucide-react-native";
import {
  Action,
  brand,
  Field,
  Label,
  layout,
  Page,
  report,
  useColors,
} from "../ui";
import { Props } from "../routes";
import { auth, useWorkspace, workspace } from "../services/workspace";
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
  const flow = route.params.flow;
  const welcome = mode === "Welcome",
    forgot = mode === "Forgot password",
    reset = mode === "Reset password",
    verify = mode === "Verify",
    register = mode === "Register";
  async function submit() {
    setError("");
    setBusy(true);
    try {
      if (verify) {
        if (code !== "246810")
          throw Error("Use the displayed demo code 246810.");
        if (flow === "recover")
          navigation.replace("Access", { mode: "Reset password" });
        else if (flow === "register")
          navigation.replace("Access", { mode: "Quick unlock" });
        else await auth.enter();
        return;
      }
      if (!reset && !/^\S+@\S+\.\S+$/.test(email))
        throw Error("Enter a valid email address.");
      if (forgot) {
        await auth.recovery(email);
        navigation.push("Access", {
          mode: "Email verification",
          flow: "recover",
        });
        return;
      }
      if (password.length < 8)
        throw Error("Use at least eight characters for the demo password.");
      if (register && !name.trim()) throw Error("Enter your display name.");
      setPassword("");
      if (reset) {
        navigation.popTo("Access", { mode: "Sign in" });
        return;
      }
      if (register) {
        await workspace.preferences({ name: name.trim() });
        navigation.push("Access", {
          mode: "Email verification",
          flow: "register",
        });
        return;
      }
      if (useWorkspace.getState().twoFactor)
        navigation.push("Access", { mode: "Verify" });
      else await auth.enter();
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
  if (mode === "Introduction")
    return (
      <Page>
        <FolderOpen size={68} color={c.accent} />
        <Label size={28} strong>
          {steps[step][0]}
        </Label>
        <Label muted>{steps[step][1]}</Label>
        <Label muted>{step + 1} / 3</Label>
        <Action
          primary
          title={step === 2 ? "Get started" : "Next"}
          onPress={() =>
            step === 2
              ? navigation.replace("Access", { mode: "Welcome" })
              : setStep(step + 1)
          }
        />
        <Action
          title="Skip introduction"
          onPress={() => navigation.replace("Access", { mode: "Welcome" })}
        />
      </Page>
    );
  if (mode === "Email verification")
    return (
      <Page>
        <Label size={28} strong>
          Email verification
        </Label>
        <Label muted>
          Continue to the simulated verification step for this workspace.
        </Label>
        <Action
          primary
          title="Enter verification code"
          onPress={() => navigation.push("Access", { mode: "Verify", flow })}
        />
      </Page>
    );
  if (mode === "Quick unlock")
    return (
      <Page>
        <Label size={28} strong>
          Quick unlock
        </Label>
        <Label muted>Try the biometric setup flow on this device.</Label>
        <Action
          primary
          title="Enable demo biometrics"
          onPress={() =>
            workspace
              .preferences({
                prefs: {
                  ...useWorkspace.getState().prefs,
                  "Biometric unlock": true,
                },
              })
              .then(() =>
                navigation.replace("Access", { mode: "Account created" }),
              )
              .catch(report)
          }
        />
        <Action
          title="Skip for now"
          onPress={() =>
            navigation.replace("Access", { mode: "Account created" })
          }
        />
      </Page>
    );
  if (mode === "Account created")
    return (
      <Page>
        <Label size={28} strong>
          Account created
        </Label>
        <Label muted>Your personal workspace is ready.</Label>
        <Action
          primary
          title="Let’s go"
          onPress={() => auth.enter().catch(report)}
        />
      </Page>
    );
  return (
    <Page>
      <View style={[layout.row, { marginTop: 20 }]}>
        <Cloud color={c.accent} />
        <Label strong>{brand}</Label>
      </View>
      {welcome ? (
        <>
          <View
            style={{
              height: 212,
              backgroundColor: c.tint,
              borderRadius: 28,
              padding: 28,
              justifyContent: "space-between",
              alignItems: "flex-start",
            }}
          >
            <Cloud size={60} strokeWidth={1.4} color={c.accent} />
            <View style={layout.row}>
              <FolderOpen size={38} color={c.accent} />
              <Layers3 size={36} color={c.accent} />
              <ShieldCheck size={36} color={c.accent} />
            </View>
          </View>
          <Label size={32} strong>
            Welcome to {brand}
          </Label>
          <Label muted size={17}>
            Your files, photos, and shared projects in one place.
          </Label>
          <Action
            primary
            title="Explore demo workspace"
            icon={ArrowRight}
            onPress={() => auth.enter().catch(report)}
          />
          <Action
            title="Sign in"
            onPress={() => navigation.push("Access", { mode: "Sign in" })}
          />
          <Action
            title="Create account"
            onPress={() => navigation.push("Access", { mode: "Register" })}
          />
        </>
      ) : (
        <>
          <Label size={32} strong>
            {mode}
          </Label>
          {register && (
            <Field hint="Display name" value={name} onChangeText={setName} />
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
              hint={reset ? "New demo password" : "Demo password"}
              value={password}
              onChangeText={setPassword}
            />
          )}
          {!forgot && !verify && (
            <Action
              title={show ? "Hide password" : "Show password"}
              onPress={() => setShow(!show)}
            />
          )}
          {verify && (
            <Field
              hint="Demo code · 246810"
              value={code}
              onChangeText={setCode}
            />
          )}
          {!!error && <Label>{error}</Label>}
          <Action
            primary
            title={
              busy
                ? "Please wait"
                : forgot
                  ? "Continue to demo reset"
                  : reset
                    ? "Save demo password"
                    : verify
                      ? "Verify code"
                      : mode
            }
            disabled={busy}
            onPress={submit}
          />
          {mode === "Sign in" && (
            <Action
              title="Forgot password?"
              onPress={() =>
                navigation.push("Access", { mode: "Forgot password" })
              }
            />
          )}
        </>
      )}
      <Label muted size={13}>
        Local demo workspace. Use sample details. Sign-in, recovery and
        verification are simulated.
      </Label>
    </Page>
  );
}
