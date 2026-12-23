import React, { useState, useEffect, useMemo } from "react";
import { View } from "react-native";
import { Columns2, ChevronDown } from "lucide-react-native";
import { Action, Label, layout, useColors } from "../ui";
import { Compare } from "../library/GalleryExtras";
import { reviewPairs } from "../library/storageInsights";
import { formatSize, type Entry } from "../library/model";
import { api } from "../services/supabase";
import { useWorkspace } from "../services/workspace";
import { SettingsGroup } from "./SettingsGroup";

export function StorageReview({ files }: { files: Entry[] }) {
  const c = useColors();
  const total = useWorkspace((s) => s.consumed);
  const samples = useWorkspace((s) => s.personal.samples);
  const [verified, set] = useState<{ files: Entry[]; groups: string[][] }>();
  const [pair, compare] = useState<Entry[]>();
  const [limit, more] = useState(3);

  useEffect(() => {
    const controller = new AbortController();
    void api
      .rpc("cloud_copy_groups")
      .abortSignal(controller.signal)
      .then(({ data, error }) => {
        if (!controller.signal.aborted && !error && Array.isArray(data)) set({ files, groups: data });
      });
    return () => controller.abort();
  }, [files]);
  const groups = verified?.files === files ? verified.groups : undefined;
  const { copies, bursts, savings } = useMemo(() => reviewPairs(files, groups), [files, groups]);
  const peak = Math.max(1, ...(samples ?? []).map((s) => s.bytes));
  return (
    <>
      <SettingsGroup title="Storage over time">
        <View style={{ padding: 16, gap: 8 }}>
          <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 4, height: 60 }}>
            {samples?.map((s) => (
              <View
                key={s.day}
                accessible
                accessibilityLabel={s.day + " " + formatSize(s.bytes)}
                style={{
                  flex: 1,
                  maxWidth: 28,
                  backgroundColor: c.accent,
                  borderRadius: 5,
                  height: Math.max(2, (60 * s.bytes) / peak),
                }}
              />
            ))}
          </View>
          <Label muted size={12}>
            {samples?.length && samples.length > 1
              ? samples[0].day + " · " + formatSize(samples[0].bytes) + " → " + formatSize(total)
              : "A daily sample is saved on Home or Storage."}
          </Label>
        </View>
      </SettingsGroup>
      <SettingsGroup title="Compare before cleanup">
        <View style={{ padding: 16, gap: 10 }}>
          <Label strong>
            {groups ? "Matching content" : "Possible copies"} · {formatSize(savings)} potential savings
          </Label>
          <Label muted size={12}>
            {groups
              ? "Based on matching source checksums."
              : "Content check unavailable or pending. Comparing names and sizes only."}{" "}
            Space is released after permanent deletion.
          </Label>
          {[copies, bursts].map((pairs, i) => (
            <View key={i} style={{ gap: 6 }}>
              <Label size={13} strong>
                {i ? "Possible bursts" : "Copies"} · {pairs.length}
              </Label>
              {i === 1 && (
                <Label size={12} muted>
                  Similar sizes, captured within three seconds in the same folder.
                </Label>
              )}
              {pairs.slice(0, limit).map(([a, b]) => (
                <View key={b.id} style={layout.row}>
                  <View style={{ flex: 1 }}>
                    <Label size={13} lines={1}>
                      {a.name}
                    </Label>
                    <Label muted size={12} lines={1}>
                      {b.name}
                    </Label>
                  </View>
                  <Action small outline icon={Columns2} title="Compare" onPress={() => compare([a, b])} />
                </View>
              ))}
            </View>
          ))}
          {Math.max(copies.length, bursts.length) > limit && (
            <Action small plain icon={ChevronDown} title="More matches" onPress={() => more(limit + 10)} />
          )}
        </View>
      </SettingsGroup>
      {pair && <Compare files={pair} close={() => compare(undefined)} />}
    </>
  );
}
