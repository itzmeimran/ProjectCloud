import React from "react";
import { ChevronDown, ChevronUp, type LucideIcon } from "lucide-react-native";
import { StyleSheet, View } from "react-native";
import { ButtonSurface, Label, Row, useColors } from "../ui";

export function ExpandableRow({ title, icon: Icon, expanded, toggle, children }: {
  title: string;
  icon?: LucideIcon;
  expanded: boolean;
  toggle: () => void;
  children: React.ReactNode;
}) {
  const c = useColors();
  const Chevron = expanded ? ChevronUp : ChevronDown;
  return (
    <View>
      <ButtonSurface accessibilityRole="button" accessibilityState={{ expanded }} onPress={toggle}
        style={{ flexDirection: "row", alignItems: "center", padding: 16, minHeight: 54, gap: 12 }}>
        {Icon && <View style={{ width: 34, height: 34, borderRadius: 11, backgroundColor: c.tint, alignItems: "center", justifyContent: "center" }}>
          <Icon size={18} color={c.accent} />
        </View>}
        <View style={{ flex: 1 }}><Label size={14} strong={expanded}>{title}</Label></View>
        <Chevron size={18} color={expanded ? c.accent : c.muted} />
      </ButtonSurface>
      {expanded && <View style={{ paddingHorizontal: 16, paddingBottom: 8, gap: 6 }}>{children}</View>}
    </View>
  );
}

type SettingsRowProps = Omit<React.ComponentProps<typeof Row>, "grouped" | "checked">;

export function SettingsRow(props: SettingsRowProps) {
  return <Row grouped {...props} />;
}

export function SettingsToggle({ value, onChange, ...props }: Omit<SettingsRowProps, "onPress"> & {
  value: boolean;
  onChange: (enabled: boolean) => void;
}) {
  return <Row grouped {...props} checked={value} onPress={() => onChange(!value)} />;
}

export function SettingsStatus({ icon: Icon, title, detail, tone }: {
  icon: LucideIcon;
  title: string;
  detail: string;
  tone: "positive" | "attention";
}) {
  const c = useColors();
  const dark = c.card !== "#ffffff";
  const color = tone === "positive" ? (dark ? "#69D9B3" : "#12795B") : (dark ? "#FBC373" : "#A45D0B");
  return (
    <View accessible accessibilityLiveRegion="polite" style={{ flexDirection: "row", alignItems: "center",
      backgroundColor: c.card, borderColor: c.line, borderWidth: 1, borderRadius: 16, padding: 16, gap: 14 }}>
      <View style={{ width: 50, height: 50, borderRadius: 25, alignItems: "center",
        justifyContent: "center", backgroundColor: color + "18" }}>
        <Icon size={26} color={color} strokeWidth={1.8} />
      </View>
      <View style={{ flex: 1, gap: 4 }}>
        <Label strong size={16}>{title}</Label>
        <Label muted size={13}>{detail}</Label>
      </View>
    </View>
  );
}

export function SettingsGroup({ title, icon: Icon, inset = 64, children }: {
  title?: string; icon?: LucideIcon; inset?: number; children: React.ReactNode;
}) {
  const c = useColors();
  return (
    <View style={{ gap: 9 }}>
      {title && <View accessibilityRole="header" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        {Icon && <Icon size={18} color={c.accent} />}
        <Label size={16} strong>{title}</Label>
      </View>}
      <View style={{ borderWidth: 1, borderRadius: 16, overflow: "hidden", borderColor: c.line, backgroundColor: c.card }}>
        {React.Children.toArray(children).map((child, index) => (
          <React.Fragment key={React.isValidElement(child) ? child.key : index}>
            {index > 0 && <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: c.line, marginLeft: inset }} />}
            {child}
          </React.Fragment>
        ))}
      </View>
    </View>
  );
}
