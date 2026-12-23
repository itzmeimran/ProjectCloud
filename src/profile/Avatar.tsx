import React from "react";
import { Image, Text, View } from "react-native";
import { Pencil } from "lucide-react-native";
import { ButtonSurface, fonts, useColors } from "../ui";

export function EditableAvatar({ name, uri, size, label, onPress, disabled = false }: {
  name: string; uri?: string; size: number; label: string; onPress: () => void; disabled?: boolean;
}) {
  const c = useColors();
  const badge = Math.max(30, Math.round(size * 0.31));
  return (
    <ButtonSurface accessibilityLabel={label} disabled={disabled} accessibilityState={{ disabled }}
      onPress={onPress} style={{ padding: 3, borderRadius: size, backgroundColor: c.card }}>
      <Avatar name={name} uri={uri} size={size} tint={c.tint} ink={c.accent} />
      <View style={{ position: "absolute", right: 0, bottom: 0, width: badge, height: badge,
        borderRadius: badge / 2, borderWidth: 2, borderColor: c.card, backgroundColor: c.accent,
        alignItems: "center", justifyContent: "center" }}>
        <Pencil size={15} color={c.card} />
      </View>
    </ButtonSurface>
  );
}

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
