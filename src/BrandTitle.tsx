import React from "react";
import { Text, View } from "react-native";
import { BrandMark } from "./BrandMark";
import { fonts, layout, typeSize, useColors } from "./ui";

export function BrandTitle() {
  const colors = useColors();
  return (
    <View style={[layout.row, { gap: 6 }]}>
      <BrandMark size={32} centered />
      <Text numberOfLines={1} adjustsFontSizeToFit style={{
        flexShrink: 1, fontFamily: fonts.heading, fontSize: typeSize(20),
        letterSpacing: -1, color: colors.ink,
      }}>ProjectCloud</Text>
    </View>
  );
}
