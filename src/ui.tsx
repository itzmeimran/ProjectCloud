import {requireOptionalNativeModule} from "expo-modules-core";
import React, { ReactNode } from "react";
import * as Haptics from "expo-haptics";
import { fonts } from "./fonts";
import { clipboardCode, codeDigits } from "./access/codeDigits";
import { notify } from "./feedback";
import {
  AppState,
  Clipboard,
  Animated, PanResponder,
  Easing,
  StyleSheet,
  KeyboardAvoidingView, Keyboard,
  Modal,
  Platform,
  Pressable,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
  ScrollView,
  Switch,
  Text,
  TextInput,
  View,
  useColorScheme,
} from "react-native";
import type { LucideIcon } from "lucide-react-native";
import { ChevronDown, ChevronRight, ChevronUp, X } from "lucide-react-native";
import { useSafeAreaInsets, SafeAreaView } from "react-native-safe-area-context";
import { useWorkspace } from "./services/workspace";
import { useMotionPreference } from "./useMotionPreference";
export const brand = "ProjectCloud";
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
const oled={...dark,bg:"#000000",card:"#101010",line:"#282828"};
export const themePalettes = { Light: light, Dark: dark, OLED: oled };
const palette=requireOptionalNativeModule<{accentLight?:string;accentDark?:string}>("CloudStorage");

export function useColors() {
  const theme = useWorkspace((s) => s.theme);
  const system = useColorScheme();
  const adaptive=useWorkspace(s=>s.prefs["Device colors"]);
  const base=theme==="System"?(system==="dark"?dark:light):themePalettes[theme]??light;
  const accent=base===light?palette?.accentLight:palette?.accentDark;
  return React.useMemo(()=>adaptive&&accent?{...base,accent}:base,[adaptive,accent,base]);
}
export { fonts };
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
export function tapFeedback(strong=false) {
  if (Platform.OS === "web") return;
  const feedback = strong ? Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium) : Platform.OS === "android"
    ? Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Virtual_Key)
    : Haptics.selectionAsync();
  void feedback.catch(() => {});
}

export function ButtonSurface({ style, onPress, onLongPress, emphatic, ...props }: PressableProps & {emphatic?:boolean}) {
  return (
    <Pressable
      accessibilityRole="button"
      {...props}
      onPress={onPress && (event => { tapFeedback(emphatic); onPress(event); })}
      onLongPress={onLongPress && (event => { tapFeedback(true); onLongPress(event); })}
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
  icon: LucideIcon;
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
      emphatic={danger}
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
  checked,
  disabled = false,
  title,
  detail,
  icon: Icon,
  onPress,
}: {
  title: string;
  grouped?: boolean;
  checked?: boolean;
  disabled?: boolean;
  detail?: string;
  icon: LucideIcon | React.ReactElement;
  onPress: () => void;
}) {
  const c = useColors();
  return (
    <ButtonSurface
      accessibilityRole={checked === undefined ? "button" : "switch"}
      accessibilityState={{ disabled, checked }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        layout.row,
        {
          backgroundColor: c.card,
          paddingVertical: 8,
          paddingHorizontal: 16,
          gap: 14,
          minHeight: grouped ? 54 : 58,
          borderRadius: grouped ? 0 : 14,
          opacity: disabled ? 0.5 : pressed ? 0.75 : 1,
        },
      ]}
    >
      {React.isValidElement(Icon) ? Icon : grouped ? (
        <View style={{ width: 34, height: 34, borderRadius: 11, alignItems: "center",
          justifyContent: "center", backgroundColor: c.tint }}>
          <Icon color={c.accent} size={18} strokeWidth={1.8} />
        </View>
      ) : <Icon color={c.muted} size={18} strokeWidth={1.8} />}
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
      {checked === undefined ? <ChevronRight size={17} color={c.muted} /> : (
        <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Switch value={checked} disabled={disabled} trackColor={{ false: c.line, true: c.accent }}
            thumbColor="#ffffff" ios_backgroundColor={c.line} />
        </View>
      )}
    </ButtonSurface>
  );
}
async function readClipboardCode(length: number) {
  const text = Platform.OS === "web"
    ? await navigator.clipboard.readText()
    : await Clipboard.getString();
  return clipboardCode(text, length);
}

