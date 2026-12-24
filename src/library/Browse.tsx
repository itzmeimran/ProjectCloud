import React, { useState } from "react";
import { formatDate } from "../dates";
import { View, Text } from "react-native";
import {
  X, FilterX, ListFilter,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CalendarDays,
  type LucideIcon,
} from "lucide-react-native";
import { ButtonSurface, Label, Sheet, Field, Action, layout, useColors, fonts, typeSize } from "../ui";
import type { Entry, Kind } from "./model";

export type { Mode } from "./browseLayouts";
export const sorts = ["Name", "Name descending", "Size", "Modified", "Created", "Oldest", "Accessed", "Type"] as const;
export const photoSorts = ["Date taken (newest)", "Date taken (oldest)", "Largest first", "Smallest first", "Name A to Z", "Name Z to A"] as const;
export const groups = ["Day", "Month", "Year"] as const;
export function Tool({
  title,
  icon: Icon,
  onPress,
  tab = false,
  active = false,
}: {
  title: string;
  icon: LucideIcon;
  onPress: () => void;
  tab?: boolean;
  active?: boolean;
}) {
  return (
    <Action small plain={!active} icon={Icon} title={title} onPress={onPress}
      accessibilityRole={tab ? "tab" : "button"} selected={tab ? active : undefined} style={{ paddingHorizontal: tab ? 12 : 7 }} />
  );
}
export function Options({
  items,
  selected,
  choose,
}: {
  items: readonly string[];
  selected: string;
  choose: (s: string) => void;
}) {
  const c = useColors();
  return (
    <View>
      {items.map((m) => (
        <ButtonSurface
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
              fontSize: typeSize(14),
              fontFamily: m === selected ? fonts.bold : fonts.medium,
              color: m === selected ? c.accent : c.ink,
              flex: 1,
            }}
          >
            {m}
          </Text>
          {m === selected && <Check size={17} color={c.accent} />}
        </ButtonSurface>
      ))}
    </View>
  );
}
export function Choice({
  selectedLabel,
  title,
  options,
  value,
  change,
}: {
  selectedLabel?: string;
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
      <ButtonSurface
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
            {selectedLabel ?? options.find((o) => o.id === value)?.label ?? options[0]?.label}
          </Label>
        </View>
        <ChevronDown color={c.ink} size={17} />
      </ButtonSurface>
      {open &&
        options.map((o) => (
          <ButtonSurface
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
          </ButtonSurface>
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
export function Calendar({
  value,
  choose,
  minimum,
}: {
  value?: number;
  choose: (v?: number) => void;
  minimum?: number;
}) {
  const c = useColors(),
    [date, set] = useState(() => new Date(Math.max(value ?? Date.now(), minimum ?? -Infinity))),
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
          iconOnly
          plain
          icon={ChevronLeft}
          title="Previous month"
          disabled={minimum !== undefined && new Date(y, m, 1).getTime() <= minimum}
          onPress={() => set(new Date(y, m - 1, 1))}
        />
        <Label strong>
          {date.toLocaleDateString("en-US", { month: "long", year: "numeric" })}
        </Label>
        <Action
          iconOnly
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
            t = new Date(y, m, day).getTime(),
            disabled = day < 1 || (minimum !== undefined && t < minimum);
          if (day < 1) return <View key={i} style={{ width: "14.28%", height: 46 }} />;
          return (
            <ButtonSurface
              key={i}
              accessibilityRole="button"
              accessibilityLabel={formatDate(t)}
              accessibilityState={{ selected: t === value, disabled }}
              disabled={disabled}
              onPress={() => choose(t)}
              style={{
                width: "14.28%",
                height: 46,
                opacity: disabled ? 0.35 : 1,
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
            </ButtonSurface>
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
        <Tool icon={X} title="Clear" onPress={() => choose()} />
        <Tool
          icon={CalendarDays}
          title="Today"
          onPress={() => choose(new Date().setHours(0, 0, 0, 0))}
        />
      </View>
    </View>
  );
}
export function FilterSheet({
  media,
  value,
  apply,
  close,
  files,
}: {
  media?: "all" | "video";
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
    <Sheet title={media ? "Filter photos and videos" : "Filter files"} close={close} dense>
      <View style={{ gap: 11, paddingTop: 8 }}>
        {media !== "video" && <Choice
          title={media ? "Media type" : "File type"}
          options={(media ? ["All", "image", "video"] : [
            "All",
            "folder",
            "image",
            "video",
            "audio",
            "document",
            "other",
          ]).map((id) => ({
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
        />}
        <Choice
          title="Modified"
          options={[0, 7, 30].map((n) => ({
            id: String(n),
            label: n ? "Last " + n + " days" : "Any time",
          }))}
          value={String(draft.range)}
          change={(range) => set({ ...draft, range: Number(range), from: undefined, to: undefined })}
        />
        {(["from", "to"] as const).map((key) => {
          const title = key === "from" ? "From date" : "Through date";
          return (
            <View key={key} style={{ gap: 6 }}>
              <Label strong size={12}>
                {title}
              </Label>
              <ButtonSurface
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
                    : formatDate(draft[key])}
                </Label>
                <CalendarDays color={c.muted} size={17} />
              </ButtonSurface>
              {date === key && (
                <Calendar
                  value={draft[key]}
                  choose={(v) => {
                    set({ ...draft, range: 0, [key]: v });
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
        {!media && <Choice
          title="Location"
          options={[
            { id: "", label: "Any location" },
            ...files
              .filter((f) => f.kind === "folder")
              .map((f) => ({ id: f.id, label: f.name })),
          ]}
          value={draft.location}
          change={(location) => set({ ...draft, location })}
        />}
        <Tool title="Clear filters" icon={FilterX} onPress={() => apply(empty)} />
        <Action
          primary
          disabled={invalid || badSize}
          icon={ListFilter}
          title="Apply filters"
          onPress={() => apply(draft)}
        />
      </View>
    </Sheet>
  );
}
