import React, { ReactNode } from "react";
import {
  Alert,
  Animated,
  Easing,
  StyleSheet,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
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
import { useMotionPreference } from "./useMotionPreference";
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
export const fonts = {
  body: "Jakarta500",
  medium: "Jakarta600",
  bold: "Jakarta700",
  heading: "Jakarta800",
};
// Keep the smallest captions readable. Native accessibility scaling still
// applies on top of these design sizes.
export function typeSize(size: number) {
  return size <= 11 ? size : Math.round(size * 0.94 * 2) / 2;
}
export const layout = {
  row: {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: 12,
  },
  body: { paddingHorizontal: 22, paddingVertical: 14, gap: 16 },
  card: { borderRadius: 18, padding: 16, gap: 10 },
};
export function Label({
  children,
  size = 15,
  strong = false,
  muted = false,
  center = false,
  lines,
}: {
  children: ReactNode;
  size?: number;
  strong?: boolean;
  muted?: boolean;
  center?: boolean;
  lines?: number;
}) {
  const c = useColors();
  const fontSize = typeSize(size);
  return (
    <Text
      numberOfLines={lines}
      style={{
        textAlign: center ? "center" : undefined,
        fontFamily: strong
          ? size >= 26
            ? fonts.heading
            : fonts.bold
          : fonts.body,
        letterSpacing: size >= 26 ? -1.3 : size >= 18 ? -0.65 : -0.15,
        includeFontPadding: false,
        color: muted ? c.muted : c.ink,
        fontSize,
        lineHeight: Math.round(fontSize * (size >= 26 ? 1.22 : 1.35)),
      }}
    >
      {children}
    </Text>
  );
}
/** Shared press behavior for actions and compound controls such as file cards. */
export function ButtonSurface({ style, ...props }: PressableProps) {
  return (
    <Pressable
      accessibilityRole="button"
      {...props}
      style={(state) => [
        typeof style === "function" ? style(state) : style,
        state.pressed && { opacity: 0.75 },
      ]}
    />
  );
}

export function Action({
  title,
  onPress,
  icon: Icon,
  iconPosition = "start",
  iconOnly = false,
  danger = false,
  outline = false,
  plain = false,
  primary = false,
  small = false,
  disabled = false,
  selected,
  overlay = false,
  style,
  accessibilityRole = "button",
}: {
  title: string;
  onPress: () => void;
  accessibilityRole?: "button" | "tab";
  icon?: LucideIcon;
  iconPosition?: "start" | "end";
  iconOnly?: boolean;
  danger?: boolean;
  outline?: boolean;
  plain?: boolean;
  primary?: boolean;
  small?: boolean;
  disabled?: boolean;
  selected?: boolean;
  overlay?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const c = useColors();
  const color = overlay
    ? selected
      ? "#f75265"
      : "white"
    : danger
      ? plain || outline
        ? c.danger
        : "#fff"
      : primary
        ? c.bg
        : outline || (plain && iconOnly)
          ? c.ink
          : c.accent;
  const glyph = Icon && (
    <Icon
      size={small && !iconOnly ? 16 : 20}
      color={color}
      fill={overlay && selected ? color : "none"}
      strokeWidth={1.8}
    />
  );
  return (
    <ButtonSurface
      accessibilityRole={accessibilityRole}
      accessibilityLabel={title}
      accessibilityState={{ disabled, selected }}
      disabled={disabled}
      onPress={onPress}
      style={[
        layout.row,
        {
          minHeight: 44,
          minWidth: 44,
          paddingHorizontal: iconOnly ? 0 : small ? 8 : 16,
          paddingVertical: iconOnly ? 0 : 6,
          gap: small ? 5 : 8,
          borderRadius: overlay ? 22 : 14,
          justifyContent: "center",
          borderWidth: outline ? 1 : 0,
          borderColor: c.line,
          backgroundColor: outline
            ? c.card
            : plain
              ? "transparent"
              : overlay
                ? "#222733"
                : danger
                  ? c.danger
                  : primary
                    ? c.accent
                    : c.tint,
          opacity: disabled ? 0.45 : 1,
        },
        style,
      ]}
    >
      {(iconOnly || iconPosition === "start") && glyph}
      {!iconOnly && (
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          style={{
            includeFontPadding: false,
            textAlignVertical: "center",
            flexShrink: 1,
            fontFamily: fonts.bold,
            fontSize: typeSize(small || plain ? 12 : 15),
            color,
          }}
        >
          {title}
        </Text>
      )}
      {!iconOnly && iconPosition === "end" && glyph}
    </ButtonSurface>
  );
}
export function Row({
  grouped = false,
  title,
  detail,
  icon: Icon,
  onPress,
}: {
  title: string;
  grouped?: boolean;
  detail?: string;
  icon: LucideIcon | React.ReactElement;
  onPress: () => void;
}) {
  const c = useColors();
  return (
    <ButtonSurface
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        layout.row,
        {
          backgroundColor: c.card,
          paddingVertical: 8,
          paddingHorizontal: 16,
          gap: 14,
          minHeight: grouped ? 51 : 58,
          borderRadius: grouped ? 0 : 14,
          opacity: pressed ? 0.75 : 1,
        },
      ]}
    >
      {React.isValidElement(Icon) ? Icon : <Icon color={c.muted} size={18} strokeWidth={1.8} />}
      <View style={{ flex: 1 }}>
        <Label strong size={14}>
          {title}
        </Label>
        {detail && (
          <Label muted size={13}>
            {detail}
          </Label>
        )}
      </View>
      <ChevronRight size={17} color={c.muted} />
    </ButtonSurface>
  );
}
export function Field({
  value,
  onChangeText,
  hint,
  secret = false,
  email = false,
  otp = false,
}: {
  value: string;
  onChangeText: (s: string) => void;
  hint: string;
  secret?: boolean;
  email?: boolean;
  otp?: boolean;
}) {
  const c = useColors();
  return (
    <View style={{ gap: 6 }}>
      <Label size={12} strong>
        {hint}
      </Label>
      <TextInput
        accessibilityLabel={hint}
        placeholder=""
        placeholderTextColor={c.muted}
        secureTextEntry={secret}
        autoCapitalize={email || secret ? "none" : "sentences"}
        keyboardType={otp ? "number-pad" : email ? "email-address" : "default"}
        autoComplete={otp ? "one-time-code" : undefined}
        autoCorrect={otp || secret ? false : undefined}
        value={value}
        onChangeText={onChangeText}
        style={{
          backgroundColor: c.bg,
          color: c.ink,
          borderWidth: 1,
          borderColor: c.line,
          borderRadius: 10,
          padding: 10,
          minHeight: 44,
          fontFamily: fonts.bold,
          fontSize: typeSize(15),
        }}
      />
    </View>
  );
}
export function Page({
  children,
  transparent = false,
  gap = 16,
  inset = 22,
  bottom = 14,
}: {
  children: ReactNode;
  transparent?: boolean;
  gap?: number;
  inset?: number;
  bottom?: number;
}) {
  const c = useColors();
  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: transparent ? "transparent" : c.bg }}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          layout.body,
          {
            gap,
            paddingHorizontal: inset,
            paddingBottom: bottom,
            width: "100%",
            maxWidth: 800,
            alignSelf: "center",
          },
        ]}
      >
        {children}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
