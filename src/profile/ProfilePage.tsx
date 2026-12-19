import React, { ReactNode } from "react";
import { ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Bell, ChevronLeft } from "lucide-react-native";
import { Backdrop } from "../Artwork";
import { LibraryTabs } from "../library/LibraryTabs";
import { StorageRain } from "../library/StorageRain";
import { Props } from "../routes";
import { Action, brand, Label, layout, useColors } from "../ui";

export function ProfilePageFrame({ navigation, children }: {
  navigation: Props<"Utility">["navigation"];
  children: ReactNode;
}) {
  const c = useColors();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }}>
      <Backdrop />
      <StorageRain />
      <View style={[layout.row, { paddingHorizontal: 18, minHeight: 54 }]}>
        <Action iconOnly plain title="Back" icon={ChevronLeft} onPress={navigation.goBack} />
        <View style={{ flex: 1 }}><Label size={16} strong>{brand}</Label></View>
        <Action iconOnly plain title="Notifications" icon={Bell}
          onPress={() => navigation.push("Utility", { page: "Notifications" })} />
      </View>
      {children}
      <LibraryTabs tab="Profile" onSelect={tab => navigation.reset({ index: 0, routes: [{ name: "Workspace", params: { tab } }] })} />
    </SafeAreaView>
  );
}

export function ProfilePage({ title, navigation, children }: {
  title: string;
  navigation: Props<"Utility">["navigation"];
  children: ReactNode;
}) {
  return (
    <ProfilePageFrame navigation={navigation}>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 22, paddingTop: 12, paddingBottom: 8,
        gap: 12, width: "100%", maxWidth: 800, alignSelf: "center" }}>
        <Label size={28} strong>{title}</Label>
        {children}
      </ScrollView>
    </ProfilePageFrame>
  );
}
