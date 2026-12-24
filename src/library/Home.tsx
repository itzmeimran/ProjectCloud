import {useReducedMotion} from "../useMotionPreference";
import { Visits, BackupPrompt } from "./Dashboard";
import { FileSkeleton } from "./FileSkeleton";
import React from "react";
import { Animated,Platform,ScrollView, StyleSheet, Text, View } from "react-native";
import { ArrowRight, ArrowUpDown, FolderPlus, Image as PhotoIcon, ScanLine, Search } from "lucide-react-native";
import { StorageCard } from "./StorageCard";
import { ButtonSurface, fonts, typeSize, Label, layout, useColors } from "../ui";
import { Entry, formatSize } from "./model";
import { useWorkspace } from "../services/workspace";
import { FileIcon } from "./FileIcon";
import { LatestUpload } from "./UploadQueue";
import { MediaRow } from "./MediaRow";
import { browseRows } from "./browseLayouts";
import { useLibraryPage,useHomeStorage } from "../services/library";

export type AddMode = "add" | "folder" | "gallery" | "scan";
interface Props {
  loading: boolean;
  focused: boolean;
  resume: Entry[];
  recentFiles: Entry[];
  favoriteFiles: Entry[];
  recentUploads: Entry[];
  open: (f: Entry,neighbors?:Entry[]) => void;
  add: (m: AddMode) => void;
  search: () => void;
  backup: () => void;
  storage: () => void;
  recent: () => void;
  favorites: () => void;
  uploads: () => void;
  transfers: () => void;
}
export function Home({
  loading,
  focused,
  resume,
  recentFiles,
  favoriteFiles,
  recentUploads,
  open,
  add,
  search,
  backup,
  storage,
  recent,
  favorites,
  uploads,
  transfers,
}: Props) {
  const c = useColors(),
    name = useWorkspace((s) => s.name);
  const positions = useWorkspace((s) => s.positions);
  const account = useWorkspace((s) => s.mediaAccount);
  const position = (f: Entry) => positions[JSON.stringify([account, f.id, f.modified])];
  const unfinished = resume.filter((f) => f.kind === "video" && position(f) > 0);
  const summary = useHomeStorage(focused);
  const accountBytes=useWorkspace(s=>s.consumed);
  const quota=useWorkspace(s=>s.plan*1e9);
  const enabled=useWorkspace(s=>!!s.prefs["Automatic backup"]);
  const pending=useWorkspace(s=>s.jobs.some(j=>j.file.backupVersion&&j.status==="Running"));
  const warning=quota>0?[95,90,80].find(n=>accountBytes>=quota*n/100):undefined;
  const photos=useLibraryPage({scope:"photos",ordering:"Created",category:"image"},focused,false,10,true);
  const reduced=useReducedMotion();
  const [intro]=React.useState(()=>new Animated.Value(0));
  React.useEffect(()=>{
    const animation=Animated.timing(intro,{toValue:1,duration:reduced?0:280,useNativeDriver:Platform.OS!=="web"});
    animation.start();return ()=>animation.stop();
  },[intro,reduced]);
  const h = new Date().getHours();
  function section(title: string, action?: () => void) {
    return (
      <View style={[layout.row, styles.sectionHeader]}>
        <View style={{ flex: 1 }}>
          <Label strong size={17}>
            {title}
          </Label>
        </View>
        {action && (
          <ButtonSurface
            accessibilityLabel={"View all " + title.toLowerCase()}
            onPress={action}
            style={styles.manage}
          >
            <Text style={{ color: c.accent, fontFamily: fonts.bold, fontSize: typeSize(12) }}>View all</Text>
            <ArrowRight size={14} color={c.accent} />
          </ButtonSurface>
        )}
      </View>
    );
  }
  function row(f: Entry) {
    return (
      <ButtonSurface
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
        <FileIcon file={f} size={38} />
        <View style={{ flex: 1 }}>
          <Label strong size={14} lines={1}>
            {f.name}
          </Label>
          <Label size={12} muted>
            {f.kind === "folder" ? "Folder" : formatSize(f.size)}
          </Label>
        </View>
      </ButtonSurface>
    );
  }
  function preview(entries: Entry[]) {
    return browseRows(entries.slice(0, 3), 3).map((group) =>
      group.media ? (
        <MediaRow key={group.items[0].id} items={group.items} columns={3} open={open} />
      ) : (
        row(group.items[0])
      ),
    );
  }
  const events = [
    ...recentFiles.filter((f) => f.accessed).map((file) => ({ file, type: "Opened", when: file.accessed! })),
    ...recentUploads.filter((f) => f.created).map((file) => ({ file, type: "Added", when: file.created! })),
  ]
    .sort((a, b) => b.when - a.when)
    .slice(0, 4);
  const quick = [
    { title: "Transfer", mode: "transfer", icon: ArrowUpDown },
    { title: "New folder", mode: "folder", icon: FolderPlus },
    { title: "Scan", mode: "scan", icon: ScanLine },
    { title: "Add photos", mode: "gallery", icon: PhotoIcon },
  ] as const;
  return (
    <Animated.View style={[styles.home,{opacity:intro,transform:[{translateY:intro.interpolate({inputRange:[0,1],outputRange:[6,0]})}]}]}>
      <Label strong size={26}>
        {h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening"}, {name.split(" ")[0]}.
      </Label>
      {warning?<Label strong size={13}>{warning}% storage threshold reached · {formatSize(Math.max(0,quota-accountBytes))} left</Label>:
        enabled&&pending?<Label muted size={13}>Your photos and videos are backing up.</Label>:null}
      <ButtonSurface
        accessibilityRole="button"
        accessibilityLabel="Search files and folders"
        onPress={search}
        style={[layout.row, styles.search, { backgroundColor: c.card, borderColor: c.line }]}
      >
        <Search size={17} color={c.muted} />
        <Label size={13} muted>
          Search files and folders
        </Label>
      </ButtonSurface>
      <StorageCard storage={storage} totals={summary.totals} loading={summary.loading} />
      <BackupPrompt open={backup} />
      <Visits focused={focused} open={open} />
      {section("Quick actions")}
      <View style={styles.quickRow}>
        {quick.map(({ title, mode, icon: Icon }) => (
          <ButtonSurface
            key={mode}
            onPress={mode === "transfer" ? transfers : () => add(mode)}
            style={styles.quickAction}
          >
            <View
              style={[
                styles.tile,
                {
                  backgroundColor: mode === "transfer" ? c.tint : c.card,
                  borderColor: mode === "transfer" ? c.tint : c.line,
                },
              ]}
            >
              <Icon size={20} strokeWidth={1.7} color={mode === "transfer" ? c.accent : c.muted} />
            </View>
            <Label center size={11} strong>
              {title}
            </Label>
          </ButtonSurface>
        ))}
      </View>
      {focused && <LatestUpload open={transfers} />}
      {photos.entries.length>0 && <>
        {section("Recently added photos")}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{gap:8}}>
        {photos.entries.map(f=><View key={f.id} style={{width:106}}>
          <MediaRow mode="Compact thumbnails" columns={1} items={[f]} open={file=>open(file,photos.entries)}/>
        </View>)}
        </ScrollView>
      </>}
      {unfinished.length > 0 && (
        <>
          {section("Continue watching")}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12 }}>
            {unfinished.map((f) => (
              <View key={f.id} style={{ width: 146, gap: 5 }}>
                <MediaRow columns={1} items={[f]} open={open} />
                <Label strong lines={1} size={12}>
                  {f.name}
                </Label>
                <Label muted size={11}>
                  Resume at {Math.floor(position(f) / 60)}:{String(Math.floor(position(f) % 60)).padStart(2, "0")}
                </Label>
              </View>
            ))}
          </ScrollView>
        </>
      )}
      {section("Recent activity", recent)}
      {loading && !events.length ? (
        <FileSkeleton rows={3} />
      ) : events.length ? (
        <View style={{ backgroundColor: c.card, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 6 }}>
          {events.map(({ file, when, type }, index) => (
            <ButtonSurface
              key={type + file.id}
              style={[layout.row, { paddingVertical: 10 }]}
              onPress={() => open(file)}
            >
              <View style={{ width: 12, alignItems: "center" }}>
                {index > 0 && (
                  <View
                    style={{
                      position: "absolute",
                      bottom: 9,
                      width: 1,
                      height: 26,
                      backgroundColor: c.line,
                    }}
                  />
                )}
                <View
                  style={{
                    width: 9,
                    height: 9,
                    borderRadius: 5,
                    backgroundColor: type === "Opened" ? c.accent : c.muted,
                  }}
                />
                {index < events.length - 1 && (
                  <View style={{ position: "absolute", top: 9, width: 1, height: 26, backgroundColor: c.line }} />
                )}
              </View>
              <FileIcon file={file} size={32} />
              <View style={{ flex: 1, gap: 3 }}>
                <Label strong size={13} lines={1}>
                  {file.name}
                </Label>
                <Label muted size={12}>
                  {type} ·{" "}
                  {new Date(when).toLocaleString(undefined, {
                    month: "short",
                    day: "numeric",
                    hour: "numeric",
                    minute: "2-digit",
                  })}
                </Label>
              </View>
              <ArrowRight size={15} color={c.muted} />
            </ButtonSurface>
          ))}
        </View>
      ) : recentFiles.length ? (
        preview(recentFiles)
      ) : (
        <Label muted size={13}>
          Open a file to see your activity here.
        </Label>
      )}
      {favoriteFiles.length > 0 && (
        <>
          {section("Favorites", favorites)}
          {preview(favoriteFiles)}
        </>
      )}
      {section("Recent uploads", uploads)}
      {loading && !recentUploads.length ? <FileSkeleton rows={2} /> : preview(recentUploads)}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  home: { gap: 12, paddingTop: 3 },
  sectionHeader: { marginTop: 12, minHeight: 24 },
  search: { minHeight: 42, paddingHorizontal: 14, borderWidth: 1, borderRadius: 11 },
  quickRow: { flexDirection: "row", gap: 4 },
  quickAction: { flex: 1, alignItems: "center", gap: 6 },
  tile: {
    width: 43,
    height: 43,
    borderRadius: 12,
    borderWidth: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  manage: { minHeight: 30, flexDirection: "row", alignItems: "center", gap: 5 },
});
