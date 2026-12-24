import React, { useEffect, useState } from "react";
import { View, ScrollView, Animated, Platform } from "react-native";
import { CloudUpload, ChevronRight } from "lucide-react-native";
import { Label, layout, ButtonSurface, report, useColors } from "../ui";
import { useWorkspace, personalize } from "../services/workspace";
import { useLibraryRevision, visitedEntries } from "../services/library";
import { BrandMark } from "../BrandMark";
import { useReducedMotion } from "../useMotionPreference";
import type { Entry } from "./model";
import { FileIcon } from "./FileIcon";

export function recordVisit(file: Entry) {
  if (file.shared === "with" || file.previewOnly || !file.owner) return;
  void personalize((p) => {
    const visits = { ...p.visits, [file.id]: { at: Date.now(), count: (p.visits?.[file.id]?.count ?? 0) + 1 } };
    return {
      ...p,
      visits: Object.fromEntries(
        Object.entries(visits)
          .sort(([, a], [, b]) => b.at - a.at)
          .slice(0, 64),
      ),
    };
  }).catch(report);
}
export function Visits({
  folders = false,
  open,
  focused,
}: {
  folders?: boolean;
  open: (f: Entry) => void;
  focused: boolean;
}) {
  const visits = useWorkspace((s) => s.personal.visits);
  const owner = useWorkspace((s) => s.mediaAccount);
  const revision = useLibraryRevision();
  const [snapshot, set] = useState<{
    owner: string; revision: number; visits: typeof visits; time: number; rows: Entry[];
  }>();
  const c = useColors();
  useEffect(() => {
    if (!owner || !visits || !focused) return;
    if (snapshot?.owner === owner && snapshot.revision === revision &&
        snapshot.visits === visits && Date.now() - snapshot.time < 15000) return;
    const controller = new AbortController();
    const ids = Object.keys(visits).filter(id => folders || visits[id].count > 1)
      .sort((a, b) => folders ? visits[b].at - visits[a].at : visits[b].count - visits[a].count);
    visitedEntries(owner, ids, controller.signal)
      .then(items => {
        if (controller.signal.aborted) return;
        const rows = items.filter(f => !folders || f.kind === "folder")
          .sort((a,b) => ids.indexOf(a.id) - ids.indexOf(b.id)).slice(0,8);
        set({ owner, revision, visits, time:Date.now(), rows });
      })
      .catch(() => {
        if (!controller.signal.aborted) set({ owner, revision, visits, time:Date.now(), rows:[] });
      });
    return () => controller.abort();
  }, [owner, visits, folders, focused, revision, snapshot]);
  if (!snapshot || snapshot.owner !== owner || snapshot.revision !== revision || !visits || !snapshot.rows.length) return null;
  const { rows } = snapshot;
  return (
    <View style={{ gap: 10 }}>
      <Label strong size={16}>
        {folders ? "Recently visited folders" : "Quick access"}
      </Label>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
        {rows.map((f) => (
          <ButtonSurface
            key={f.id}
            onPress={() => open(f)}
            style={{ width: 125, borderRadius: 14, padding: 12, backgroundColor: c.card, gap: 7 }}
          >
            <FileIcon file={f} size={30} />
            <Label lines={1} strong size={13}>
              {f.name}
            </Label>
          </ButtonSurface>
        ))}
      </ScrollView>
    </View>
  );
}
export function BackupPrompt({ open }: { open: () => void }) {
  const enabled = useWorkspace((s) => s.prefs["Automatic backup"]);
  const c = useColors();
  if (enabled) return null;
  return (
    <ButtonSurface
      accessibilityLabel="Set up automatic backup"
      onPress={open}
      style={[layout.row, { padding: 14, borderRadius: 16, backgroundColor: c.card }]}
    >
      <CloudUpload size={22} color={c.accent} />
      <View style={{ flex: 1, gap: 3 }}>
        <Label strong size={14}>
          Set up automatic backup
        </Label>
        <Label muted size={12}>
          Keep new photos and videos backed up.
        </Label>
      </View>
      <ChevronRight size={18} color={c.muted} />
    </ButtonSurface>
  );
}
export function RefreshMark() {
  const [value] = useState(() => new Animated.Value(0));
  const reduced = useReducedMotion();
  useEffect(() => {
    if (reduced) return;
    const step = (toValue: number) =>
      Animated.timing(value, { toValue, duration: 500, useNativeDriver: Platform.OS !== "web" });
    const loop = Animated.loop(Animated.sequence([step(1), step(0)]));
    loop.start();
    return () => loop.stop();
  }, [value, reduced]);
  return (
    <Animated.View
      style={[
        layout.row,
        { justifyContent: "center", opacity: value.interpolate({ inputRange: [0, 1], outputRange: [1, 0.5] }) },
      ]}
    >
      <BrandMark size={26} />
      <Label muted size={12}>
        Refreshing ProjectCloud
      </Label>
    </Animated.View>
  );
}
