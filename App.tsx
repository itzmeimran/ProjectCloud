import { clearPositions } from "./src/media/playbackPosition";
import { nativeMedia } from "./src/media/native";
import React, { useEffect } from "react";
import { ActivityIndicator, StatusBar, View } from "react-native";
import { useFonts } from "expo-font";
import { NavigationContainer, DefaultTheme } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { Access } from "./src/access/Access";
import { Workspace } from "./src/library/Workspace";
import { Preview } from "./src/library/Preview";
import { Billing } from "./src/profile/Billing";
import { Utility } from "./src/profile/Utility";
import { Routes } from "./src/routes";
import { useWorkspace, workspace } from "./src/services/workspace";
import { Action, brand, Label, layout, report, useColors } from "./src/ui";
const Stack = createNativeStackNavigator<Routes>();
function Shell() {
  const c = useColors(),
    ready = useWorkspace((s) => s.ready),
    error = useWorkspace((s) => s.failure),
    signed = useWorkspace((s) => s.signedIn),
    running = useWorkspace((s) => s.jobs.some((j) => j.status === "Running"));
  const [fonts, fontError] = useFonts({
    Jakarta: require("./src/assets/Jakarta.ttf"),
  });
  useEffect(() => {
    nativeMedia?.clearTemporary().catch(report);
    workspace.load();
  }, []);
  useEffect(() => {
    if (ready && !signed) { clearPositions(); nativeMedia?.clearTemporary().catch(report); }
    if (!ready || !running || !signed) return;
    let pending = false;
    const timer = setInterval(() => {
      if (pending) return;
      pending = true;
      workspace
        .tick()
        .catch(report)
        .finally(() => {
          pending = false;
        });
    }, 700);
    return () => clearInterval(timer);
  }, [ready, running, signed]);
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
            <Action title="Retry" onPress={() => workspace.load()} />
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
          contentStyle: { backgroundColor: c.bg },
          animation: "slide_from_right",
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
                title:
                  (
                    {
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
              options={{ title: "File preview" }}
            />
          </>
        ) : (
          <Stack.Screen
            name="Access"
            component={Access}
            initialParams={{ mode: "Introduction" }}
            options={{ title: brand }}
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


