import React from "react";
import { Text, View } from "react-native";
import { BrandMark } from "./BrandMark";
import { Bell, ChevronLeft } from "lucide-react-native";
import { Action, brand, fonts, layout, typeSize, useColors } from "./ui";

export function BrandTitle() {
  const colors = useColors();
  return (
    <View style={[layout.row, { gap: 6 }]}>
      <BrandMark size={32} centered />
      <Text numberOfLines={1} adjustsFontSizeToFit style={{
        flexShrink: 1, fontFamily: fonts.heading, fontSize: typeSize(20),
        letterSpacing: -1, color: colors.ink,
      }}>{brand}</Text>
    </View>
  );
}

export function BrandHeader({ back, notifications, children, trailing }: {
  back?: () => void;
  notifications?: () => void;
  children?: React.ReactNode;
  trailing?: React.ReactNode;
}) {
  return (
    <View style={[layout.row, { minHeight: 56, paddingHorizontal: back ? 12 : 20, gap: 6 }]}>
      {back && <Action plain iconOnly title="Back" icon={ChevronLeft} onPress={back} />}
      <View style={{ flex: 1 }}><BrandTitle /></View>
      {children}
      {trailing ?? (notifications && <Action plain iconOnly title="Notifications" icon={Bell} onPress={notifications} />)}
    </View>
  );
}