export function OtpInput({ hint, value, onChangeText, length = 6, disabled = false }: {
  hint: string;
  value: string;
  onChangeText: (value: string) => void;
  length?: number;
  disabled?: boolean;
}) {
  const c = useColors();
  const [focused, setFocused] = React.useState(false);
  const [canPaste, setCanPaste] = React.useState(false);
  React.useEffect(() => {
    let request = 0;
    let background = AppState.currentState === "background";
    async function refresh() {
      const id = ++request;
      const available = await readClipboardCode(length).then(Boolean, () => false);
      if (id === request) setCanPaste(available);
    }
    if (!background) void refresh();
    const subscription = AppState.addEventListener("change", state => {
      if (state === "background") {
        background = true;
        request++;
        setCanPaste(false);
      } else if (state === "active" && background) {
        background = false;
        void refresh();
      }
    });
    return () => {
      request++;
      subscription.remove();
    };
  }, [length]);
  async function pasteCode() {
    try {
      const code = await readClipboardCode(length);
      setCanPaste(Boolean(code));
      if (code) onChangeText(code);
      else notify(`Copy a ${length}-digit code first.`);
    } catch {
      setCanPaste(false);
      notify("Clipboard unavailable. Try pasting directly into the code field.");
    }
  }
  return (
    <View style={{ gap: 8, width: "100%", maxWidth: 410, alignSelf: "center" }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 30 }}>
        <Label size={12} strong>{hint}</Label>
        {canPaste && <Pressable accessibilityRole="button" disabled={disabled} onPress={pasteCode}
          hitSlop={8} style={{ paddingVertical: 6, opacity: disabled ? 0.5 : 1 }}>
          <Text style={{ color: c.accent, fontFamily: fonts.bold, fontSize: typeSize(13) }}>Paste code</Text>
        </Pressable>}
      </View>
      <View>
        <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
          aria-hidden style={{ flexDirection: "row", gap: length > 6 ? 5 : 8 }}>
          {Array.from({ length }, (_, index) => {
            const active = focused && index === Math.min(value.length, length - 1);
            return (
              <View key={index} style={{ flex: 1, minWidth: 0, height: 52, alignItems: "center",
                justifyContent: "center", borderRadius: 10, borderWidth: active ? 2 : 1,
                backgroundColor: active ? c.tint : c.card, borderColor: active ? c.accent : c.line }}>
                <Text adjustsFontSizeToFit numberOfLines={1}
                  style={{ color: c.ink, fontFamily: fonts.bold, fontSize: typeSize(21),
                    includeFontPadding: false, textAlign: "center" }}>{value[index]}</Text>
              </View>
            );
          })}
        </View>
        {/* Only the digit boxes should paint text, including during native paste and autofill. */}
        <TextInput
          accessibilityLabel={`${hint}, ${length} digits`}
          editable={!disabled}
          value={value}
          keyboardType="number-pad"
          inputMode="numeric"
          autoComplete="one-time-code"
          autoCorrect={false}
          cursorColor="transparent"
          onChangeText={text => onChangeText(codeDigits(value, text, length))}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          // iOS ignores touches on views with opacity at or below 0.01.
          style={[StyleSheet.absoluteFill, { width: "100%", height: "100%", color: "transparent",
            opacity: Platform.OS === "ios" ? 0.02 : 0,
            backgroundColor: "transparent", fontSize: 18 }]}
        />
      </View>
    </View>
  );
}

