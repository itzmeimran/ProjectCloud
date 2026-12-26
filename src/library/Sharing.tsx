import { useScreenEvent } from "../services/screenEvents";
import { formatDate } from "../dates";
import { AccessSummary } from "./AccessSummary";
import React, { useEffect, useState } from "react";
import {
  Eye,
  Pencil,
  CalendarDays,
  Clock,
  UserRound,
  FolderPlus,
  Upload,
  Folder,
  Users,
  MessageCircle,
} from "lucide-react-native";
import { View } from "react-native";
import { SelectionPreview } from "./FilePreview";
import { sharedDetail } from "../services/sharing";
import { shareTool } from "../services/shareTools";
import { recipientCode } from "../services/recipientCode";
import type { Entry } from "./model";
import { Action, Field, Label, Row, layout, useColors } from "../ui";
import { chooseDocuments } from "./chooseDocuments";
import { workspace } from "../services/workspace";
import { api } from "../services/supabase";
import { invalidateLibrary } from "../services/library";
import { ShareForm } from "./ShareForm";
import { Conversation } from "./SharingActivity";

type EditorAction = "rename" | "create_folder" | "upload";
export function Sharing({
  file,
  files,
  accessOnly = false,
  close,
}: {
  file: Entry;
  files?: Entry[];
  accessOnly?: boolean;
  close?: () => void;
}) {
  return file.shared === "with" ? (
    <Received file={file} accessOnly={accessOnly} close={close} />
  ) : (
    <ShareForm files={files ?? [file]} />
  );
}
function Received({ file, accessOnly, close }: { file: Entry; accessOnly: boolean; close?: () => void }) {
  const c = useColors();
  const [conversation, show] = useState(false);
  const shareVersion = useScreenEvent("shares");
  const [pendingView, setPendingView] = useState<boolean>();
  const [detail, setDetail] = useState<Awaited<ReturnType<typeof sharedDetail>>>();
  const [actions, setActions] = useState<EditorAction[]>([]);
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    let active = true;
    sharedDetail(file.id)
      .then(async (result) => {
        const exhausted =
          result.once === "used" ||
          (!!result.options?.view_limit && result.options.views >= result.options.view_limit);
        if (exhausted && !result.options?.disappearing) {
          const feed = await shareTool<{ kind: string; decision?: string }[]>("feed", file.id);
          if (active) setPendingView(feed.some((row) => row.kind === "again" && !row.decision));
        }
        const { data, error } = await api.rpc("cloud_editor_actions", { resource: file.id });
        if (error) throw Error(error.message);
        if (!active) return;
        setActions(data ?? []);
        setDetail(result);
      })
      .catch((e) => {
        if (active) { setActions([]); setDetail(undefined); setMessage(e.message); }
      });
    return () => {
      active = false;
    };
  }, [file.id, shareVersion]);
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      await fn();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Could not update access. Try again.");
    } finally {
      setBusy(false);
    }
  }
  async function edit(operation: EditorAction) {
    if (operation === "upload") {
      const files = await chooseDocuments();
      if (!files?.length) return;
      await workspace.transfer(
        "Upload",
        files.map((entry) => ({ ...entry, parent: file.id, owner: file.owner })),
      );
      setMessage("Upload queued in the owner's folder.");
    } else {
      const { error } = await api.rpc("cloud_editor_change", {
        resource: file.id,
        operation,
        label: label.trim(),
      });
      if (error) throw Error(error.message);
      setLabel("");
      invalidateLibrary();
      setMessage(operation === "rename" ? "Item renamed." : "Subfolder created.");
    }
  }
  if (conversation)
    return (
      <>
        <Action small plain icon={MessageCircle} title="Back to details" onPress={() => show(false)} />
        <Conversation file={file} close={close} detail={detail} />
      </>
    );
  const discuss = (
    <>
      {pendingView !== undefined && (
        <Action
          primary
          icon={Eye}
          title={pendingView ? "Request pending" : "Request another view"}
          disabled={pendingView || busy}
          onPress={() =>
            void run(async () => {
              await shareTool("post", file.id, { kind: "again", text: "One more view" });
              setPendingView(true);
              invalidateLibrary();
            })
          }
        />
      )}
      {pendingView && (
        <Label muted size={13}>
          The file returns to All when the owner approves your request.
        </Label>
      )}
      {detail?.options?.disappearing && (
        <Label muted>
          This share disappears after the last preview. You won’t be able to request another view.
        </Label>
      )}
      <Row
        icon={MessageCircle}
        title={detail?.options?.disappearing ? "Leave, report or block" : "Comments and access requests"}
        onPress={() => show(true)}
      />
    </>
  );
  if (accessOnly)
    return detail ? (
      <>
        <AccessSummary detail={detail} actions={actions} />
        {discuss}
        {!!message && <Label>{message}</Label>}
      </>
    ) : (
      <Label muted>{message || "Checking permissions…"}</Label>
    );
  const editor = detail?.permission === "editor";
  const rows = detail
    ? [
        { icon: editor ? Pencil : Eye, title: "Your access", value: editor ? "Editor" : "Viewer" },
        {
          icon: detail.inherited ? Folder : Users,
          title: "Shared",
          value: detail.inherited ? "Via parent folder" : "Directly with you",
        },
        ...(file.owner ? [{ icon: UserRound, title: "Owner code", value: recipientCode(file.owner) }] : []),
        { icon: CalendarDays, title: "Shared on", value: formatDate(detail.sharedAt) },
        {
          icon: Clock,
          title: "Expires",
          value: detail.expiresAt ? formatDate(detail.expiresAt) : "No expiry",
        },
      ]
    : [];
  return (
    <>
      <SelectionPreview files={[file]} />
      {detail?.passwordRevision && (
        <Label strong size={14}>
          Password required every time you open this file
        </Label>
      )}
      {detail?.options?.note && <Label>{detail.options.note}</Label>}
      {detail?.once && (
        <Label strong size={14}>
          {detail.once === "used" ? "View once · Already viewed" : "View once · One preview remaining"}
        </Label>
      )}
      {detail ? (
        <View style={{ borderRadius: 16, borderWidth: 1, borderColor: c.line, paddingHorizontal: 14 }}>
          {rows.map(({ icon: Icon, title, value }, index) => (
            <View
              key={title}
              style={[
                layout.row,
                {
                  minHeight: 44,
                  paddingVertical: 10,
                  gap: 8,
                  borderTopWidth: index ? 1 : 0,
                  borderColor: c.line,
                },
              ]}
            >
              <Icon size={16} color={index ? c.muted : c.accent} />
              <View style={{ flex: 2 }}>
                <Label muted size={13}>
                  {title}
                </Label>
              </View>
              <View style={{ flex: 3, alignItems: "flex-end" }}>
                <Label strong={index === 0} size={13}>
                  {value}
                </Label>
              </View>
            </View>
          ))}
        </View>
      ) : (
        <Label muted size={14}>
          {message || "Loading sharing details…"}
        </Label>
      )}
      {!!actions.length && (
        <Label strong size={14}>
          Available actions
        </Label>
      )}
      {actions.some((a) => a !== "upload") && <Field hint="New name" value={label} onChangeText={setLabel} />}
      {actions.map((a) => (
        <Action
          key={a}
          outline
          icon={a === "upload" ? Upload : a === "rename" ? Pencil : FolderPlus}
          title={a === "rename" ? "Rename" : a === "create_folder" ? "Create subfolder" : "Upload files"}
          disabled={busy || (a !== "upload" && !label.trim())}
          onPress={() => void run(() => edit(a))}
        />
      ))}
      {discuss}
      {detail && message && <Label>{message}</Label>}
    </>
  );
}
