import { useEffect } from "react";
import { AppState, Platform } from "react-native";
import { mediaPermissions } from "./devicePermissions";
import { requireOptionalNativeModule } from "expo-modules-core";
import { create } from "zustand";
import { useRecoveredAccount } from "../media/session";
import { makeEntry, type Entry } from "../library/model";
import { backupKey, backupVersion, interleaveMedia, knownBackups, type GalleryFile } from "../library/backupPlan";
import { useWorkspace, workspace } from "./workspace";
import { api } from "./supabase";

export const galleryStorage = requireOptionalNativeModule<{
  reviewLocal?(account:string,ids:string[],trash:boolean):Promise<string[]>;
  watchMedia?(account:string,enabled:boolean,camera:boolean,images:boolean,videos:boolean):Promise<void>;
  folderDisplayName?(account: string, tree: string): Promise<string | null>;
  galleryChildren?(account: string, tree: string, parent: string | null): Promise<GalleryFile[]>;
  deviceMedia?(account: string, video: boolean, camera: boolean, before: string): Promise<GalleryFile[]>;
}>("CloudStorage");
export const useBackupStatus = create(() => ({ account: "", message: "" }));

export async function mediaAccess(videos: boolean, request = false) {
  if (Platform.OS !== "android" || !galleryStorage?.deviceMedia)
    throw Error("Device backup requires the updated Android app.");
  const access = await mediaPermissions(videos, request);
  if (!access.images && !access.video) throw Error("Allow photo and video access in Android settings to start backup.");
  return access;
}

export async function* devicePages(account: string, camera: boolean, access: Awaited<ReturnType<typeof mediaAccess>>) {
  let images = access.images, videos = access.video;
  let imageCursor = "", videoCursor = "";
  while (images || videos) {
    const photos = images ? await galleryStorage!.deviceMedia!(account, false, camera, imageCursor) : [];
    const clips = videos ? await galleryStorage!.deviceMedia!(account, true, camera, videoCursor) : [];
    images = photos.length > 0;
    videos = clips.length > 0;
    if (images) imageCursor = photos[photos.length - 1].id;
    if (videos) videoCursor = clips[clips.length - 1].id;
    yield interleaveMedia(photos, clips);
  }
}

export async function* folderPages(account: string, folders: { uri: string }[]) {
  for (const folder of folders) {
    const pending: (string | null)[] = [null];
    const visited = new Set<string | null>();
    while (pending.length) {
      const parent = pending.pop()!;
      if (visited.has(parent)) continue;
      visited.add(parent);
      const items = await galleryStorage!.galleryChildren!(account, folder.uri, parent);
      for (const item of items) if (item.mime === "vnd.android.document/directory") pending.push(item.id);
      yield interleaveMedia(items.filter(item => item.mime.startsWith("image/")), items.filter(item => item.mime.startsWith("video/")));
    }
  }
}

// Reconcile completed IDs even when the user's Drive view is paginated.
// A failed/offline lookup never means "everything is missing".
async function cloudIds(account: string, allowed: () => boolean) {
  const ids = new Set<string>();
  let after = "";
  while (allowed()) {
    let query = api.from("cloud_items").select("id").eq("owner_id", account)
      .is("trashed_at", null).neq("kind", "folder").order("id").limit(1000);
    if (after) query = query.gt("id", after);
    const { data, error } = await query;
    if (error || !data) return undefined;
    if (!data.length) return ids;
    for (const item of data) ids.add(item.id);
    after = data[data.length - 1].id;
  }
}

let scanning: Promise<void> | undefined;
export function useGalleryBackup() {
  const account = useWorkspace(s => s.mediaAccount);
  const enabled = useWorkspace(s => !!s.prefs["Automatic backup"] && s.signedIn && !s.locked);
  const prefs = useWorkspace(s => s.prefs);
  const folders = useWorkspace(s => s.galleryFolders);
  const recovered = useRecoveredAccount();
  useEffect(() => {
    if (!account || recovered !== account || !galleryStorage?.watchMedia) return;
    let active = true;
    async function configure(id: string) {
      const watch = enabled && !!prefs["Device media"] && !!prefs["Backup reminders"] && prefs["Upload notifications"] !== false;
      const access = watch ? await mediaPermissions(prefs["Include videos"] !== false) : undefined;
      if (active) await galleryStorage?.watchMedia?.(id, watch, !!prefs["Camera only"], !!access?.images, !!access?.video);
    }
    const refresh = () => { void configure(account).catch(() => {
      if (active) useBackupStatus.setState({ account, message: "Could not schedule backup reminders." });
    }); };
    refresh();
    const sub = AppState.addEventListener("change", state => { if (state === "active") refresh(); });
    return () => { active = false; sub.remove(); };
  }, [account, enabled, recovered, prefs]);
  useEffect(() => {
    if (!account || recovered !== account || !enabled) return;
    const owner = account;
    const device = !!prefs["Device media"];
    const videos = prefs["Include videos"] ?? device;
    let active = true;
    let checked = 0;
    const allowed = () => {
      const state = useWorkspace.getState();
      return active && state.mediaAccount === owner && state.signedIn && !state.locked &&
        state.prefs === prefs && AppState.currentState === "active";
    };
    const report = (message: string) => {
      if (allowed()) useBackupStatus.setState({ account: owner, message });
    };
    async function scan() {
      report("Checking for new photos and videos…");
      let access;
      try {
        if (device) access = await mediaAccess(videos);
        else if (!folders.length) throw Error("Choose a backup source to continue.");
      } catch (e) {
        report((e as Error).message);
        return;
      }
      const pages = access ? devicePages(owner, !!prefs["Camera only"], access) : folderPages(owner, folders);
      const scope = access?.limited ? "Limited access. Only permitted media is included. " : "";
      let queued = 0;
      try {
        let cloud: Set<string> | undefined;
        const before = useWorkspace.getState().jobs;
        if (Date.now() - checked > 15 * 60_000 && before.some(j => j.file.backupVersion && j.status === "Complete")) {
          cloud = await cloudIds(owner, allowed);
          if (cloud) checked = Date.now();
        }
        if (!allowed()) return;
        const known = knownBackups(before, cloud);
        const batch: Entry[] = [];
        async function flush() {
          if (!batch.length || !allowed()) return;
          const items = batch.splice(0);
          await workspace.transfer("Upload", items);
          queued += items.length;
          report(scope + queued + " queued for backup checks…");
        }
        for await (const page of pages) {
          if (!allowed()) return;
          for (const item of page) {
            if (!allowed()) return;
            const video = item.mime.startsWith("video/");
            if (video && !videos) continue;
            const version = backupVersion(item);
            const key = backupKey(item.uri, version);
            if (known.has(key)) continue;
            known.add(key);
            batch.push({ ...makeEntry(item.name, video ? "video" : "image", null, item.size),
              uri: item.uri, backupVersion: version });
            if (batch.length >= 100) await flush();
          }
          await flush();
        }
        report(scope + (queued ? queued + " queued for backup checks. See Uploads for progress." : "Scan complete. No new files found."));
      } catch {
        report("Backup scan interrupted. Check media access and the upload queue. The app will retry.");
      }
    }
    async function start() {
      if (scanning) await scanning;
      if (!allowed() || scanning) return;
      scanning = scan().finally(() => { scanning = undefined; });
      await scanning;
    }
    void start();
    const timer = setInterval(start, 60_000);
    const listener = AppState.addEventListener("change", state => { if (state === "active") void start(); });
    return () => { active = false; clearInterval(timer); listener.remove(); };
  }, [account, enabled, folders, prefs, recovered]);
}
