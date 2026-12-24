import React, { useState } from "react";
import { PanResponder, View } from "react-native";
import { Folder, Briefcase, Camera, Music, Star, GripVertical, Palette, Check } from "lucide-react-native";
import { notify, report } from "../feedback";
import { manage } from "../services/library";
import { personalize, useWorkspace } from "../services/workspace";
import { MenuItem, ButtonSurface, layout, Label, useColors, tapFeedback } from "../ui";
import type { Entry, Change } from "./model";

export async function reversible(command: Change, files: Entry[]) {
  const owner = useWorkspace.getState().mediaAccount;
  await manage(command, files);
  if (!owner || owner !== useWorkspace.getState().mediaAccount) return;
  if (command.type === "trash")
    notify("Moved to Trash", () => manage({ type: "restore", ids: command.ids }, files), owner);
  if (command.type === "move" && files.length === command.ids.length) {
    notify(
      "Moved to folder",
      async () => {
        for (const parent of new Set(files.map((f) => f.parent))) {
          if (useWorkspace.getState().mediaAccount !== owner) return;
          const group = files.filter((f) => f.parent === parent);
          await manage({ type: "move", ids: group.map((f) => f.id), parent }, group);
        }
      },
      owner,
    );
  }
}
export const folderIcons = [Folder, Briefcase, Camera, Music, Star];
export function FolderStyle({ file }: { file: Entry }) {
  const [open, show] = useState(false);
  const value = useWorkspace((s) => s.personal.styles?.[file.id]) ?? { icon: 0, color: "#3879db" };
  const save = (patch: Partial<typeof value>) =>
    personalize((p) => ({ ...p, styles: { ...p.styles, [file.id]: { ...value, ...patch } } })).catch(report);
  return (
    <View style={{ gap: 8 }}>
      <MenuItem expanded={open} icon={Palette} title="Folder appearance" onPress={() => show(!open)} />
      {open && (
        <>
          <View style={layout.row}>
            {folderIcons.map((Icon, i) => (
              <ButtonSurface
                key={i}
                accessibilityLabel={["Folder", "Work", "Camera", "Music", "Star"][i]}
                accessibilityState={{ selected: i === value.icon }}
                style={{ padding: 8 }}
                onPress={() => save({ icon: i })}
              >
                <Icon color={value.color} size={23} fill={value.icon === i ? value.color + "33" : "transparent"} />
              </ButtonSurface>
            ))}
          </View>
          <View style={layout.row}>
            {["#3879db", "#18815a", "#8557bf", "#c24d53", "#c47914"].map((color, i) => (
              <ButtonSurface
                key={color}
                accessibilityLabel={["Blue", "Green", "Violet", "Red", "Gold"][i]}
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 17,
                  backgroundColor: color,
                  alignItems: "center",
                  justifyContent: "center",
                }}
                onPress={() => save({ color })}
              >
                {color === value.color && <Check size={16} color="white" />}
              </ButtonSurface>
            ))}
          </View>
        </>
      )}
    </View>
  );
}
type Rect = { x: number; y: number; w: number; h: number; file: Entry };
export function useFileDrop(done: () => void) {
  const [nodes] = useState(() => new Map<string, { node: React.ElementRef<typeof View>; file: Entry }>());
  const [target, set] = useState("");
  const [dragging, drag] = useState(false);
  const c = useColors();
  function row(file: Entry, selected: boolean, child: React.ReactNode) {
    if (file.kind === "folder")
      return (
        <View
          collapsable={false}
          ref={(node) => {
            if (node) nodes.set(file.id, { node, file });
            else nodes.delete(file.id);
          }}
          style={{ borderRadius: 18, borderWidth: 2, borderColor: target === file.id ? c.accent : "transparent" }}
        >
          {child}
        </View>
      );
    if (!selected) return child;
    return (
      <View style={[layout.row, { gap: 2 }]}>
        <DragGrip
          file={file}
          nodes={nodes}
          start={() => {
            tapFeedback();
            drag(true);
          }}
          hover={set}
          end={(folder) => {
            set("");
            drag(false);
            if (folder)
              reversible({ type: "move", ids: [file.id], parent: folder.id }, [file])
                .then(done)
                .catch(report);
          }}
        />
        <View style={{ flex: 1 }}>{child}</View>
      </View>
    );
  }
  return { row, dragging };
}
function DragGrip({
  file,
  nodes,
  start,
  hover,
  end,
}: {
  file: Entry;
  nodes: Map<string, { node: React.ElementRef<typeof View>; file: Entry }>;
  start: () => void;
  hover: (id: string) => void;
  end: (f?: Entry) => void;
}) {
  const c = useColors();
  const [rects] = useState(() => new Map<string, Rect>());
  const hit = (x: number, y: number) =>
    Array.from(rects.values()).find((r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h)?.file;
  const pan = PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onPanResponderGrant: () => {
      start();
      rects.clear();
      nodes.forEach(({ node, file: f }) =>
        node.measure((_x, _y, w, h, x, y) => {
          if (w && h) rects.set(f.id, { x, y, w, h, file: f });
        }),
      );
    },
    onPanResponderMove: (_, g) => hover(hit(g.moveX, g.moveY)?.id ?? ""),
    onPanResponderRelease: (event, g) =>
      end(Math.hypot(g.dx, g.dy) > 12 ? hit(event.nativeEvent.pageX, event.nativeEvent.pageY) : undefined),
    onPanResponderTerminate: () => end(),
    onPanResponderTerminationRequest: () => false,
  });
  return (
    <View
      accessibilityLabel={"Drag " + file.name + " onto a folder"}
      style={{ padding: 7, gap: 2 }}
      {...pan.panHandlers}
    >
      <GripVertical color={c.accent} />
      <Label muted size={10}>
        Drag
      </Label>
    </View>
  );
}
