import React, { useState } from "react";
import { View, Pressable, Text } from "react-native";
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CalendarDays,
  type LucideIcon,
} from "lucide-react-native";
import { Label, Sheet, Field, Action, layout, useColors, fonts } from "../ui";
import type { Entry, Kind } from "./model";

export const modes = [
  "Compact list",
  "Detailed list",
  "Small grid",
  "Medium grid",
  "Large grid",
  "Single preview",
  "Masonry",
] as const;
export type Mode = (typeof modes)[number];
export const sorts = ["Name", "Name descending", "Size", "Modified", "Created", "Oldest", "Accessed", "Type"] as const;
export const groups = ["Day", "Month", "Year"] as const;
export function Tool({
  title,
  icon: Icon,
  onPress,
  tab = false,
  active = false,
  link = false,
}: {
  title: string;
  icon?: LucideIcon;
  onPress: () => void;
  tab?: boolean;
  active?: boolean;
  link?: boolean;
}) {
  const c = useColors(),
    color = active || link ? c.accent : c.muted;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={[
        layout.row,
        {
          gap: 5,
          minHeight: 44,
          paddingHorizontal: tab ? 12 : 7,
          borderRadius: 12,
          backgroundColor: active ? c.tint : "transparent",
        },
      ]}
    >
      {Icon && <Icon color={color} size={16} />}
      <Text style={{ fontSize: 12, fontFamily: fonts.bold, color }}>
        {title}
      </Text>
    </Pressable>
  );
}
export function Options({
  items,
  selected,
  choose,
  photo = false,
}: {
  items: readonly string[];
  selected: string;
  choose: (s: string) => void;
  photo?: boolean;
}) {
  const c = useColors();
  return (
    <View>
      {items.map((m) => (
        <Pressable
          key={m}
          accessibilityRole="radio"
          accessibilityState={{ checked: m === selected }}
          onPress={() => choose(m)}
          style={[
            layout.row,
            {
              minHeight: 44,
              paddingHorizontal: 12,
              borderRadius: 8,
              backgroundColor: m === selected ? c.tint : "transparent",
            },
          ]}
        >
          <Text
            style={{
              fontSize: 14,
              fontFamily: m === selected ? fonts.bold : fonts.medium,
              color: m === selected ? c.accent : c.ink,
              flex: 1,
            }}
          >
            {photo && m === "Compact list" ? "Compact thumbnails" : m}
          </Text>
          {m === selected && <Check size={17} color={c.accent} />}
        </Pressable>
      ))}
    </View>
  );
}
export function SizeSlider({
  mode,
  choose,
}: {
  mode: Mode;
  choose: (m: Mode) => void;
}) {
  const [width, measure] = useState(1),
    [drag, set] = useState<number>();
  const c = useColors(),
    index = modes.indexOf(mode),
    value = drag ?? (index >= 2 && index <= 5 ? index - 2 : 2);
  const at = (x: number) =>
    Math.min(3, Math.max(0, Math.round((3 * x) / width)));
  return (
    <View style={{ marginTop: 10, marginBottom: 12 }}>
      <Label strong size={12}>
        Thumbnail size
      </Label>
      <View
        accessibilityLabel="Thumbnail size"
        accessibilityRole="adjustable"
        accessibilityValue={{
          min: 1,
          max: 4,
          now: value + 1,
          text: modes[value + 2],
        }}
        accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
        onAccessibilityAction={(e) =>
          choose(
            modes[
              2 +
                Math.min(
                  3,
                  Math.max(
                    0,
                    value + (e.nativeEvent.actionName === "increment" ? 1 : -1),
                  ),
                )
            ],
          )
        }
        onLayout={(e) => measure(e.nativeEvent.layout.width)}
        onStartShouldSetResponder={() => true}
        onResponderGrant={(e) => set(at(e.nativeEvent.locationX))}
        onResponderMove={(e) => set(at(e.nativeEvent.locationX))}
        onResponderRelease={(e) =>
          choose(modes[at(e.nativeEvent.locationX) + 2])
        }
        onResponderTerminate={() => set(undefined)}
        style={{ height: 54, justifyContent: "center", marginHorizontal: 7 }}
      >
        <View
          pointerEvents="none"
          style={{ backgroundColor: c.line, height: 7, borderRadius: 6 }}
        >
          <View
            style={{
              width: ((value / 3) * 100 + "%") as `${number}%`,
              height: 7,
              backgroundColor: "#087cff",
              borderRadius: 6,
            }}
          />
          <View
            style={{
              position: "absolute",
              left: (width * value) / 3 - 8,
              top: -4,
              width: 16,
              height: 16,
              borderRadius: 8,
              backgroundColor: "#087cff",
            }}
          />
        </View>
      </View>
    </View>
  );
}
export function Choice({
  title,
  options,
  value,
  change,
}: {
  title: string;
  options: { id: string; label: string }[];
  value: string;
  change: (s: string) => void;
}) {
  const [open, set] = useState(false),
    c = useColors();
  return (
    <View style={{ gap: 6 }}>
      <Label size={12} strong>
        {title}
      </Label>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={title}
        accessibilityState={{ expanded: open }}
        style={[
          layout.row,
          {
            borderWidth: 1,
            borderColor: open ? c.accent : c.line,
            borderRadius: 10,
            paddingHorizontal: 12,
            minHeight: 44,
          },
        ]}
        onPress={() => set(!open)}
      >
        <View style={{ flex: 1 }}>
          <Label strong lines={1}>
            {options.find((o) => o.id === value)?.label ?? options[0]?.label}
          </Label>
        </View>
        <ChevronDown color={c.ink} size={17} />
      </Pressable>
      {open &&
        options.map((o) => (
          <Pressable
            key={o.id}
            accessibilityRole="radio"
            accessibilityState={{ checked: o.id === value }}
            style={[
              layout.row,
              {
                minHeight: 44,
                paddingHorizontal: 12,
                backgroundColor: value === o.id ? c.tint : c.card,
                borderRadius: 8,
              },
            ]}
            onPress={() => {
              change(o.id);
              set(false);
            }}
          >
            <View style={{ flex: 1 }}>
              <Label size={14}>{o.label}</Label>
            </View>
            {value === o.id && <Check size={16} color={c.accent} />}
          </Pressable>
        ))}
    </View>
  );
}
export type Criteria = {
  kind: Kind | "All";
  range: number;
  from?: number;
  to?: number;
  min: string;
  location: string;
};
export const empty: Criteria = { kind: "All", range: 0, min: "", location: "" };
export function tomorrow(value: number) {
  const d = new Date(value);
  return d.setDate(d.getDate() + 1);
}
function Calendar({
  value,
  choose,
}: {
  value?: number;
  choose: (v?: number) => void;
}) {
  const c = useColors(),
    [date, set] = useState(new Date(value ?? Date.now())),
    y = date.getFullYear(),
    m = date.getMonth(),
    today = new Date().setHours(0, 0, 0, 0),
    offset = new Date(y, m, 1).getDay(),
    end = new Date(y, m + 1, 0).getDate();
  return (
    <View
      style={{
        padding: 8,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: c.line,
        gap: 5,
        backgroundColor: c.card,
      }}
    >
      <View style={[layout.row, { justifyContent: "space-between" }]}>
        <Action
          small
          plain
          icon={ChevronLeft}
          title="Previous month"
          onPress={() => set(new Date(y, m - 1, 1))}
        />
        <Label strong>
          {date.toLocaleDateString("en-US", { month: "long", year: "numeric" })}
        </Label>
        <Action
          small
          plain
          icon={ChevronRight}
          title="Next month"
          onPress={() => set(new Date(y, m + 1, 1))}
        />
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
        {"SMTWTFS".split("").map((x, index) => (
          <View key={index} style={{ width: "14.28%", height: 26 }}>
            <Label center muted strong size={11}>
              {x}
            </Label>
          </View>
        ))}
        {Array.from({ length: offset + end }, (_, i) => {
          const day = i - offset + 1,
            t = new Date(y, m, day).getTime();
          return (
            <Pressable
              key={i}
              accessibilityRole="button"
              accessibilityState={{ selected: t === value }}
              disabled={day < 1}
              onPress={() => choose(t)}
              style={{
                width: "14.28%",
                height: 46,
                justifyContent: "center",
                borderRadius: 12,
                backgroundColor: t === value ? c.tint : "transparent",
              }}
            >
              <Label center strong={value === t} size={14}>
                {day > 0 ? day : ""}
              </Label>
              {day > 0 && t === today && (
                <View
                  style={{
                    position: "absolute",
                    bottom: 5,
                    alignSelf: "center",
                    width: 4,
                    height: 4,
                    borderRadius: 2,
                    backgroundColor: c.ink,
                  }}
                />
              )}
            </Pressable>
          );
        })}
      </View>
      <View
        style={[
          layout.row,
          {
            justifyContent: "space-between",
            borderTopWidth: 1,
            borderColor: c.line,
          },
        ]}
      >
        <Tool link title="Clear" onPress={() => choose()} />
        <Tool
          link
          title="Today"
          onPress={() => choose(new Date().setHours(0, 0, 0, 0))}
        />
      </View>
    </View>
  );
}
export function FilterSheet({
  value,
  apply,
  close,
  files,
}: {
  value: Criteria;
  apply: (v: Criteria) => void;
  close: () => void;
  files: Entry[];
}) {
  const [draft, set] = useState(value),
    [date, pick] = useState<"from" | "to" | null>(null);
  const invalid =
    draft.from != null && draft.to != null && draft.to < draft.from;
  const badSize = !Number.isFinite(Number(draft.min)) || Number(draft.min) < 0;
  const c = useColors();
  return (
    <Sheet title="Filter files" close={close} dense>
      <View style={{ gap: 11, paddingTop: 8 }}>
        <Choice
          title="File type"
          options={[
            "All",
            "folder",
            "image",
            "video",
            "audio",
            "document",
            "other",
          ].map((id) => ({
            id,
            label:
              id === "All"
                ? "All types"
                : id === "image"
                  ? "Photo"
                  : id[0].toUpperCase() + id.slice(1),
          }))}
          value={draft.kind}
          change={(kind) => set({ ...draft, kind: kind as Criteria["kind"] })}
        />
        <Choice
          title="Modified"
          options={[0, 7, 30].map((n) => ({
            id: String(n),
            label: n ? "Last " + n + " days" : "Any time",
          }))}
          value={String(draft.range)}
          change={(range) => set({ ...draft, range: Number(range) })}
        />
        {(["from", "to"] as const).map((key) => {
          const title = key === "from" ? "From date" : "Through date";
          return (
            <View key={key} style={{ gap: 6 }}>
              <Label strong size={12}>
                {title}
              </Label>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={title}
                accessibilityState={{ expanded: date === key }}
                onPress={() => pick(date === key ? null : key)}
                style={[
                  layout.row,
                  {
                    backgroundColor: c.bg,
                    borderColor: date === key ? c.accent : c.line,
                    borderRadius: 10,
                    borderWidth: 1,
                    minHeight: 44,
                    justifyContent: "space-between",
                    paddingHorizontal: 12,
                  },
                ]}
              >
                <Label muted={draft[key] == null}>
                  {draft[key] == null
                    ? "Select date"
                    : new Date(draft[key]).toLocaleDateString()}
                </Label>
                <CalendarDays color={c.muted} size={17} />
              </Pressable>
              {date === key && (
                <Calendar
                  value={draft[key]}
                  choose={(v) => {
                    set({ ...draft, [key]: v });
                    pick(null);
                  }}
                />
              )}
            </View>
          );
        })}
        {invalid && <Label>End date must follow the start date.</Label>}
        <Field
          hint="Minimum size (MB)"
          value={draft.min}
          onChangeText={(min) => set({ ...draft, min })}
        />
        {badSize && <Label>Enter a non-negative number.</Label>}
        <Choice
          title="Location"
          options={[
            { id: "", label: "Any location" },
            ...files
              .filter((f) => f.kind === "folder")
              .map((f) => ({ id: f.id, label: f.name })),
          ]}
          value={draft.location}
          change={(location) => set({ ...draft, location })}
        />
        <Tool title="Clear filters" link onPress={() => apply(empty)} />
        <Action
          primary
          disabled={invalid || badSize}
          title="Apply filters"
          onPress={() => apply(draft)}
        />
      </View>
    </Sheet>
  );
}
