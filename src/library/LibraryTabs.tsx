import React, { useLayoutEffect, useMemo, useState } from "react";
import { Animated, Easing, I18nManager, Platform, Text, View } from "react-native";
import {
  House,
  Folder,
  Image as ImageIcon,
  UserRound,
} from "lucide-react-native";
import { ButtonSurface, fonts, useColors } from "../ui";
import { useReducedMotion } from "../useMotionPreference";
import type { Tab } from "../routes";
const tabs = {
  Home: House,
  Files: Folder,
  Photos: ImageIcon,
  Profile: UserRound,
};
const tabNames = Object.keys(tabs) as (keyof typeof tabs)[];

export function LibraryTabs({
  tab,
  onSelect,
}: {
  tab: Tab;
  onSelect: (tab: keyof typeof tabs) => void;
}) {
  const c = useColors();
  const activeTab = tab === "Shared" ? "Files" : tab;
  const index = tabNames.findIndex(name => name === activeTab);
  const reduce = useReducedMotion();
  const [width, setWidth] = useState(0);
  const [position] = useState(() => new Animated.Value(Math.max(0, index)));
  // Animate in tab units so rotating or resizing keeps the highlight aligned.
  const translateX = useMemo(() => Animated.multiply(
    position, (I18nManager.isRTL ? -width : width) / tabNames.length,
  ), [position, width]);
  useLayoutEffect(() => {
    if (index < 0) return;
    if (reduce) {
      position.setValue(index);
      return;
    }
    const slide = Animated.timing(position, {
      toValue: index,
      duration: 240,
      easing: Easing.bezier(0.22, 0.75, 0.25, 1),
      useNativeDriver: Platform.OS !== "web",
      isInteraction: false,
    });
    slide.start();
    return () => slide.stop();
  }, [index, position, reduce]);
  return (
    <View
      style={{
        marginHorizontal: 14,
        borderWidth: 1,
        borderRadius: 18,
        paddingHorizontal: 4,
        paddingVertical: 3,
        borderColor: c.line,
        backgroundColor: c.card,
      }}
    >
      <View style={{ flexDirection: "row" }} onLayout={e => setWidth(e.nativeEvent.layout.width)}>
        {index >= 0 && (
          <Animated.View
            pointerEvents="none"
            style={{
              position: "absolute",
              top: 0,
              bottom: 0,
              start: width ? 0 : `${index * 100 / tabNames.length}%`,
              width: `${100 / tabNames.length}%`,
              borderRadius: 12,
              backgroundColor: c.tint,
              transform: [{ translateX }],
            }}
          />
        )}
        {tabNames.map((t) => {
          const Icon = tabs[t];
          return (
            <ButtonSurface
              key={t}
              accessibilityRole="tab"
              accessibilityState={{ selected: activeTab === t }}
              aria-selected={activeTab === t}
              disabled={activeTab === t}
              onPress={activeTab === t ? undefined : () => onSelect(t)}
              style={{
                flex: 1,
                minHeight: 46,
                paddingVertical: 7,
                justifyContent: "center",
                gap: 2,
                alignItems: "center",
              }}
            >
              <Icon
                size={16}
                strokeWidth={activeTab === t ? 2.5 : 1.7}
                color={activeTab === t ? c.accent : c.muted}
              />
              <Text
                style={{
                  fontSize: 10,
                  lineHeight: 14,
                  includeFontPadding: false,
                  color: activeTab === t ? c.accent : c.muted,
                  fontFamily: fonts.medium,
                }}
              >
                {t}
              </Text>
            </ButtonSurface>
          );
        })}
      </View>
    </View>
  );
}
