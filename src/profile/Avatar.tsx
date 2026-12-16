import React from "react";
import { Image, Text, View } from "react-native";
import { fonts } from "../ui";

export function Avatar({ name, uri, size = 36 }: { name: string; uri?: string; size?: number }) {
  const circle = { width: size, height: size, borderRadius: size / 2 };
  if (uri) return <Image accessibilityLabel="Profile picture" source={{ uri }} style={circle} />;
  const initials = name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase();
  return <View style={[circle, { backgroundColor: "#dedfff", justifyContent: "center", alignItems: "center" }]}>
    <Text style={{ fontFamily: fonts.heading, color: "#393b76" }}>{initials}</Text>
  </View>;
}
