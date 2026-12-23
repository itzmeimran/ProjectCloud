import React from "react";
import { Animated, View } from "react-native";
import { Sparkle, type LucideIcon } from "lucide-react-native";
import { useIllustrationLoop } from "./access/useIllustrationLoop";
import { Label, useColors } from "./ui";

export function AnimatedEmptyState({ icon: Icon, title, detail, children }: {
  icon: LucideIcon;
  title: string;
  detail: string;
  children?: React.ReactNode;
}) {
  const c = useColors();
  const track = useIllustrationLoop();
  return (
    <View style={{ alignItems: "center", gap: 8, paddingTop: 32, paddingBottom: 20 }}>
      <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
        style={{ width: 132, height: 118, alignItems: "center", justifyContent: "center" }}>
        <View style={{ width: 104, height: 104, borderRadius: 52, backgroundColor: c.tint }} />
        <Animated.View style={{ position: "absolute", width: 62, height: 62, borderRadius: 20,
          alignItems: "center", justifyContent: "center", backgroundColor: c.card,
          borderColor: c.line, borderWidth: 1, transform: [
            { translateY: track([0, 0.25, 0.5, 0.75, 1], [2, -2, -5, -2, 2]) },
          ] }}>
          <Icon size={32} color={c.accent} strokeWidth={1.7} />
        </Animated.View>
        {[-1, 1].map(side => (
          <Animated.View key={side} style={{ position: "absolute", transform: [
            { translateX: side * 48 }, { translateY: side * -30 },
            { scale: track([0, 0.5, 1], side === 1 ? [0.65, 1, 0.65] : [1, 0.65, 1]) },
          ] }}>
            <Sparkle size={side === 1 ? 18 : 12} color={c.accent} fill={c.accent} strokeWidth={1} />
          </Animated.View>
        ))}
      </View>
      <Label center strong size={20}>{title}</Label>
      <View style={{ maxWidth: 280 }}><Label center muted size={14}>{detail}</Label></View>
      {children && <View style={{ marginTop: 12 }}>{children}</View>}
    </View>
  );
}
