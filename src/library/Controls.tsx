import React, { useState } from "react";
import { Platform } from "react-native";
import { pickFolder } from "./deviceFolder";
import { Import } from "./Import";
import { Sharing } from "./Sharing";
import * as Media from "expo-image-picker";
import * as Picker from "expo-document-picker";
import {
  FolderPlus,
  Upload,
  Download,
  Star,
  Trash2,
  FolderInput,
  Copy,
  PenLine,
  Share2,
  Folder,
  HardDrive,
} from "lucide-react-native";
import { Action, confirm, Field, Label, report, Row, Sheet } from "../ui";
import { activeFiles, Change, Entry, Kind, makeEntry, subtree } from "./model";
import { useWorkspace, workspace } from "../services/workspace";
type Mode =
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
export function Controls({
  initial,
  ids,
  parent,
  close,
  done,
  transfers,
}: {
  initial: "add" | "actions" | "folder" | "gallery" | "scan";
  ids: string[];
  parent: string | null;
  close: () => void;
  done: () => void;
  transfers: () => void;
}) {
  const [mode, setMode] = useState<Mode>(initial),
    [busy, setBusy] = useState(false);
  const files = useWorkspace((s) => s.files);
  const live = activeFiles(files);
  const selected = live.filter((f) => ids.includes(f.id));
  const first = selected[0];
  const [pending, setPending] = useState<Entry[]>([]);
  const [name, setName] = useState("");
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
  const change = (command: Change) => run(() => workspace.change(command));
  async function upload() {
    try {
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
                : "other";
        return { ...makeEntry(a.name, kind, parent, a.size ?? 0), uri: a.uri };
      });
      setPending(incoming);
      setMode("destination");
    } catch (e) {
      report(e);
    }
  }
  async function media(camera: boolean) {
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
              (camera ? "Scan " : "Photo ") + Date.now() + "-" + i + ".jpg",
            a.type === "video" ? "video" : "image",
            parent,
            a.fileSize ?? 0,
          ),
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
      transfers();
    } catch (error) {
      report(error);
    } finally {
      setBusy(false);
    }
  }
  function path(f: Entry) {
    const parts = [f.name];
    let p = f.parent;
    while (p) {
      const ancestor = files.find((x) => x.id === p);
      if (!ancestor) break;
      parts.unshift(ancestor.name);
      p = ancestor.parent;
    }
    return parts.join(" / ");
  }
  return (
    <Sheet
      close={close}
      title={
        mode === "actions"
          ? selected.length === 1
            ? first.name
            : selected.length + " selected"
          : mode === "add"
            ? "Add to workspace"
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
          title={mode === "scan" ? "Open camera" : "Choose photos or videos"}
          onPress={() => media(mode === "scan")}
        />
      )}
      {mode === "add" && (
        <>
          {Platform.OS === "android" && (
            <Row
              title={busy ? "Reading folder…" : "Upload a folder"}
              detail="Import into the current folder"
              icon={Folder}
              onPress={folderUpload}
            />
          )}
          <Row title="Upload files" icon={Upload} onPress={upload} />
          <Row
            title="Photos and videos"
            icon={Upload}
            onPress={() => media(false)}
          />
          <Row
            title="Scan a document"
            icon={Upload}
            onPress={() => media(true)}
          />
          <Row
            title="Create folder"
            icon={FolderPlus}
            onPress={() => setMode("folder")}
          />
        </>
      )}
      {(mode === "folder" || mode === "rename") && (
        <>
          <Field hint="Name" value={name} onChangeText={setName} />
          <Action
            primary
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
          parent={parent}
          finish={() => {
            done();
            transfers();
          }}
        />
      )}
      {mode === "share" && first && <Sharing file={first} />}
      {mode === "actions" && first && (
        <>
          {selected.length === 1 && (
            <Row
              title="Rename"
              icon={PenLine}
              onPress={() => {
                setName(first.name);
                setMode("rename");
              }}
            />
          )}
          <Row
            title={
              selected.length === 1
                ? first.favorite
                  ? "Remove from favorites"
                  : "Add to favorites"
                : "Toggle favorites"
            }
            icon={Star}
            onPress={() => change({ type: "favorite", ids })}
          />
          <Row
            title="Move"
            icon={FolderInput}
            onPress={() => setMode("move")}
          />
          <Row title="Copy" icon={Copy} onPress={() => setMode("copy")} />
          {selected.every((f) => f.kind !== "folder") && (
            <Row
              title="Download"
              icon={Download}
              onPress={() =>
                run(async () => {
                  await workspace.transfer("Download", selected);
                  transfers();
                })
              }
            />
          )}
          {selected.length === 1 && (
            <Row
              title={first.offline ? "Remove offline copy" : "Save offline"}
              icon={Download}
              onPress={() =>
                run(() => workspace.tag(first.id, { offline: !first.offline }))
              }
            />
          )}
          {selected.length === 1 && (
            <Row
              title="Share file"
              icon={Share2}
              onPress={() => setMode("share")}
            />
          )}
          <Row
            title="Move to trash"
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
          <Row
            title="My files"
            icon={HardDrive}
            onPress={() => change({ type: mode, ids, parent: null })}
          />
          {live
            .filter((f) => f.kind === "folder" && !excluded.has(f.id))
            .map((f) => (
              <Row
                key={f.id}
                title={path(f)}
                icon={Folder}
                onPress={() => change({ type: mode, ids, parent: f.id })}
              />
            ))}
        </>
      )}
    </Sheet>
  );
}
