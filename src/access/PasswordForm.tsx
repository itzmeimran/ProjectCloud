import React, { useState } from "react";
import { Animated, Text, View } from "react-native";
import { Eye, EyeOff, KeyRound } from "lucide-react-native";
import Svg, { Path } from "react-native-svg";
import { Action, Field, fonts, Label, typeSize, useColors } from "../ui";
import { useIllustrationLoop } from "./useIllustrationLoop";

export function PasswordHeader({ reset = false }: { reset?: boolean }) {
  const c = useColors();
  const track = useIllustrationLoop();
  const rotation = track([0, 0.12, 0.28, 0.52, 0.68, 1], [0, 0, 0.12, 0.88, 1, 1])
    .interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] });
  return (
    <>
      <View accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
        style={{ alignSelf: "center", width: 92, height: 92, borderRadius: 46,
          backgroundColor: c.tint, alignItems: "center", justifyContent: "center" }}>
        <Animated.View style={{ position: "absolute", transform: [{ rotate: rotation }] }}>
          <Svg width={64} height={64} viewBox="0 0 64 64">
            <Path d="M7 27A26 26 0 0 1 54 18M54 9V18H45 M57 37A26 26 0 0 1 10 46M10 55V46H19"
              fill="none" stroke="#8989F7" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
          </Svg>
        </Animated.View>
        <Animated.View style={{ transform: [{ scale: track([0, 0.32, 0.55, 0.68, 1], [1, 0.92, 1, 1, 1]) }] }}>
          <KeyRound size={24} color={c.accent} strokeWidth={2.2} />
        </Animated.View>
      </View>
      <View style={{ gap: 6, marginBottom: 8 }}>
        <Text style={{ textAlign: "center", color: c.ink, fontFamily: fonts.heading,
          fontSize: typeSize(26), letterSpacing: -0.8 }}>
          {reset ? "Reset password" : "Change password"}
        </Text>
        <Label center muted size={14}>
          {reset ? "Enter the code from your email and choose a new password."
            : "Enter your current password and choose a new one."}
        </Label>
      </View>
    </>
  );
}

export function PasswordField({ hint, value, onChangeText, current = false, placeholder }: {
  hint: string;
  value: string;
  onChangeText: (value: string) => void;
  current?: boolean;
  placeholder: string;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <Field variant="auth" hint={hint} placeholder={placeholder}
      autoComplete={current ? "current-password" : "new-password"} secret={!visible}
      value={value} onChangeText={onChangeText}
      trailing={<Action plain iconOnly icon={visible ? EyeOff : Eye}
        title={`${visible ? "Hide" : "Show"} ${hint.toLowerCase()}`}
        onPress={() => setVisible(!visible)} />} />
  );
}
