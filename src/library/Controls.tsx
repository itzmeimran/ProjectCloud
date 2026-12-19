import { manage, useLibraryPage, usePath } from "../services/library";
import { PageNavigation } from "./PageNavigation";
import { api } from "../services/supabase";
import React, { useState } from "react";
import { Clipboard, Platform, Linking } from "react-native";
import { pickFolder } from "./deviceFolder";
import { Import } from "./Import";

import * as Media from "expo-image-picker";
import * as Picker from "expo-document-picker";
import {
  Images, Save, FolderUp, FolderInput,
  Image as ImageIcon,
  ScanLine,
  FolderPlus,
  Upload,
  Download,
  Heart,
  Camera,
  Info,
  Check,
  Link,
  Lock,
  ArrowUpDown,
  Trash2,
  Copy,
  PenLine,
  Share2,
  Folder,
} from "lucide-react-native";
import {
  MenuItem,
  Action,
  confirm,
  Field,
  Label,
  report,
  Row,
  Sheet,
} from "../ui";
import {
  formatSize,
  activeFiles,
  Change,
  Entry,
  Kind,
  kindFromName,
  makeEntry,
  subtree,
} from "./model";
import { useWorkspace, workspace } from "../services/workspace";
type Mode =
  | "info"
  | "destination"
  | "share"
  | "gallery"
  | "scan"
  | "add"
  | "actions"
  | "folder"
  | "rename"
  | "move"
  | "copy";
