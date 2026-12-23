import React from "react";
import { Animated, Easing, Platform, View } from "react-native";
import { useIsFocused } from "@react-navigation/native";
import { ChevronRight, HardDrive } from "lucide-react-native";
import { formatSize } from "../library/model";
import { useWorkspace } from "../services/workspace";
import { ButtonSurface, Label, layout, useColors } from "../ui";
import { useReducedMotion } from "../useMotionPreference";
import { EditableAvatar } from "./Avatar";

export function ProfileHeader({ onEdit }: { onEdit: () => void }) {
  const name = useWorkspace(s => s.name);
  const email = useWorkspace(s => s.email);
  const avatar = useWorkspace(s => s.cloudAvatar ?? s.avatar);
  return (
    <View style={{ alignItems: "center", gap: 4 }}>
      <ProfileAvatar name={name} uri={avatar} label="Edit profile" onPress={onEdit} />
      <Label strong center size={24} lines={2}>{name}</Label>
      {!!email && <Label muted center size={14} lines={2}>{email}</Label>}
    </View>
  );
}

export function ProfileAvatar(props: Omit<React.ComponentProps<typeof EditableAvatar>, "size">) {
  const c = useColors();
  const animated = useWorkspace(s => s.prefs["Animated background"] !== false);
  const reduce = useReducedMotion();
  const focused = useIsFocused();
  const [pulse] = React.useState(() => new Animated.Value(0));
  React.useEffect(() => {
    if (!animated || reduce || !focused) return;
    const loop = Animated.loop(Animated.timing(pulse, {
      toValue: 1, duration: 5000, easing: Easing.linear, isInteraction: false,
      useNativeDriver: Platform.OS !== "web",
    }));
    loop.start();
    return () => { loop.stop(); pulse.setValue(0); };
  }, [animated, reduce, focused, pulse]);

  return (
    <View style={{ width: 110, height: 110, alignItems: "center", justifyContent: "center" }}>
      <Animated.View pointerEvents="none" style={{ position: "absolute", width: 102, height: 102,
        borderRadius: 51, backgroundColor: c.accent, opacity: 0.12,
        transform: [{ scale: pulse.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 1.07, 1] }) }] }} />
      <EditableAvatar {...props} size={84} />
    </View>
  );
}

export function StorageSummary({ onPress }: { onPress: () => void }) {
  const c = useColors();
  const used = useWorkspace(s => s.consumed);
  const capacity = useWorkspace(s => s.plan * 1e9);
  const percent = capacity > 0 ? Math.max(0, Math.min(100, used / capacity * 100)) : 0;
  return (
    <ButtonSurface onPress={onPress} accessibilityHint="Open storage details"
      style={[layout.card, { backgroundColor: c.card, borderColor: c.line, borderWidth: 1, borderRadius: 16 }]}>
      <View style={layout.row}>
        <HardDrive size={18} color={c.accent} />
        <View style={{ flex: 1, flexDirection: "row", flexWrap: "wrap", alignItems: "center",
          justifyContent: "space-between", columnGap: 8, rowGap: 4 }}>
          <Label strong size={14}>Cloud storage</Label>
          <Label muted size={12}>{formatSize(used)} of {formatSize(capacity)} used</Label>
        </View>
        <ChevronRight size={17} color={c.muted} />
      </View>
      <View style={{ height: 6, borderRadius: 3, backgroundColor: c.line }}>
        <View style={{ height: 6, borderRadius: 3, width: `${percent}%`, backgroundColor: c.accent }} />
      </View>
    </ButtonSurface>
  );
}
