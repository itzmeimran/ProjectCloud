import React, { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { Gauge } from "lucide-react-native";
import { fonts, Label, layout, typeSize, useColors } from "../ui";
import { formatSize } from "./model";
import { clock } from "../media/videoTime";

export function SpeedMeter({ rate }: { rate: number }) {
  const c = useColors();
  const value = formatSize(Math.round(rate)) + "/s";
  return (
    <View accessible accessibilityLabel={"Transfer speed " + value}
      style={[layout.row, { gap: 5, maxWidth: "48%", borderRadius: 12, paddingHorizontal: 9, paddingVertical: 4, backgroundColor: c.tint }]}>
      <Gauge size={14} color={c.accent} />
      <Text style={{ color: c.accent, flexShrink: 1, fontFamily: fonts.bold, fontSize: typeSize(12), fontVariant: ["tabular-nums"] }}>
        {value}
      </Text>
    </View>
  );
}

export function NetworkSplit({ wifi, mobile, other }: { wifi: number; mobile: number; other: number }) {
  const c = useColors();
  const total = wifi + mobile + other;
  if (!total) return null;
  const parts = [
    { title: "Wi-Fi", value: wifi, color: c.accent },
    { title: "Mobile", value: mobile, color: "#159a87" },
    { title: "Default", value: other, color: c.muted },
  ].filter(p => p.value > 0);
  return <View style={{ gap: 8 }}>
    <View style={{ flexDirection: "row", height: 6, gap: 2, borderRadius: 4, overflow: "hidden" }}>
      {parts.map(p => <View key={p.title} style={{ flex: p.value / total, backgroundColor: p.color }} />)}
    </View>
    <View style={[layout.row, { flexWrap: "wrap" }]}>
      {parts.map(p => <View key={p.title} style={[layout.row, { gap: 5 }]}>
        <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: p.color }} />
        <Label size={12} muted>{p.title} {Math.round(p.value * 100 / total)}%</Label>
      </View>)}
    </View>
  </View>;
}

export function RetryCountdown({ until }: { until: number }) {
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => {
      const current = Date.now();
      tick(current);
      if (current >= until) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [until]);
  return now < until ? <Label size={12} muted>Next retry in about {clock(Math.ceil((until - now) / 1000))}</Label> : null;
}
