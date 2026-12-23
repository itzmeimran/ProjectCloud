import React, { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { useIsFocused } from "@react-navigation/native";
import Svg, { Polyline } from "react-native-svg";
import { Label, layout, useColors } from "../ui";
import { formatSize } from "./model";
import { clock } from "../media/videoTime";

export function SpeedGraph({ rate, title }: { rate: number; title: string }) {
  const c = useColors();
  const focused = useIsFocused();
  const next = useRef(rate);
  const [history, setHistory] = useState<number[]>([]);
  useEffect(() => { next.current = rate; }, [rate]);
  useEffect(() => {
    if (!focused) return;
    const timer = setInterval(() => {
      const value = Math.max(0, next.current || 0);
      setHistory(previous => [...previous.slice(-29), value]);
    }, 1000);
    return () => clearInterval(timer);
  }, [focused]);
  const peak = Math.max(1, ...history);
  const points = history.map((value, i) => [(30 - history.length + i) * 10, 34 - value / peak * 29].join(",")).join(" ");
  return <View style={{ gap: 4 }}>
    <View style={[layout.row, { justifyContent: "space-between" }]}>
      <Label muted size={12}>{title} · 30s</Label>
      <Label strong size={12}>{formatSize(Math.round(rate || 0))}/s</Label>
    </View>
    <View style={{ backgroundColor: c.tint, borderRadius: 10, overflow: "hidden" }}>
      <Svg width="100%" height={40} viewBox="0 0 290 40" preserveAspectRatio="none">
        {history.length > 1 && <Polyline points={points} stroke={c.accent} strokeWidth={2} strokeLinejoin="round" fill="none" />}
      </Svg>
    </View>
  </View>;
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
