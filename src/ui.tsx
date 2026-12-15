import React, { ReactNode } from "react";
import {
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
  useColorScheme,
} from "react-native";
import type { LucideIcon } from "lucide-react-native";
import { ChevronRight, X } from "lucide-react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useWorkspace } from "./services/workspace";
import config from "../app.json";
export const brand = config.expo.name;
const light = {
  bg: "#f8fafc",
  card: "#ffffff",
  ink: "#0f172a",
  muted: "#47566c",
  line: "#e3e8f1",
  accent: "#4f46e5",
  tint: "#edecff",
  danger: "#b32739",
};
const dark = {
  bg: "#101724",
  card: "#192232",
  ink: "#f1f5ff",
  muted: "#c0cddd",
  line: "#344051",
  accent: "#aca9ff",
  tint: "#302d51",
  danger: "#ffa8b2",
};
export function useColors() {
  const theme = useWorkspace((s) => s.theme);
  const system = useColorScheme();
  return theme === "Dark" || (theme === "System" && system === "dark")
    ? dark
    : light;
}
export const layout = {
  row: {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: 12,
  },
  body: { padding: 20, gap: 16 },
  card: { borderRadius: 18, padding: 16, gap: 10 },
};
export function Label({
  children,
  size = 15,
  strong = false,
  muted = false,
  lines,
}: {
  children: ReactNode;
  size?: number;
  strong?: boolean;
  muted?: boolean;
  lines?: number;
}) {
  const c = useColors();
  return (
    <Text
      numberOfLines={lines}
      style={{
        fontFamily: "Jakarta",
        color: muted ? c.muted : c.ink,
        fontSize: size,
        fontWeight: strong ? "700" : "400",
        lineHeight: Math.round(size * 1.35),
      }}
    >
      {children}
    </Text>
  );
}
export function Action({
  title,
  onPress,
  icon: Icon,
  primary = false,
  small = false,
  disabled = false,
}: {
  title: string;
  onPress: () => void;
  icon?: LucideIcon;
  primary?: boolean;
  small?: boolean;
  disabled?: boolean;
}) {
  const c = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        layout.row,
        {
          minHeight: 44,
          minWidth: 44,
          paddingHorizontal: small ? 10 : 16,
          borderRadius: 14,
          justifyContent: "center",
          backgroundColor: primary ? c.accent : c.tint,
          opacity: disabled ? 0.45 : pressed ? 0.75 : 1,
        },
      ]}
    >
      {Icon && <Icon size={20} color={primary ? c.bg : c.accent} />}
      {(!small || !Icon) && (
        <Text style={{ fontWeight: "700", color: primary ? c.bg : c.accent }}>
          {title}
        </Text>
      )}
    </Pressable>
  );
}
export function Row({
  title,
  detail,
  icon: Icon,
  onPress,
}: {
  title: string;
  detail?: string;
  icon: LucideIcon;
  onPress: () => void;
}) {
  const c = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        layout.row,
        {
          backgroundColor: c.card,
          padding: 16,
          minHeight: 58,
          borderRadius: 14,
          opacity: pressed ? 0.75 : 1,
        },
      ]}
    >
      <Icon color={c.accent} size={21} />
      <View style={{ flex: 1 }}>
        <Label strong>{title}</Label>
        {detail && (
          <Label muted size={13}>
            {detail}
          </Label>
        )}
      </View>
      <ChevronRight size={17} color={c.muted} />
    </Pressable>
  );
}
export function Field({
  value,
  onChangeText,
  hint,
  secret = false,
  email = false,
}: {
  value: string;
  onChangeText: (s: string) => void;
  hint: string;
  secret?: boolean;
  email?: boolean;
}) {
  const c = useColors();
  return (
    <TextInput
      accessibilityLabel={hint}
      placeholder={hint}
      placeholderTextColor={c.muted}
      secureTextEntry={secret}
      autoCapitalize={email || secret ? "none" : "sentences"}
      keyboardType={email ? "email-address" : "default"}
      value={value}
      onChangeText={onChangeText}
      style={{
        backgroundColor: c.card,
        color: c.ink,
        borderWidth: 1,
        borderColor: c.line,
        borderRadius: 12,
        padding: 13,
        minHeight: 48,
        fontSize: 16,
      }}
    />
  );
}
export function Page({ children }: { children: ReactNode }) {
  const c = useColors();
  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: c.bg }}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          layout.body,
          { width: "100%", maxWidth: 800, alignSelf: "center" },
        ]}
      >
        {children}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
export function Sheet({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const c = useColors();
  return (
    <Modal transparent animationType="slide" onRequestClose={close}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={{
          flex: 1,
          justifyContent: "flex-end",
          backgroundColor: "#0007",
        }}
      >
        <Pressable
          accessibilityLabel="Close dialog"
          onPress={close}
          style={{ flex: 1 }}
        />
        <SafeAreaView
          edges={["bottom"]}
          style={{
            maxHeight: "85%",
            backgroundColor: c.bg,
            borderTopLeftRadius: 24,
            borderTopRightRadius: 24,
          }}
        >
          <View style={[layout.row, { padding: 16 }]}>
            <View style={{ flex: 1 }}>
              <Label size={21} strong>
                {title}
              </Label>
            </View>
            <Action title="Close" icon={X} small onPress={close} />
          </View>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={layout.body}
          >
            {children}
          </ScrollView>
        </SafeAreaView>
      </KeyboardAvoidingView>
    </Modal>
  );
}
export function report(error: unknown) {
  Alert.alert(
    "Unable to finish",
    error instanceof Error ? error.message : "Please try again.",
  );
}
export function confirm(title: string, message: string, run: () => void) {
  Alert.alert(title, message, [
    { text: "Cancel", style: "cancel" },
    { text: "Confirm", style: "destructive", onPress: run },
  ]);
}
