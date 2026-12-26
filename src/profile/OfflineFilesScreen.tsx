import { PullReveal } from "../PullReveal";
import { formatDate } from "../dates";
import React, { useEffect, useState } from "react";
import { AppState, FlatList, View } from "react-native";
import { useIsFocused } from "@react-navigation/native";
import { useShallow } from "zustand/react/shallow";
import { ArrowUpDown, ExternalLink, Folder, FolderOpen, Search, WifiOff, X } from "lucide-react-native";
import { AnimatedEmptyState } from "../AnimatedEmptyState";
import { FileSkeleton } from "../library/FileSkeleton";
import { LibraryFileCard } from "../library/LibraryFileCard";
import { formatSize, type Entry } from "../library/model";
import { readableDownloads, type OfflineCopy } from "../library/offlineFiles";
import { nativeMedia } from "../media/native";
import type { Props } from "../routes";
import { useWorkspace } from "../services/workspace";
import { Action, Field, Label, layout, MenuItem, report, Sheet } from "../ui";
import { ProfilePageFrame } from "./ProfilePage";

export function OfflineFilesScreen({ navigation, open }: Pick<Props<"Utility">, "navigation"> & {
  open: (file: Entry) => void;
}) {
  const account = useWorkspace(s => s.mediaAccount);
  const downloads = useWorkspace(useShallow(s => s.jobs.filter(job =>
    job.direction === "Download" && job.status === "Complete")));
  const focused = useIsFocused();
  const [refresh, reload] = useState(0);
  const [result, setResult] = useState<{ account: string; copies: OfflineCopy[]; refresh: number }>();
  const [query, setQuery] = useState("");
  const [selected, select] = useState<string>();
  const engine = nativeMedia;
  useEffect(() => {
    if (!focused || !account || !engine) return;
    const controller = new AbortController();
    const listener = AppState.addEventListener("change", state => {
      if (state === "active") reload(n => n + 1);
    });
    readableDownloads(account, downloads, (owner, job, id) => engine.completedDownload(owner, job, id), controller.signal)
      .then(copies => {
        if (!controller.signal.aborted) setResult({ account, copies, refresh });
      }).catch(report);
    return () => { controller.abort(); listener.remove(); };
  }, [account, downloads, engine, focused, refresh]);

  const current = result?.account === account ? result : undefined;
  const files = current?.copies ?? [];
  const term = query.trim().toLowerCase();
  const visible = term ? files.filter(({ file }) => file.name.toLowerCase().includes(term)) : files;
  const detail = files.find(({ file }) => file.id === selected);
  const total = files.reduce((sum, copy) => sum + copy.file.size, 0);
  const transfers = () => navigation.push("Utility", { page: "Transfers" });
  const external = (copy: OfflineCopy) => engine?.openExternal(copy.file.uri, copy.file.name.split(".").pop() ?? "").catch(report);

  return (
    <ProfilePageFrame navigation={navigation}>
      <PullReveal><FlatList
        style={{ flex: 1 }}
        contentContainerStyle={{ width: "100%", maxWidth: 800, alignSelf: "center", paddingHorizontal: 18, paddingVertical: 12 }}
        keyboardShouldPersistTaps="handled"
        data={visible}
        keyExtractor={copy => copy.file.id}
        refreshing={!!current && current.refresh !== refresh}
        onRefresh={engine ? () => reload(n => n + 1) : undefined}
        ListHeaderComponent={
          <View style={{ gap: 12, marginBottom: 18 }}>
            <View style={[layout.row, { justifyContent: "space-between", flexWrap: "wrap" }]}>
              <Label size={28} strong>Offline files</Label>
              <Action plain iconOnly title="Transfers" icon={ArrowUpDown} onPress={transfers} />
            </View>
            {!!files.length && <>
              <Label muted size={14}>{files.length} {files.length === 1 ? "file" : "files"} on this device · {formatSize(total)}</Label>
              <Field variant="auth" hint="Search offline files" placeholder="File name" value={query} onChangeText={setQuery}
                trailing={query ? <Action plain iconOnly title="Clear search" icon={X} onPress={() => setQuery("")} /> : undefined} />
            </>}
          </View>
        }
        renderItem={({ item }) => (
          <LibraryFileCard file={item.file} open={() => open(item.file)} actions={() => select(item.file.id)}
            select={() => select(item.file.id)}
            quickAction={<Action plain iconOnly title={"Open " + item.file.name + " in another app"}
              icon={ExternalLink} onPress={() => external(item)} />} />
        )}
        ListEmptyComponent={!engine ? (
          <AnimatedEmptyState icon={WifiOff} title="Offline access unavailable"
            detail="Use the ProjectCloud Android app to open downloaded files on this device." />
        ) : !current ? <FileSkeleton mode="List" /> : files.length ? (
          <AnimatedEmptyState icon={Search} title="No matching files" detail="Try another file name.">
            <Action small plain icon={X} title="Clear search" onPress={() => setQuery("")} />
          </AnimatedEmptyState>
        ) : (
          <AnimatedEmptyState icon={WifiOff} title="No offline files yet"
            detail="In Files, open a file’s three-dot menu and choose Download.">
            <Action small outline icon={Folder} title="Browse files" onPress={() => navigation.push("Workspace", { tab: "Files" })} />
          </AnimatedEmptyState>
        )}
      /></PullReveal>
      {detail && (
        <Sheet dense title={detail.file.name} close={() => select(undefined)}>
          <Label muted size={13}>{formatSize(detail.file.size)}{detail.savedAt ? " · Downloaded " + formatDate(detail.savedAt) : ""}</Label>
          <MenuItem title="Open file" icon={FolderOpen} onPress={() => { select(undefined); open(detail.file); }} />
          <MenuItem title="Open in another app" icon={ExternalLink} onPress={() => { select(undefined); external(detail); }} />
          {detail.file.uri.startsWith("content://") && <Label muted size={13}>Manage this copy in your device’s Downloads folder.</Label>}
        </Sheet>
      )}
    </ProfilePageFrame>
  );
}
