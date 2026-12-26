import React, { useEffect, useMemo, useState } from "react";
import { Animated, AppState, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { api } from "../services/supabase";
import { Avatar } from "../profile/Avatar";
import { Label, useColors } from "../ui";
import { useReducedMotion } from "../useMotionPreference";

type Viewer = { id: number; item_id: string; initials: string; active_until: string };
export type ViewStatus = { active: Viewer[] };

// One owner-scoped subscription for the entire list, including virtualized cards.
export function useFileViewers(owner?: string) {
  const [snapshot, setSnapshot] = useState<{ owner: string; rows: Viewer[] }>();
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    if (!owner) return;
    let alive = true;
    let revision = 0;
    async function refresh() {
      const request = ++revision;
      const start = received;
      const rows: Viewer[] = [];
      for (;;) {
        const { data, error } = await api.from("cloud_file_views")
          .select("id,item_id,initials,active_until").eq("owner_id", owner)
          .order("id").range(rows.length, rows.length + 499);
        if (!alive || error || request !== revision) return;
        rows.push(...data);
        if (data.length < 500) break;
      }
      tick(Date.now());
      if (start !== received) { void refresh(); return; }
      setSnapshot({ owner: owner!, rows });
    }
    let received = 0;
    const channel = api.channel("file-viewers-" + owner + "-" + Date.now())
      .on("postgres_changes", { event: "*", schema: "public", table: "cloud_file_views",
        filter: "owner_id=eq." + owner }, event => {
        if (!alive) return;
        if (event.eventType === "DELETE") { void refresh(); return; }
        received++;
        const row = event.new as Viewer;
        tick(Date.now());
        setSnapshot(old => old?.owner === owner
          ? { owner, rows: [...old.rows.filter(v => v.id !== row.id), row] } : old);
      }).subscribe(status => { if (alive && (status === "SUBSCRIBED" || status === "CHANNEL_ERROR" || status === "TIMED_OUT")) void refresh(); });
    const listener = AppState.addEventListener("change", state => { if (state === "active") void refresh(); });
    return () => {
      alive = false;
      listener.remove();
      void api.removeChannel(channel);
    };
  }, [owner]);
  const rows = owner && snapshot?.owner === owner ? snapshot.rows : undefined;
  useEffect(() => {
    let next = Infinity;
    for (const row of rows ?? []) {
      const until = Date.parse(row.active_until);
      if (until > now) next = Math.min(next, until);
    }
    if (isFinite(next)) {
      const timer = setTimeout(() => tick(Date.now()), Math.max(1, next - Date.now()));
      return () => clearTimeout(timer);
    }
  }, [rows, now]);
  return useMemo(() => {
    const statuses = new Map<string, ViewStatus>();
    for (const row of rows ?? []) {
      const status = statuses.get(row.item_id) ?? { active: [] as Viewer[] };
      if (Date.parse(row.active_until) > now) status.active.push(row);
      statuses.set(row.item_id, status);
    }
    return statuses;
  }, [rows, now]);
}

function ViewedEye() {
  const c = useColors();
  const reduce = useReducedMotion();
  const [blink] = useState(() => new Animated.Value(1));
  const [gaze] = useState(() => new Animated.Value(0));
  useEffect(() => {
    blink.setValue(1);
    gaze.setValue(0);
    if (reduce) return;
    const move = (value: Animated.Value, toValue: number, duration: number) =>
      Animated.timing(value, { toValue, duration, useNativeDriver: true, isInteraction: false });
    const animation = Animated.loop(Animated.sequence([
      Animated.delay(800), move(gaze, -2.5, 240), Animated.delay(400),
      move(blink, 0.09, 85), move(blink, 1, 115), move(gaze, 0, 260), Animated.delay(6500),
    ]));
    animation.start();
    return () => animation.stop();
  }, [blink, gaze, reduce]);
  return <Animated.View accessible accessibilityLabel="Viewed" style={{ width: 20, height: 16,
    alignItems: "center", justifyContent: "center", transform: [{ scaleY: blink }] }}>
    <Svg width={20} height={16} viewBox="0 0 20 16">
      <Path d="M1 8 Q10 -4 19 8 Q10 20 1 8Z" stroke={c.muted} strokeWidth={1.5} fill="none" />
    </Svg>
    <Animated.View style={{ position: "absolute", width: 6, height: 6, borderRadius: 3,
      backgroundColor: c.muted, transform: [{ translateX: gaze }] }} />
  </Animated.View>;
}

export function FileViewers({ status }: { status: ViewStatus }) {
  const c = useColors();
  const viewers = [...status.active].sort((a, b) => a.id - b.id);
  if (!viewers.length) return <ViewedEye />;
  return <View accessible accessibilityLabel={viewers.length + " viewing now"}
    style={{ flexDirection: "row", alignItems: "center" }}>
    {viewers.slice(0, 3).map((v, index) => (
      <View key={v.id} style={{ marginLeft: index ? -14 : 0, borderRadius: 14, padding: 2, backgroundColor: c.card }}>
        <Avatar name={Array.from(v.initials).join(" ")} size={24}
          tint={["#dcdfff", "#b8f2dd", "#ffe1bc"][v.id % 3]} />
      </View>
    ))}
    {viewers.length > 3 && <Label strong size={11}>+{viewers.length - 3} more</Label>}
    <View style={{ backgroundColor: "#15976b", width: 7, height: 7, borderRadius: 4, marginLeft: 4 }} />
  </View>;
}