export function Field({
  value,
  onChangeText,
  hint,
  secret = false,
  email = false,
  otp = false,
  variant = "default",
  placeholder = "",
  autoComplete,
  trailing,
  hideLabel = false,
}: {
  value: string;
  onChangeText: (s: string) => void;
  hint: string;
  secret?: boolean;
  email?: boolean;
  otp?: boolean;
  variant?: "default" | "auth";
  placeholder?: string;
  autoComplete?: React.ComponentProps<typeof TextInput>["autoComplete"];
  trailing?: ReactNode;
  hideLabel?: boolean;
}) {
  const c = useColors();
  const [focused, setFocused] = React.useState(false);
  const authField = variant === "auth";
  if (otp) return <OtpInput hint={hint} value={value} onChangeText={onChangeText} />;
  const password = secret || autoComplete === "new-password" || autoComplete === "current-password";
  return (
    <View style={{ gap: 6 }}>
      {!hideLabel && <Label size={12} strong>
        {hint}
      </Label>}
      <View style={{ justifyContent: "center" }}>
        <TextInput
          accessibilityLabel={hint}
          placeholder={placeholder}
          placeholderTextColor={c.muted}
          secureTextEntry={secret}
          autoCapitalize={email || password ? "none" : autoComplete === "name" ? "words" : "sentences"}
          keyboardType={email ? "email-address" : "default"}
          autoComplete={autoComplete}
          autoCorrect={password || (authField && email) ? false : undefined}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          value={value}
          onChangeText={onChangeText}
          style={{
            backgroundColor: authField ? c.card : c.bg,
            color: c.ink,
            borderWidth: 1,
            borderColor: authField && focused ? c.accent : c.line,
            borderRadius: authField ? 13 : 10,
            padding: authField ? 14 : 10,
            ...(trailing && { paddingRight: 52 }),
            minHeight: authField ? 50 : 44,
            fontFamily: authField ? fonts.body : fonts.bold,
            fontSize: typeSize(15),
          }}
        />
        {trailing && <View style={{ position: "absolute", right: 4 }}>{trailing}</View>}
      </View>
    </View>
  );
}
export function Page({
  centerContent = false,
  children,
  transparent = false,
  gap = 16,
  inset = 22,
  bottom = 14,
}: {
  centerContent?: boolean;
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
          centerContent && { flexGrow: 1, justifyContent: "center" },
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
// Let Sheet own both animations, including when hosted by a navigation route.
export const sheetRouteOptions = {
  presentation: "transparentModal",
  contentStyle: { backgroundColor: "transparent" },
  animation: "none",
  gestureEnabled: false,
  headerShown: false,
} as const;

function SheetDragZone({children,dismissible,height,reduceMotion,progress,dismiss,recover,isClosing}:{
  children:ReactNode; dismissible:boolean; height:number; reduceMotion?:boolean; progress:Animated.Value;
  dismiss:()=>void; recover:()=>void; isClosing:()=>boolean;
}){
  const drag=React.useMemo(()=>PanResponder.create({
    onMoveShouldSetPanResponder:(_,g)=>dismissible&&!isClosing()&&height>0&&g.dy>6&&g.dy>Math.abs(g.dx),
    onPanResponderGrant:()=>progress.stopAnimation(),
    onPanResponderMove:(_,g)=>{if(!reduceMotion)progress.setValue(1-Math.max(0,Math.min(1,g.dy/height)))},
    onPanResponderRelease:(_,g)=>{if(dismissible&&(g.dy>Math.min(110,height*0.3)||g.vy>1.1))dismiss();else recover()},
    onPanResponderTerminate:recover,
  }),[dismissible,height,reduceMotion,progress,dismiss,recover,isClosing]);
  return <View {...drag.panHandlers}>{children}</View>;
}

export function Sheet({
  dismissible = true,
  dense = false,
  inline = false,
  title,
  header,
  close,
  children,
}: {
  title: string;
  header?: ReactNode;
  dense?: boolean;
  inline?: boolean;
  dismissible?: boolean;
  close: () => void;
  children: ReactNode;
}) {
  const c = useColors();
  const reduceMotion = useMotionPreference();
  const [progress] = React.useState(() => new Animated.Value(0));
  const [height, measure] = React.useState(0);
  const insets=useSafeAreaInsets();
  const bottom=Math.max(20,insets.bottom+12);
  React.useEffect(()=>{
    if(reduceMotion || Platform.OS!=="ios")return;
    const listener=Keyboard.addListener("keyboardWillChangeFrame",e=>Keyboard.scheduleLayoutAnimation(e));
    return ()=>listener.remove();
  },[reduceMotion]);
  const closing = React.useRef(false);
  React.useEffect(() => {
    if (!height || reduceMotion === undefined || closing.current) return;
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
  }, [height, progress, reduceMotion]);
  React.useEffect(() => () => progress.stopAnimation(), [progress]);

  const dismiss=React.useCallback(()=>{
    if (!dismissible || closing.current) return;
    if (reduceMotion !== false || !height) return close();
    closing.current = true;
    Animated.timing(progress, {
      toValue: 0, duration: 165, easing: Easing.in(Easing.quad),
      useNativeDriver: Platform.OS !== "web",
    }).start(({ finished }) => {
      if (finished) close();
    });
  },[close,dismissible,height,progress,reduceMotion]);

  const recover=React.useCallback(()=>{
    if(closing.current)return;
    Animated.timing(progress,{toValue:1,duration:reduceMotion?0:145,useNativeDriver:Platform.OS!=="web"}).start();
  },[progress,reduceMotion]);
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
          if (!height && measured > 0) measure(measured);
        }}
        style={{
          maxHeight: "85%",
          opacity: height ? 1 : 0,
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
            width:"100%", maxWidth:inline?520:640, alignSelf:"center",
          }}
        >
          <SheetDragZone dismissible={dismissible} height={height} reduceMotion={reduceMotion} progress={progress} dismiss={dismiss} recover={recover} isClosing={()=>closing.current}>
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
                paddingLeft: header ? 0 : 8,
                paddingVertical: header ? 12 : 0,
                minHeight: 50,
                borderBottomWidth: 1,
                borderColor: c.line,
              },
            ]}
          >
            <View style={{ flex: 1 }}>
              {header ?? <Label size={18} lines={1} strong>
                {title}
              </Label>}
            </View>
            <Action plain title="Close" icon={X} iconOnly disabled={!dismissible} onPress={dismiss} />
          </View>
          </SheetDragZone>
          <ScrollView
            keyboardDismissMode={Platform.OS==="ios"?"interactive":"on-drag"}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={
              dense
                ? { paddingHorizontal: 16, paddingTop: inline ? 18 : 4, paddingBottom: inline ? 14 : bottom }
                : [
                    layout.body,
                    {
                      paddingHorizontal: 16,
                      paddingTop: 10,
                      paddingBottom: bottom,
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
    <Modal transparent statusBarTranslucent navigationBarTranslucent animationType="none" onRequestClose={dismiss}>
      {sheet}
    </Modal>
  );
}
export { notify, report } from "./feedback";

export function MenuItem({
  expanded,
  disabled,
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
  expanded?: boolean;
  disabled?: boolean;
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
        accessibilityState={{ expanded, disabled }}
        disabled={disabled}
        onPress={onPress}
        style={({ pressed }) => [
          layout.row,
          {
            opacity: disabled ? 0.5 : 1,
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
            flex: 1,
            fontFamily: fonts.medium,
            fontSize: typeSize(14),
            color: danger ? c.danger : c.ink,
          }}
        >
          {title}
        </Text>
        {expanded !== undefined && (expanded
          ? <ChevronUp size={16} color={c.muted} />
          : <ChevronDown size={16} color={c.muted} />)}
      </ButtonSurface>
    </View>
  );
}