export function Sheet({
  dense = false,
  inline = false,
  title,
  close,
  children,
}: {
  title: string;
  dense?: boolean;
  inline?: boolean;
  close: () => void;
  children: ReactNode;
}) {
  const c = useColors();
  const reduceMotion = useMotionPreference();
  const [progress] = React.useState(() => new Animated.Value(inline ? 1 : 0));
  const [height, measure] = React.useState(0);
  const closing = React.useRef(false);
  React.useEffect(() => {
    if (inline || !height || reduceMotion === undefined || closing.current) return;
    if (reduceMotion) {
      progress.setValue(1);
      return;
    }
    const animation = Animated.timing(progress, {
      toValue: 1, duration: 230, easing: Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== "web",
    });
    animation.start();
    return () => animation.stop();
  }, [height, inline, progress, reduceMotion]);
  React.useEffect(() => () => progress.stopAnimation(), [progress]);

  function dismiss() {
    if (closing.current) return;
    if (inline || reduceMotion !== false || !height) return close();
    closing.current = true;
    Animated.timing(progress, {
      toValue: 0, duration: 165, easing: Easing.in(Easing.quad),
      useNativeDriver: Platform.OS !== "web",
    }).start(({ finished }) => {
      if (finished) close();
    });
  }

  const sheet = (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      style={{
        flex: 1,
        justifyContent: "flex-end",
      }}
    >
      <Animated.View pointerEvents="none"
        style={[StyleSheet.absoluteFill, { backgroundColor: "#11182755", opacity: progress }]} />
      <ButtonSurface accessibilityLabel="Close dialog" onPress={dismiss} style={{ flex: 1 }} />
      <Animated.View
        onLayout={event => {
          const measured = event.nativeEvent.layout.height;
          if (!inline && !height && measured > 0) measure(measured);
        }}
        style={{
          maxHeight: "85%",
          opacity: inline || height ? 1 : 0,
          transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [height, 0] }) }],
        }}
      >
        <SafeAreaView
          edges={["bottom"]}
          style={{
            flexShrink: 1,
            backgroundColor: c.card,
            borderTopLeftRadius: 18,
            borderTopRightRadius: 18,
            ...(inline && { width: "100%", maxWidth: 520, alignSelf: "center" }),
          }}
        >
          <View
            style={{
              alignSelf: "center",
              width: 30,
              height: 4,
              borderRadius: 4,
              backgroundColor: c.line,
              marginTop: 7,
            }}
          />
          <View
            style={[
              layout.row,
              {
                marginHorizontal: 16,
                paddingLeft: 8,
                minHeight: 50,
                borderBottomWidth: 1,
                borderColor: c.line,
              },
            ]}
          >
            <View style={{ flex: 1 }}>
              <Label size={18} lines={1} strong>
                {title}
              </Label>
            </View>
            <Action plain title="Close" icon={X} iconOnly onPress={dismiss} />
          </View>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={
              dense
                ? { paddingHorizontal: 16, paddingTop: inline ? 18 : 4, paddingBottom: inline ? 14 : 37 }
                : [
                    layout.body,
                    {
                      paddingHorizontal: 16,
                      paddingTop: 10,
                      paddingBottom: 37,
                    },
                  ]
            }
          >
            {children}
          </ScrollView>
        </SafeAreaView>
      </Animated.View>
    </KeyboardAvoidingView>
  );
  if (inline) return sheet;
  return (
    <Modal transparent animationType="none" onRequestClose={dismiss}>
      {sheet}
    </Modal>
  );
}
export function report(error: unknown) {
  if (Platform.OS === "web") {
    window.alert(error instanceof Error ? error.message : "Unable to finish");
    return;
  }
  Alert.alert(
    "Unable to finish",
    error instanceof Error ? error.message : "Please try again.",
  );
}
export function confirm(title: string, message: string, run: () => void) {
  if (Platform.OS === "web") {
    if (window.confirm(title + "\n" + message)) run();
    return;
  }
  Alert.alert(title, message, [
    { text: "Cancel", style: "cancel" },
    { text: "Confirm", style: "destructive", onPress: run },
  ]);
}

export function MenuItem({
  title,
  icon: Icon,
  onPress,
  divider,
  filled,
  danger,
}: {
  title: string;
  icon: LucideIcon;
  onPress: () => void;
  divider?: boolean;
  filled?: boolean;
  danger?: boolean;
}) {
  const c = useColors();
  return (
    <View
      style={
        divider
          ? { borderTopWidth: 1, borderColor: c.line, marginTop: 4 }
          : undefined
      }
    >
      <ButtonSurface
        accessibilityRole="button"
        onPress={onPress}
        style={({ pressed }) => [
          layout.row,
          {
            paddingHorizontal: 10,
            minHeight: 44,
            borderRadius: 8,
            backgroundColor: pressed ? c.line : "transparent",
          },
        ]}
      >
        <Icon
          size={16}
          strokeWidth={1.7}
          fill={filled ? c.danger : "none"}
          color={danger || filled ? c.danger : c.muted}
        />
        <Text
          style={{
            fontFamily: fonts.medium,
            fontSize: typeSize(14),
            color: danger ? c.danger : c.ink,
          }}
        >
          {title}
        </Text>
      </ButtonSurface>
    </View>
  );
}