export async function chooseGalleryMedia(parent: string | null): Promise<Entry[]> {
  const result = await Media.launchImageLibraryAsync({ mediaTypes: ["images", "videos"], allowsMultipleSelection: true });
  if (result.canceled) return [];
  return result.assets.map((asset, index) => {
    const video = asset.type === "video";
    const name = asset.fileName ?? (video ? "Video " : "Photo ") + Date.now() + "-" + index + (video ? ".mp4" : ".jpg");
    return {
      ...makeEntry(name, video ? "video" : "image", parent, asset.fileSize ?? 0),
      aspectRatio: asset.width && asset.height ? asset.width / asset.height : undefined,
      uri: asset.uri,
    };
  });
}
export function Controls({
  items,
  select,
  notify,
  initial,
  ids,
  parent,
  close,
  done,
  transfers,
}: {
  items?: Entry[];
  select?: (id: string) => void;
  notify?: (message: string) => void;
  initial: "share" | "move" | "add" | "actions" | "folder" | "gallery" | "scan";
  ids: string[];
  parent: string | null;
  close: () => void;
  done: () => void;
  transfers: () => void;
}) {
  const [mode, setMode] = useState<Mode>(initial),
    [busy, setBusy] = useState(false);
  const cached = useWorkspace((s) => s.files);
  const files = items ?? cached;
  const live = activeFiles(files);
  const selected = live.filter((f) => ids.includes(f.id));
  const first = selected[0];
  const [pending, setPending] = useState<Entry[]>([]);
  const [name, setName] = useState("");
  const [dest, setDest] = useState<string | null>(null);
  const destinations = useLibraryPage(
    { scope: "folder", category: "folder", parent: dest, ordering: "Name" },
    mode === "move" || mode === "copy",
  );
  const crumbs = usePath(dest ?? undefined);
  const infoPath = usePath(mode === "info" ? first?.id : undefined);
  const [bytes, setBytes] = useState<number | null>(null);
  React.useEffect(() => {
    let active = true;
    setBytes(null);
    if (mode === "info" && first?.kind === "folder")
      void api
        .rpc("cloud_folder_size", { item_id: first.id })
        .then(({ data }) => {
          if (active) setBytes(data);
        });
    return () => {
      active = false;
    };
  }, [mode, first?.id, first?.kind]);
  const excluded = subtree(files, ids);
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
      done();
    } catch (e) {
      report(e);
    } finally {
      setBusy(false);
    }
  }
  const change = (command: Change) => run(() => manage(command, selected));
  async function upload() {
    try {
      const incoming = await chooseDocuments();
      if (!incoming?.length) return;
      setPending(incoming);
      setMode("destination");
    } catch (e) {
      report(e);
    }
  }
  async function media(camera: boolean, scan = false) {
    try {
      if (camera && !(await Media.requestCameraPermissionsAsync()).granted)
        throw Error("Camera access is required to capture a document.");
      const result = camera
        ? await Media.launchCameraAsync({ quality: 0.9 })
        : await Media.launchImageLibraryAsync({
            mediaTypes: ["images", "videos"],
            allowsMultipleSelection: true,
          });
      if (result.canceled) return;
      setPending(
        result.assets.map((a, i) => ({
          ...makeEntry(
            a.fileName ??
              (scan ? "Scan " : "Photo ") + Date.now() + "-" + i + ".jpg",
            a.type === "video" ? "video" : "image",
            parent,
            a.fileSize ?? 0,
          ),
          aspectRatio: a.width && a.height ? a.width / a.height : undefined,
          uri: a.uri,
        })),
      );
      setMode("destination");
    } catch (e) {
      report(e);
    }
  }
  async function folderUpload() {
    if (busy) return;
    setBusy(true);
    try {
      const entries = await pickFolder(parent);
      if (!entries.length) return;
      if (
        live.some(
          (f) =>
            f.parent === parent &&
            f.name.toLowerCase() === entries[0].name.toLowerCase(),
        )
      )
        throw Error(
          "A folder with that name exists here. Choose a different destination.",
        );
      await workspace.transfer("Upload", entries);
      done();
      notify?.("Upload started. You can keep using CloudSpace.");
    } catch (error) {
      report(error);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet
      dense={mode === "add" || mode === "actions"}
      close={close}
      title={
        mode === "actions"
          ? selected.length === 1
            ? (first?.name ?? "File")
            : selected.length + " selected"
          : mode === "add"
            ? "Add to your space"
            : mode === "info"
              ? "File information"
              : mode === "destination"
                ? "Upload destination"
                : mode === "share"
                  ? "Share file"
                  : mode === "gallery"
                    ? "Add photos"
                    : mode === "scan"
                      ? "Scan a document"
                      : mode === "folder"
                        ? "New folder"
                        : mode === "rename"
                          ? "Rename"
                          : mode === "move"
                            ? "Move to"
                            : "Copy to"
      }
    >
      {(mode === "gallery" || mode === "scan") && (
        <Action
          primary
          icon={mode === "scan" ? Camera : Images}
          title={mode === "scan" ? "Open camera" : "Choose photos or videos"}
          onPress={() => media(mode === "scan", true)}
        />
      )}
      {mode === "add" && (
        <>
          <MenuItem title="Upload files" icon={Upload} onPress={upload} />
          <MenuItem
            title="Photos and videos"
            icon={ImageIcon}
            onPress={() => media(false)}
          />
          <MenuItem
            title={busy ? "Reading folder…" : "Upload a folder"}
            icon={Folder}
            onPress={folderUpload}
          />
          <MenuItem
            title="Take a photo"
            icon={Camera}
            onPress={() => media(true)}
          />
          <MenuItem
            title="Scan a document"
            icon={ScanLine}
            onPress={() => media(true, true)}
          />
          <MenuItem
            title="Create folder"
            icon={FolderPlus}
            onPress={() => setMode("folder")}
          />
          <MenuItem
            divider
            title="Transfer"
            icon={ArrowUpDown}
            onPress={() => {
              close();
              transfers();
            }}
          />
        </>
      )}
      {(mode === "folder" || mode === "rename") && (
        <>
          <Field hint="Name" value={name} onChangeText={setName} />
          <Action
            primary
            icon={Save}
            title="Save"
            disabled={busy || !name.trim()}
            onPress={() =>
              change(
                mode === "folder"
                  ? { type: "create", entry: makeEntry(name, "folder", parent) }
                  : { type: "rename", id: first.id, name },
              )
            }
          />
        </>
      )}
      {mode === "destination" && (
        <Import
          entries={pending}
          cancel={close}
          parent={parent}
          finish={() => {
            done();
            notify?.("Upload started. You can keep using CloudSpace.");
          }}
        />
      )}
      {mode === "share" && first && (
        <Action
          icon={Share2}
          title="Share file"
          onPress={() =>
            run(async () => {
              const url = await workspace.share(first);
              Clipboard.setString(url);
            })
          }
        />
      )}
      {mode === "info" && first && (
        <>
          <Label strong>{first.name}</Label>
          <Label>Owner · {first.owner}</Label>
          <Label>
            Created ·{" "}
            {new Date(first.created ?? first.modified).toLocaleString()}
          </Label>
          <Label>
            {first.kind === "folder"
              ? (first.children ?? 0) + " items"
              : [
                  first.mime ?? first.kind,
                  first.name.includes(".")
                    ? first.name.slice(first.name.lastIndexOf("."))
                    : "",
                ]
                  .filter(Boolean)
                  .join(" · ")}
          </Label>
          <Label>{infoPath.map((p) => p.name).join(" / ")}</Label>
          <Label>
            {first.kind === "folder" && bytes == null
              ? "Calculating size…"
              : formatSize(bytes ?? first.size)}{" "}
            · {new Date(first.modified).toLocaleString()}
          </Label>
        </>
      )}
      {mode === "actions" && first && (
        <>
          {selected.length === 1 && (
            <MenuItem
              title="Rename"
              icon={PenLine}
              onPress={() => {
                setName(first.name);
                setMode("rename");
              }}
            />
          )}
          <MenuItem
            title="Move to folder"
            icon={Folder}
            onPress={() => setMode("move")}
          />
          <MenuItem
            title="Copy to folder"
            icon={Copy}
            onPress={() => setMode("copy")}
          />
          {selected.length === 1 && (
            <MenuItem
              title="File information"
              icon={Info}
              onPress={() => setMode("info")}
            />
          )}
          <MenuItem
            title={
              selected.length > 1
                ? "Set favorites"
                : first.favorite
                  ? "Remove favorite"
                  : "Add to favorites"
            }
            icon={Heart}
            filled={selected.length === 1 && first.favorite}
            onPress={() =>
              run(async () => {
                await manage({ type: "favorite", ids }, selected);
                notify?.(
                  first.favorite
                    ? "Removed from favorites"
                    : "Added to favorites",
                );
              })
            }
          />
          {selected.length === 1 && (
            <>
              <MenuItem
                title={
                  first.offline
                    ? "Remove offline copy"
                    : "Make available offline"
                }
                icon={Download}
                onPress={() =>
                  run(() =>
                    workspace.tag(first.id, { offline: !first.offline }),
                  )
                }
              />
              <MenuItem
                title="Share and manage access"
                icon={Share2}
                onPress={() => setMode("share")}
              />
              <MenuItem
                title="Copy shareable link"
                icon={Link}
                onPress={() =>
                  run(async () => {
                    const url = await workspace.share(first);
                    if (Platform.OS === "web")
                      await navigator.clipboard.writeText(url);
                    else Clipboard.setString(url);
                    notify?.("Link copied");
                  })
                }
              />
              <MenuItem
                title="Set access permissions"
                icon={Lock}
                onPress={() => setMode("share")}
              />
              <MenuItem
                title="Open with another app"
                icon={Share2}
                onPress={() => {
                  if (first.uri && /^(file|content):/.test(first.uri))
                    run(() => Linking.openURL(first.uri!));
                  else
                    report(
                      new Error(
                        "This demo item has no external file on this device.",
                      ),
                    );
                }}
              />
            </>
          )}
          <MenuItem
            title="Download"
            icon={Download}
            onPress={() =>
              run(async () => {
                await workspace.transfer("Download", selected);
                transfers();
              })
            }
          />
          {selected.length === 1 && select && (
            <MenuItem
              title="Select item"
              icon={Check}
              onPress={() => select(first.id)}
            />
          )}
          <MenuItem
            divider
            danger
            title="Move to Trash"
            icon={Trash2}
            onPress={() =>
              confirm(
                "Move to trash?",
                "You can restore these items from Trash.",
                () => change({ type: "trash", ids }),
              )
            }
          />
        </>
      )}
      {(mode === "move" || mode === "copy") && (
        <>
          <Label muted>Choose a destination folder</Label>
          <Label>
            {["My files", ...crumbs.map((c) => c.name)].join(" / ")}
          </Label>
          {dest && (
            <Action
              icon={FolderUp}
              title="Up one folder"
              onPress={() => setDest(crumbs[crumbs.length - 2]?.id ?? null)}
            />
          )}
          <Action
            icon={mode === "move" ? FolderInput : Copy}
            title={mode === "move" ? "Move here" : "Copy here"}
            onPress={() => change({ type: mode, ids, parent: dest })}
          />
          {destinations.entries
            .filter((f) => !excluded.has(f.id))
            .map((f) => (
              <Row
                key={f.id}
                title={f.name}
                icon={Folder}
                onPress={() => setDest(f.id)}
              />
            ))}
          <PageNavigation page={destinations} />
        </>
      )}
    </Sheet>
  );
}

export async function chooseDocuments() {
  const result = await Picker.getDocumentAsync({
    multiple: true,
    copyToCacheDirectory: false,
  });
  if (result.canceled) return;
  const incoming = result.assets.map((a) => {
    const mime = a.mimeType ?? "";
    const kind: Kind = mime.startsWith("image/")
      ? "image"
      : mime.startsWith("video/")
        ? "video"
        : mime.startsWith("audio/")
          ? "audio"
          : mime.startsWith("text/") || /pdf|document/.test(mime)
            ? "document"
            : kindFromName(a.name);
    return { ...makeEntry(a.name, kind, null, a.size ?? 0), uri: a.uri };
  });
  return incoming;
}
