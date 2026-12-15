import React from "react";
import { Image, Pressable, Text, View } from "react-native";
import {
  ArrowRight,
  CloudUpload,
  Folder,
  FileText,
  FolderPlus,
  HardDrive,
  Images,
  ScanLine,
  Search,
} from "lucide-react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Label, layout, useColors } from "../ui";
import { Entry, formatSize, Kind } from "./model";
import { useWorkspace } from "../services/workspace";
import { picture } from "./media";
export type AddMode = "add" | "folder" | "gallery" | "scan";
interface Props {
  files: Entry[];
  open: (f: Entry) => void;
  add: (m: AddMode) => void;
  search: () => void;
  storage: () => void;
  recent: () => void;
  favorites: () => void;
  category: (k: Kind) => void;
  plans: () => void;
  uploads: () => void;
}
export function Home({
  files,
  open,
  add,
  search,
  storage,
  recent,
  favorites,
  category,
  plans,
  uploads,
}: Props) {
  const c = useColors(),
    name = useWorkspace((s) => s.name),
    all = useWorkspace((s) => s.files),
    plan = useWorkspace((s) => s.plan);
  const used = all.reduce((s, f) => s + f.size, 0) / 1e9;
  const h = new Date().getHours();
  function section(title: string, action?: () => void) {
    return (
      <View style={layout.row}>
        <View style={{ flex: 1 }}>
          <Label strong size={18}>
            {title}
          </Label>
        </View>
        {action && (
          <Pressable
            accessibilityRole="button"
            onPress={action}
            style={{ minHeight: 44, justifyContent: "center" }}
          >
            <Text style={{ color: c.accent, fontWeight: "700" }}>View all</Text>
          </Pressable>
        )}
      </View>
    );
  }
  function row(f: Entry) {
    return (
      <Pressable
        key={f.id}
        accessibilityRole="button"
        onPress={() => open(f)}
        style={[
          layout.row,
          {
            padding: 12,
            backgroundColor: c.card,
            borderColor: c.line,
            borderWidth: 1,
            borderRadius: 12,
          },
        ]}
      >
        {f.kind === "folder" ? (
          <Folder size={21} color={c.accent} />
        ) : (
          <FileText size={21} color={c.accent} />
        )}
        <View style={{ flex: 1 }}>
          <Label strong lines={1}>
            {f.name}
          </Label>
          <Label size={12} muted>
            {f.kind === "folder" ? "Folder" : formatSize(f.size)}
          </Label>
        </View>
      </Pressable>
    );
  }
  const recently = files
    .filter((f) => f.accessed)
    .sort((a, b) => (b.accessed ?? 0) - (a.accessed ?? 0));
  const quick = [
    { title: "Upload", mode: "add", icon: CloudUpload },
    { title: "New folder", mode: "folder", icon: FolderPlus },
    { title: "Scan", mode: "scan", icon: ScanLine },
    { title: "Add photos", mode: "gallery", icon: Images },
  ] as const;
  return (
    <View style={{ gap: 12 }}>
      <Label strong size={28}>
        {h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening"},{" "}
        {name.split(" ")[0]}.
      </Label>
      <Pressable
        accessibilityRole="button"
        onPress={search}
        style={[
          layout.row,
          {
            padding: 13,
            borderRadius: 12,
            borderColor: c.line,
            borderWidth: 1,
            backgroundColor: c.card,
          },
        ]}
      >
        <Search size={19} color={c.muted} />
        <Label muted>Search files and folders</Label>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Manage cloud storage"
        onPress={storage}
      >
        <LinearGradient
          colors={["#3732a3", "#4844bc", "#535bb8"]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={{ borderRadius: 19, padding: 18, gap: 6 }}
        >
          <Text
            style={{
              color: "white",
              fontSize: 11,
              fontWeight: "800",
              letterSpacing: 1.5,
            }}
          >
            CLOUD STORAGE
          </Text>
          <View style={[layout.row, { justifyContent: "space-between" }]}>
            <Text style={{ color: "white", fontSize: 38, fontWeight: "800" }}>
              {used.toFixed(1)} <Text style={{ fontSize: 17 }}>GB</Text>
            </Text>
            <HardDrive color="#C9E1FF" size={56} strokeWidth={1.3} />
          </View>
          <Text style={{ color: "white" }}>used of {plan} GB</Text>
          <View
            style={{
              height: 6,
              borderRadius: 4,
              backgroundColor: "#7473ce",
              marginVertical: 4,
            }}
          >
            <View
              style={{
                height: 6,
                width: `${Math.min(100, (used / plan) * 100)}%`,
                backgroundColor: "#8FDAFF",
                borderRadius: 4,
              }}
            />
          </View>
          <View style={layout.row}>
            <Text style={{ color: "white", flex: 1 }}>
              {(plan - used).toFixed(1)} GB available
            </Text>
            <Text style={{ color: "white", fontWeight: "700" }}>Manage</Text>
            <ArrowRight size={14} color="white" />
          </View>
        </LinearGradient>
      </Pressable>
      {section("Quick actions")}
      <View style={{ flexDirection: "row", gap: 6 }}>
        {quick.map(({ title, mode, icon: Icon }) => (
          <Pressable
            key={mode}
            accessibilityRole="button"
            onPress={() => add(mode)}
            style={{ flex: 1, alignItems: "center", gap: 5 }}
          >
            <View
              style={{
                padding: 12,
                borderRadius: 15,
                borderWidth: 1,
                borderColor: c.line,
                backgroundColor: c.card,
              }}
            >
              <Icon size={20} color={c.muted} />
            </View>
            <Label size={12}>{title}</Label>
          </Pressable>
        ))}
      </View>
      {section("Recently opened", recent)}
      <View style={{ flexDirection: "row", gap: 10 }}>
        {recently.slice(0, 2).map((f) => (
          <Pressable
            key={f.id}
            accessibilityRole="button"
            onPress={() => open(f)}
            style={{
              flex: 1,
              borderRadius: 14,
              borderWidth: 1,
              borderColor: c.line,
              overflow: "hidden",
              backgroundColor: c.card,
            }}
          >
            {f.kind === "image" ? (
              <Image
                source={picture(f)}
                style={{ width: "100%", height: 85 }}
              />
            ) : (
              <View style={{ height: 85, backgroundColor: c.tint }} />
            )}
            <View style={{ padding: 10 }}>
              <Label strong lines={1}>
                {f.name}
              </Label>
              <Label muted size={12}>
                {formatSize(f.size)}
              </Label>
            </View>
          </Pressable>
        ))}
      </View>
      {section("Favorites", favorites)}
      {files
        .filter((f) => f.favorite)
        .slice(0, 3)
        .map(row)}
      {section("Browse by category")}
      <View style={[layout.row, { flexWrap: "wrap" }]}>
        {(
          [
            ["Photos", "image"],
            ["Videos", "video"],
            ["Documents", "document"],
            ["Audio", "audio"],
            ["Others", "other"],
          ] as const
        ).map(([t, k]) => (
          <Pressable
            key={k}
            accessibilityRole="button"
            onPress={() => category(k)}
            style={{ padding: 12, backgroundColor: c.card, borderRadius: 12 }}
          >
            <Label>{t}</Label>
          </Pressable>
        ))}
      </View>
      {section("Recent uploads", uploads)}
      {files
        .filter((f) => f.kind !== "folder")
        .sort((a, b) => b.modified - a.modified)
        .slice(0, 2)
        .map(row)}
      <Pressable
        accessibilityRole="button"
        onPress={plans}
        style={[layout.card, { backgroundColor: c.card }]}
      >
        <Label strong>More room for your files</Label>
        <Label muted>Compare storage plans →</Label>
      </Pressable>
    </View>
  );
}
