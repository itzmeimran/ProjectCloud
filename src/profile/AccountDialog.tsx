import React from "react";
import { View } from "react-native";
import { ChevronRight, UserRound, Lock, Trash2 } from "lucide-react-native";
import { ButtonSurface, Label, layout, Page, useColors } from "../ui";
export function AccountSettings({ open }: { open: (page: "Edit profile" | "Change password" | "Request account deletion") => void }) {
  const c = useColors();
  const actions = [
    ["Edit profile", UserRound],
    ["Change password", Lock],
    ["Request account deletion", Trash2],
  ] as const;
  return (
    <Page transparent gap={0}>
      <Label size={28} strong>
        Account settings
      </Label>
      <View style={{ marginTop: 10 }}>
        {actions.map(([title, Icon], index) => (
          <ButtonSurface key={title} accessibilityLabel={title} onPress={() => open(title)}
            style={[layout.row, { minHeight: 72, paddingHorizontal: 10,
              borderTopWidth: index > 0 ? 1 : 0, borderColor: c.line }]}>
            <View style={{ width: 40, height: 40, borderRadius: 12, alignItems: "center",
              justifyContent: "center", backgroundColor: c.tint }}>
              <Icon size={19} strokeWidth={1.7} color={c.accent} />
            </View>
            <View style={{ flex: 1 }}><Label strong size={13}>{title}</Label></View>
            <ChevronRight size={17} color={c.muted} />
          </ButtonSurface>
        ))}
      </View>
    </Page>
  );
}
