import { formatDate } from "../dates";
import React, { useEffect, useState } from "react";
import { View } from "react-native";
import { Clock, Download, Eye, FolderPlus, Pencil, Repeat, Upload, Users, type LucideIcon } from "lucide-react-native";
import { api } from "../services/supabase";
import type { sharedDetail } from "../services/sharing";
import { Label, layout, useColors } from "../ui";
import { SelectionPreview } from "./FilePreview";

type Detail = Awaited<ReturnType<typeof sharedDetail>>;

export function timeRemaining(end: number, now: number) {
  const seconds = Math.ceil((end - now) / 1000);
  if (seconds <= 0) return "Expired";
  const days = Math.floor(seconds / 86400);
  const clock = [Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60, seconds % 60]
    .map(n => String(n).padStart(2, "0")).join(":");
  return (days ? days + "d " : "") + clock + " left";
}

export function AccessSummary({ detail, actions }: { detail: Detail; actions: string[] }) {
  const c = useColors();
  const { file, expiresAt, inherited, once, passwordRevision } = detail;
  const folder = file.kind === "folder";
  const [download, setDownload] = useState<boolean | null>();
  const [now, setNow] = useState(Date.now);
  const end = expiresAt ? Date.parse(expiresAt) : Infinity;
  const expired = now >= end;

  useEffect(() => {
    if (!expiresAt || expired) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [expiresAt, expired]);

  useEffect(() => {
    if (folder || expired) return;
    let active = true;
    void api.rpc("cloud_shared_download_allowed", { resource: file.id }).then(({ data, error }) => {
      if (active) setDownload(!error && typeof data === "boolean" ? data : null);
    });
    return () => { active = false; };
  }, [file.id, folder, expired]);

  const allowed = (action: string) => actions.includes(action) ? "Allowed" : "Not allowed";
  const original = download === undefined ? "Checking…" : download === null ? "Unverified"
    : download ? "Allowed" : "Blocked";
  const rows: [LucideIcon, string, string][] = [
    [Eye, folder ? "Browse folder" : "Open original", folder ? "Allowed" : once === "used" ? "Already viewed"
      : passwordRevision ? "Password required" : once ? "One preview" : original],
    [Download, "Download", folder ? "Varies by file" : original],
    [Repeat, "View limit", once ? "View once" : "No count limit"],
    [Pencil, "Rename", allowed("rename")],
  ];
  if (folder) rows.push([Upload, "Upload files", allowed("upload")],
    [FolderPlus, "Create subfolders", allowed("create_folder")]);
  rows.push([Users, "Manage access", "Owner only"]);

  return <>
    <SelectionPreview files={[file]} />
    <View style={{ backgroundColor: c.tint, padding: 14, gap: 6, borderRadius: 16 }}>
      <Label strong size={16}>{expired ? "Access expired" : once ? (once === "used" ? "Already viewed" : "View once") : actions.length ? "View and edit" : "View only"}</Label>
      <Label muted size={13}>{inherited ? "Access via parent folder" : "Shared directly with you"}</Label>
      {!expired && once && <Label size={13}>{once === "used" ? "You can’t open this file again." : "Closing the preview ends your access."}</Label>}
      {!expired && passwordRevision && <Label size={13}>Enter the file password every time you open it.</Label>}
      {!expired && !passwordRevision && !once && download === false && <Label size={13}>Only file details and available thumbnails are visible.</Label>}
      <View style={[layout.row, { gap: 6 }]}>
        <Clock size={15} color={c.accent} />
        <Label strong size={14}>{expiresAt ? timeRemaining(end, now) : "No expiry"}</Label>
      </View>
      {!!expiresAt && <Label muted size={12}>{expired ? "Expired " : "Expires "}{formatDate(end)}</Label>}
    </View>
    {!expired && <View style={{ borderWidth: 1, borderColor: c.line, borderRadius: 16, paddingHorizontal: 14 }}>
      {rows.map(([Icon, title, value], index) => (
        <View key={title} style={[layout.row, { gap: 8, minHeight: 42, paddingVertical: 9,
          borderTopWidth: index ? 1 : 0, borderColor: c.line }]}>
          <Icon size={16} color={c.muted} />
          <View style={{ flex: 1 }}><Label size={13}>{title}</Label></View>
          <View style={{ maxWidth: "48%" }}><Label strong size={13}>{value}</Label></View>
        </View>
      ))}
    </View>}
  </>;
}
