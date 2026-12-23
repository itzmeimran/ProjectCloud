import React from "react";
import { StyleSheet, View } from "react-native";
import { ArchiveRestore, Clock3, Square, SquareCheck, Trash2 } from "lucide-react-native";
import { FileIcon } from "../library/FileIcon";
import { FileCard } from "../library/FileCard";
import type { Entry } from "../library/model";
import { Action, ButtonSurface, Label, layout, useColors } from "../ui";
import { trashRetention } from "./trashRetention";

export function TrashActions({ name, restore, remove }: {
  name: string;
  restore: () => void;
  remove: () => void;
}) {
  return (
    <View style={styles.actions}>
      <Action plain iconOnly icon={ArchiveRestore} title={"Restore " + name} onPress={restore} />
      <Action plain iconOnly danger icon={Trash2} title={"Remove " + name + " from Trash"} onPress={remove} />
    </View>
  );
}

export function TrashFileCard({ file, now, selecting, checked, toggle, open, restore, remove }: {
  file: Entry;
  now: number;
  selecting: boolean;
  checked: boolean;
  toggle: () => void;
  open: () => void;
  restore: () => void;
  remove: () => void;
}) {
  const c = useColors();
  const { label, urgent } = trashRetention(file, now);
  const Check = checked ? SquareCheck : Square;
  const color = urgent ? c.danger : c.muted;
  return (
    <FileCard selected={checked}>
      <ButtonSurface
        accessibilityRole="button"
        accessibilityLabel={[file.name, label].join(", ")}
        accessibilityState={{ disabled: file.deletionPending, selected: selecting ? checked : undefined }}
        disabled={file.deletionPending}
        onPress={selecting ? toggle : open}
        onLongPress={toggle}
        style={styles.body}
      >
        <FileIcon file={file} size={40} />
        <View style={styles.details}>
          <Label size={14} strong lines={1}>{file.name}</Label>
          <View style={styles.time}>
            <Clock3 size={13} color={color} />
            <Label size={12} muted={!urgent} strong={urgent}>{label}</Label>
          </View>
        </View>
        {selecting && !file.deletionPending && <Check size={21} color={checked ? c.accent : c.muted} />}
      </ButtonSurface>
      {!selecting && !file.deletionPending && <TrashActions name={file.name} restore={restore} remove={remove} />}
    </FileCard>
  );
}

const styles = StyleSheet.create({
  body: { ...layout.row, flex: 1, paddingVertical: 14, paddingLeft: 12, paddingRight: 6, gap: 10 },
  details: { flex: 1, gap: 5 },
  time: { ...layout.row, gap: 5 },
  actions: { ...layout.row, gap: 0 },
});
