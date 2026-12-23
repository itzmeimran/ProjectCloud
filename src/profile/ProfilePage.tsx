import React, { ReactNode } from "react";
import { ScrollView } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ScreenHeader } from "../WorkspaceHeader";
import { Backdrop } from "../Artwork";
import { StorageRain } from "../library/StorageRain";
import { Props } from "../routes";
import { Label, useColors } from "../ui";

export function ProfilePageFrame({ navigation, children, headerAction }: {
  navigation: Props<"Utility">["navigation"] | Props<"Billing">["navigation"];
  children: ReactNode;
  headerAction?: ReactNode;
}) {
  const c = useColors();
  return (
    <SafeAreaView edges={["top", "left", "right"]} style={{ flex: 1, backgroundColor: c.bg }}>
      <Backdrop />
      <StorageRain />
      <ScreenHeader back={navigation.goBack} trailing={headerAction}
        notifications={() => navigation.push("Utility", { page: "Notifications" })} />
      {children}
    </SafeAreaView>
  );
}

export function ProfilePage({ title, navigation, children }: {
  title: string;
  navigation: Props<"Utility">["navigation"] | Props<"Billing">["navigation"];
  children: ReactNode;
}) {
  return (
    <ProfilePageFrame navigation={navigation}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 22, paddingTop: 12, paddingBottom: 8,
        gap: 12, width: "100%", maxWidth: 800, alignSelf: "center" }}>
        <Label size={28} strong>{title}</Label>
        {children}
      </ScrollView>
    </ProfilePageFrame>
  );
}
