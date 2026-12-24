import React from "react";
import { StyleSheet, useColorScheme, useWindowDimensions, View } from "react-native";
import { Check, Cloud, Folder } from "lucide-react-native";
import type { Appearance } from "../services/workspace";
import { ButtonSurface, Label, themePalettes, useColors } from "../ui";

function PreviewCanvas({ mode }: { mode: keyof typeof themePalettes }) {
  const c = themePalettes[mode];
  return (
    <View style={[styles.canvas, { backgroundColor: c.bg }]}>
      <View style={styles.row}>
        <Cloud size={15} color={c.accent} strokeWidth={2.4} />
        <View style={{ flex: 1 }} />
        <View style={[styles.avatar, { backgroundColor: c.tint }]} />
      </View>
      <View style={[styles.line, { width: "56%", backgroundColor: c.ink }]} />
      <View style={[styles.storage, { backgroundColor: c.tint }]}>
        <View style={[styles.line, { width: "46%", backgroundColor: c.accent }]} />
        <View style={[styles.line, { backgroundColor: c.card }]}>
          <View style={[styles.line, { width: "65%", backgroundColor: c.accent }]} />
        </View>
      </View>
      {[0, 1].map(index => (
        <View key={index} style={[styles.row, styles.file, { backgroundColor: c.card }]}>
          <Folder size={11} color={c.accent} fill={c.tint} />
          <View style={[styles.line, { width: index ? "38%" : "56%", backgroundColor: c.line }]} />
        </View>
      ))}
    </View>
  );
}

function ThemePreview({ mode }: { mode: Appearance }) {
  if (mode !== "System") return <PreviewCanvas mode={mode} />;
  return (
    <View style={{ flexDirection: "row" }}>
      {(["Light", "Dark"] as const).map(side => (
        <View key={side} style={{ width: "50%", overflow: "hidden" }}>
          <View style={{ width: "200%", alignSelf: side === "Light" ? "flex-start" : "flex-end" }}>
            <PreviewCanvas mode={side} />
          </View>
        </View>
      ))}
    </View>
  );
}

export function ThemePicker({ value, onChange }: { value: Appearance; onChange: (mode: Appearance) => void }) {
  const c = useColors();
  const system = useColorScheme() === "dark" ? "Dark" : "Light";
  const { width, fontScale } = useWindowDimensions();
  const stacked = width < 410 || fontScale > 1.25;
  return (
    <View style={{ gap: 14 }}>
      <Label muted size={14}>System follows your device, currently set to {system}.</Label>
      <View accessibilityRole="radiogroup" accessibilityLabel="Color theme"
        style={{ flexDirection: stacked ? "column" : "row", gap: 10 }}>
        {(["Light", "Dark", "OLED", "System"] as const).map(mode => {
          const active = value === mode;
          return (
            <ButtonSurface key={mode} accessibilityRole="radio" accessibilityLabel={mode}
              accessibilityState={{ checked: active }} onPress={() => onChange(mode)}
              style={[styles.option, stacked ? styles.horizontal : { flex: 1 },
                { borderColor: active ? c.accent : c.line, backgroundColor: active ? c.tint : c.card }]}>
              <View accessible={false} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden
                style={[styles.preview, stacked && { width: 94 }, { borderColor: c.line }]}>
                <ThemePreview mode={mode} />
              </View>
              <View style={[styles.caption, stacked && styles.horizontal]}>
                <Label size={14} strong={active}>{mode}</Label>
                <View style={[styles.check, { borderColor: active ? c.accent : c.line, backgroundColor: active ? c.accent : c.card }]}>
                  {active && <Check size={13} strokeWidth={3} color={c.bg} />}
                </View>
              </View>
            </ButtonSurface>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  option: { borderWidth: 1.5, borderRadius: 18, padding: 7, gap: 12 },
  horizontal: { flexDirection: "row", flex: 0, flexGrow: 1, alignItems: "center", justifyContent: "space-between" },
  preview: { borderWidth: 1, borderRadius: 11, overflow: "hidden" },
  canvas: { padding: 8, gap: 7 },
  row: { flexDirection: "row", alignItems: "center", gap: 5 },
  avatar: { width: 12, height: 12, borderRadius: 6 },
  line: { height: 4, borderRadius: 2 },
  storage: { padding: 7, gap: 6, borderRadius: 7 },
  file: { padding: 5, borderRadius: 5 },
  caption: { alignItems: "center", gap: 8, paddingBottom: 6 },
  check: { width: 19, height: 19, borderWidth: 1.5, borderRadius: 10, alignItems: "center", justifyContent: "center" },
});
