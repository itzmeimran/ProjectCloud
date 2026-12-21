import React from "react";
import { Image, Text, View } from "react-native";
import { fonts } from "../ui";

export function Avatar({ name, uri, size = 36, tint = "#dedfff", ink = "#393b76" }: {
  name: string;
  uri?: string;
  size?: number;
  tint?: string;
  ink?: string;
}) {
  const circle = { width: size, height: size, borderRadius: size / 2 };
  if (uri) return <Image accessibilityLabel="Profile picture" source={{ uri }} style={circle} />;
  const initials = name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase();
  return <View style={[circle, { backgroundColor: tint, justifyContent: "center", alignItems: "center" }]}>
    <Text
      numberOfLines={1}
      maxFontSizeMultiplier={1}
      style={{
        fontFamily: fonts.heading,
        fontSize: Math.round(size * 0.32),
        color: ink,
        includeFontPadding: false,
        textAlign: "center",
      }}
    >
      {initials}
    </Text>
  </View>;
}
