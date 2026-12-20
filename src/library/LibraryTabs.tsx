import React from "react";
import { Text, View } from "react-native";
import {
  House,
  Folder,
  Image as ImageIcon,
  UserRound,
} from "lucide-react-native";
import { ButtonSurface, fonts, useColors } from "../ui";
import type { Tab } from "../routes";
const tabs = {
  Home: House,
  Files: Folder,
  Photos: ImageIcon,
  Profile: UserRound,
};

export function LibraryTabs({
  tab,
  onSelect,
  inset = false,
}: {
  tab: Tab;
  inset?: boolean;
  onSelect: (tab: keyof typeof tabs) => void;
}) {
  const c = useColors();
  const activeTab = tab === "Shared" ? "Files" : tab;
  return (
    <View
      style={[{
        flexDirection: "row",
        borderTopWidth: 1,
        paddingHorizontal: 4,
        paddingTop: 5,
        paddingBottom: 1,
        borderColor: c.line,
        backgroundColor: c.card,
      }, inset && { marginHorizontal: 14, borderWidth: 1, borderRadius: 18, paddingTop: 3, paddingBottom: 3 }]}
    >
      {(Object.keys(tabs) as (keyof typeof tabs)[]).map((t) => {
        const Icon = tabs[t];
        return (
          <ButtonSurface
            key={t}
            accessibilityRole="tab"
            accessibilityState={{ selected: activeTab === t }}
            onPress={() => onSelect(t)}
            style={{
              flex: 1,
              minHeight: inset ? 44 : 48,
              justifyContent: "center",
              borderRadius: 12,
              backgroundColor: activeTab === t ? c.tint : "transparent",
              gap: 3,
              alignItems: "center",
            }}
          >
            <Icon
              size={inset ? 18 : 20}
              strokeWidth={activeTab === t ? 2.5 : 1.7}
              color={activeTab === t ? c.accent : c.muted}
            />
            <Text
              style={{
                fontSize: 11,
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
  );
}
