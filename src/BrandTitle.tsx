import React from "react";
import { Text, View } from "react-native";
import { BrandMark } from "./BrandMark";
import { Bell, ArrowLeft } from "lucide-react-native";
import { Action, ButtonSurface, brand, fonts, layout, typeSize, useColors } from "./ui";

export const headerHeight = 56;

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
  const colors = useColors();
  return (
    <View style={[layout.row, { minHeight: headerHeight, paddingLeft: 20, paddingRight: 14, gap: 2 }]}>
      <View style={{ flex: 1 }}><BrandTitle /></View>
      {back && (
        <ButtonSurface accessibilityLabel="Back" onPress={back}
          style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
          <View style={{ width: 32, height: 32, borderRadius: 16, alignItems: "center",
            justifyContent: "center", backgroundColor: colors.tint }}>
            <ArrowLeft size={17} color={colors.ink} strokeWidth={2} />
          </View>
        </ButtonSurface>
      )}
      {children}
      {trailing ?? (notifications && <Action plain iconOnly title="Notifications" icon={Bell} onPress={notifications} />)}
    </View>
  );
}
