import { LockKeyholeOpen, LogOut, RotateCcw } from "lucide-react-native";
import { bindMediaSession, useMediaAccount } from "./src/media/session";
import { nativeMedia } from "./src/media/native";
import React, { useEffect } from "react";
import { ActivityIndicator, StatusBar, View } from "react-native";
import { useFonts } from "expo-font";
import { NavigationContainer, DefaultTheme } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { Access } from "./src/access/Access";
import { Workspace } from "./src/library/Workspace";
import { useReducedMotion } from "./src/library/StorageRain";
import { Preview } from "./src/library/Preview";
import { Billing } from "./src/profile/Billing";
import { Utility } from "./src/profile/Utility";
import { Routes } from "./src/routes";
import {
  auth,
  observeSession,
  tickMs,
  useWorkspace,
  workspace,
} from "./src/services/workspace";
import { Action, brand, Label, layout, report, useColors } from "./src/ui";
const Stack = createNativeStackNavigator<Routes>();
function Shell() {
  const reduceMotion = useReducedMotion();
  const nativeAccount = useMediaAccount();
  const mediaAccount = useWorkspace(s => s.mediaAccount);
  const c = useColors(),
    ready = useWorkspace((s) => s.ready),
    error = useWorkspace((s) => s.failure),
    signed = useWorkspace((s) => s.signedIn),
    running = useWorkspace((s) => s.jobs.some((j) => j.status === "Running" || j.status === "Cancelling"));
  const [fonts, fontError] = useFonts({
    Jakarta500: require("./src/assets/Jakarta500.ttf"),
    Jakarta600: require("./src/assets/Jakarta600.ttf"),
    Jakarta700: require("./src/assets/Jakarta700.ttf"),
    Jakarta800: require("./src/assets/Jakarta800.ttf"),
  });
  useEffect(() => {
    nativeMedia?.clearTemporary().catch(report);
    return observeSession();
  }, []);
  useEffect(() => {
    if (!ready || !running || !signed || !nativeAccount || nativeAccount !== mediaAccount) return;
    let pending = false;
    const poll = () => {
      if (pending) return;
      pending = true;
      workspace
        .tick()
        .catch(report)
        .finally(() => {
          pending = false;
        });
    };
    poll();
    const timer = setInterval(poll, tickMs);
    return () => clearInterval(timer);
  }, [ready, running, signed, nativeAccount, mediaAccount]);
  const locked = useWorkspace((s) => s.locked);
  useEffect(()=>()=>{nativeMedia?.clearTemporary().catch(report);},[mediaAccount,locked]);
  useEffect(() => bindMediaSession(locked ? undefined : mediaAccount), [mediaAccount, locked]);
  const challenge = useWorkspace((s) => s.challenge);
  if (locked)
    return (
      <SafeAreaView style={layout.body}>
        <Label strong>CloudSpace is locked</Label>
        <Action icon={LockKeyholeOpen} title="Unlock" onPress={() => auth.unlock().catch(report)} />
        <Action icon={LogOut} title="Sign out" onPress={() => auth.logout().catch(report)} />
      </SafeAreaView>
    );
  if (!ready || (!fonts && !fontError))
    return (
      <SafeAreaView style={[layout.body, { flex: 1, backgroundColor: c.bg }]}>
        <Label strong>{brand}</Label>
        <Label size={28} strong>
          Your workspace
        </Label>
        {error ? (
          <>
            <Label>{error}</Label>
            <Action icon={RotateCcw} title="Retry" onPress={() => workspace.load()} />
            <Action
              icon={LogOut}
              title="Sign out"
              onPress={() => auth.logout().catch(report)}
            />
          </>
        ) : (
          <View
            style={[
              layout.card,
              {
                height: 140,
                backgroundColor: c.tint,
                justifyContent: "center",
              },
            ]}
          >
            <ActivityIndicator color={c.accent} />
          </View>
        )}
      </SafeAreaView>
    );
  return (
    <NavigationContainer
      theme={{
        ...DefaultTheme,
        colors: {
          ...DefaultTheme.colors,
          primary: c.accent,
          background: c.bg,
          card: c.card,
          text: c.ink,
          border: c.line,
        },
      }}
    >
      <StatusBar
        translucent
        backgroundColor="transparent"
        barStyle={c.bg === "#101724" ? "light-content" : "dark-content"}
      />
      <Stack.Navigator
        screenOptions={{
          headerTintColor: c.ink,
          headerTitleStyle: { fontFamily: "Jakarta800", fontSize: 18 },
          contentStyle: { backgroundColor: c.bg },
          animation: reduceMotion ? "none" : "ios_from_right",
        }}
      >
        {signed ? (
          <>
            <Stack.Screen
              name="Workspace"
              component={Workspace}
              initialParams={{ tab: "Home" }}
              options={{ headerShown: false }}
            />
            <Stack.Screen
              name="Utility"
              component={Utility}
              options={({ route }) => ({
                headerShown: ![
                  "Trash", "Request account deletion", "Change password", "Edit profile", "Storage",
                  "Security", "Settings", "Automatic backup", "Notification preferences",
                ].includes(route.params.page),
                title:
                  (
                    {
                      Profile: "Account settings",
                      Transfers: "Upload queue",
                      Settings: "Appearance",
                      Security: "Security and privacy",
                      Recent: "Recently opened",
                    } as Record<string, string>
                  )[route.params.page] ?? route.params.page,
              })}
            />
            <Stack.Screen
              name="Billing"
              component={Billing}
              options={{ title: "Storage plans" }}
            />
            <Stack.Screen
              name="Preview"
              component={Preview}
              options={({ route }) => ({
                title: "File preview",
                headerShown: route.params.kind !== "image",
              })}
            />
          </>
        ) : (
          <Stack.Screen
            name="Access"
            component={Access}
            navigationKey={challenge ? "challenge" : "access"}
            initialParams={{
              mode: challenge ? "Verify" : "Introduction",
              flow: challenge ? "login" : undefined,
            }}
            options={{ headerShown: false }}
          />
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
}
export default function App() {
  return (
    <SafeAreaProvider>
      <Shell />
    </SafeAreaProvider>
  );
}
