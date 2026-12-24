import React from "react";
import { View } from "react-native";
import { layout, useColors } from "../ui";

export function FileCard({ selected, children, stacked = false }: { selected: boolean; children: React.ReactNode; stacked?: boolean }) {
  const c = useColors();
  return (
    <View style={{
      ...layout.row, ...(stacked ? { flexDirection: "column" as const, alignItems: "stretch" as const } : {}),
      gap: 0, paddingRight: 6, borderRadius: 18, borderWidth: 1, marginBottom: 10,
      backgroundColor: selected ? c.tint : c.card, borderColor: selected ? c.accent : c.line,
    }}>
      {children}
    </View>
  );
}
