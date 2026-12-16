import { StorageRain, gridStep } from "./StorageRain";
import { ServerStack } from "../Artwork";
import React from "react";
import { Image, Pressable, Text, View } from "react-native";
import {
  ArrowRight,
  Upload,
  Folder,
  FileText,
  FolderPlus,
  HardDrive,
  Image as PhotoIcon,
  ScanLine,
  Search,
} from "lucide-react-native";
import { LinearGradient } from "expo-linear-gradient";
import { fonts, Label, layout, useColors } from "../ui";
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
    name = useWorkspace((s) => s.name);
  const h = new Date().getHours();
  function section(title: string, action?: () => void) {
    return (
      <View
        style={[layout.row, { marginTop: action ? 11 : 12, minHeight: 26 }]}
      >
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
            <Text
              style={{ color: c.accent, fontFamily: fonts.bold, fontSize: 12 }}
            >
              View all
            </Text>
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
          <Label strong size={14} lines={1}>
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
    { title: "Upload", mode: "add", icon: Upload },
    { title: "New folder", mode: "folder", icon: FolderPlus },
    { title: "Scan", mode: "scan", icon: ScanLine },
    { title: "Add photos", mode: "gallery", icon: PhotoIcon },
  ] as const;
  return (
    <View style={{ gap: 12, paddingTop: 4 }}>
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
            minHeight: 45,
            marginTop: 4,
            paddingVertical: 11,
            paddingHorizontal: 14,
            borderRadius: 12,
            borderColor: c.line,
            borderWidth: 1,
            backgroundColor: c.card,
          },
        ]}
      >
        <Search size={19} color={c.muted} />
        <Label size={13} muted>
          Search files and folders
        </Label>
      </Pressable>
      <StorageCard storage={storage} />
      {section("Quick actions")}
      <View style={{ flexDirection: "row", gap: 6 }}>
        {quick.map(({ title, mode, icon: Icon }) => (
          <Pressable
            key={mode}
            accessibilityRole="button"
            onPress={() => add(mode)}
            style={{ flex: 1, alignItems: "center", gap: 7 }}
          >
            <View
              style={{
                width: 48,
                height: 46,
                alignItems: "center",
                justifyContent: "center",
                borderRadius: 14,
                borderWidth: 1,
                borderColor: mode === "add" ? c.tint : c.line,
                backgroundColor: mode === "add" ? c.tint : c.card,
              }}
            >
              <Icon
                size={20}
                strokeWidth={1.7}
                color={mode === "add" ? c.accent : c.muted}
              />
            </View>
            <Label strong size={11}>
              {title}
            </Label>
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
            <View
              style={{
                width: "100%",
                aspectRatio: 1.5,
                backgroundColor: c.tint,
              }}
            >
              {f.kind === "image" && (!f.owner || f.uri) && (
                <Image
                  source={picture(f)}
                  style={{ width: "100%", height: "100%" }}
                />
              )}
            </View>
            <View style={{ padding: 10 }}>
              <Label strong size={14} lines={1}>
                {f.name}
              </Label>
              <Label muted size={12}>
                {f.kind === "image" ? "Photo · " : ""}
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
        .sort((a,b)=>(b.created??b.modified)-(a.created??a.modified))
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

export function StorageCard({
  storage,
  label = "Manage",
}: {
  storage: () => void;
  label?: string;
}) {
  const used = useWorkspace(s => s.consumed) / 1e9;
  const available = useWorkspace(s => s.available) / 1e9;
  const plan = useWorkspace(s => s.plan);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Manage cloud storage"
      style={{ marginTop: 4 }}
      onPress={storage}
    >
      <LinearGradient
        colors={["#3732a3", "#4844bc", "#535bb8"]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={{
          borderRadius: 18,
          paddingHorizontal: 18,
          paddingTop: 18,
          minHeight: 194,
          paddingBottom: 12,
          overflow: "hidden",
          borderWidth: 1,
          borderColor: "#5957ce",
        }}
      >
        <View
          pointerEvents="none"
          style={{
            position: "absolute",
            top: 0,
            bottom: 0,
            right: 0,
            left: 0,
          }}
        >
          {Array.from({ length: 18 }, (_, index) => (
            <View
              key={index}
              style={{
                position: "absolute",
                left: index * gridStep,
                top: 0,
                bottom: 0,
                width: 1,
                backgroundColor: "#ffffff11",
              }}
            />
          ))}
          {Array.from({ length: 10 }, (_, index) => (
            <View
              key={index}
              style={{
                position: "absolute",
                top: index * gridStep,
                left: 0,
                right: 0,
                height: 1,
                backgroundColor: "#ffffff11",
              }}
            />
          ))}
          <LinearGradient
            colors={["#3732a3", "#3732a300"]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={{ flex: 1 }}
          />
          <StorageRain />
        </View>
        <View style={[layout.row, { gap: 6 }]}>
          <HardDrive size={15} color="white" strokeWidth={1.7} />
          <Text
            style={{
              color: "white",
              fontFamily: fonts.heading,
              fontSize: 10,
              letterSpacing: 1.5,
            }}
          >
            CLOUD STORAGE
          </Text>
        </View>
        <View style={{ position: "absolute", top: 9, right: 19 }}>
          <ServerStack />
        </View>
        <Text
          style={{
            fontFamily: fonts.heading,
            color: "white",
            fontSize: 35,
            letterSpacing: -1.7,
            lineHeight: 42,
            marginTop: 10,
          }}
        >
          {used.toFixed(1)}{" "}
          <Text style={{ fontSize: 17, letterSpacing: -0.5 }}>GB</Text>
        </Text>
        <Text
          style={{ color: "#f1f4ff", fontFamily: fonts.body, fontSize: 12 }}
        >
          used of {plan} GB
        </Text>
        <View
          style={{
            height: 6,
            borderRadius: 8,
            backgroundColor: "#ffffff44",
            marginTop: 17,
            marginBottom: 12,
          }}
        >
          <View
            style={{
              height: 6,
              width: `${Math.min(100, plan ? (used / plan) * 100 : 0)}%`,
              backgroundColor: "#bbd9ff",
              borderRadius: 8,
            }}
          />
        </View>
        <View style={[layout.row, { minHeight: 34, gap: 4 }]}>
          <Text
            style={{
              fontFamily: fonts.medium,
              color: "white",
              fontSize: 11,
              flex: 1,
            }}
          >
            {available.toFixed(1)} GB available
          </Text>
          <Text
            style={{ fontFamily: fonts.bold, fontSize: 11, color: "white" }}
          >
            {label}
          </Text>
          <ArrowRight size={14} color="white" />
        </View>
      </LinearGradient>
    </Pressable>
  );
}
