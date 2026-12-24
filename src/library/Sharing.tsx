import {OriginalLimit} from "./OriginalLimit";
import { endOfLocalDay, formatDate } from "../dates";
import { Calendar } from "./Browse";
import { AccessSummary } from "./AccessSummary";
import {useMinute,expiryLabel} from "./Invite";
import { useConfirmation } from "../ConfirmationSheet";
import React, { useCallback, useEffect, useState } from "react";
import {
  Check, Inbox, Eye, Pencil, CalendarDays, Clock, UserRound, FolderPlus, Upload, Lock,
  Folder,
  File,
  Search,
  UserMinus,
  Users,
  RefreshCw,
} from "lucide-react-native";
import { Clipboard, Share, View } from "react-native";
import { SelectionPreview } from "./FilePreview";
import { contactPattern, passwordStatus, sharedDetail } from "../services/sharing";
import { recipientCode, shortCode } from "../services/recipientCode";
import { isPdf, type Entry } from "./model";
import { Action, Field, Label, Row, layout, useColors } from "../ui";
import { chooseDocuments } from "./chooseDocuments";
import { workspace } from "../services/workspace";
import { api } from "../services/supabase";
import { invalidateLibrary } from "../services/library";

const actionLabels = { rename: "Rename items", create_folder: "Create subfolders", upload: "Upload files" } as const;
type EditorAction = keyof typeof actionLabels;
type Grant = {
  protected?: boolean;
  once?: boolean;
  viewed?: boolean;
  editor_actions: EditorAction[];
  recipient_id: string;
  permission: string;
  created_at: string;
  expires_at: string | null;
};

export function Sharing({ file, accessOnly = false }: { file: Entry; accessOnly?: boolean }) {
  const c = useColors();
  const now=useMinute();
  const { confirm, confirmation } = useConfirmation();
  const [detail, setDetail] =
    useState<Awaited<ReturnType<typeof sharedDetail>>>();
  const [code, setCode] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [actions, setActions] = useState<EditorAction[]>([]);
  const [label,setLabel] = useState("");
  const [role, setRole] = useState("viewer");
  const [once, setOnce] = useState(false);
  const [password, setPassword] = useState("");
  const [passwordEnabled, enablePassword] = useState(false);
  const [editingProtected, setEditingProtected] = useState<string>();
  const keepPassword = !!editingProtected && selected.length === 1 && selected[0] === editingProtected;
  const supportsOnce = file.kind !== "folder" && (isPdf(file) || ["image", "video", "audio"].includes(file.kind));
  const [expiry, setExpiry] = useState("");
  const [calendarOpen, showCalendar] = useState(false);
  const [grants, setGrants] = useState<Grant[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [loaded, setLoaded] = useState(false);
  const fetchGrants = useCallback(async () => {
    const { data, error } = await api
      .from("cloud_shares")
      .select("recipient_id,permission,created_at,expires_at,editor_actions")
      .eq("item_id", file.id)
      .eq("owner_id", file.owner)
      .order("created_at");
    if (error) throw Error(error.message);
    if (!supportsOnce || !data.length) return data;
    const limits = await api.from("cloud_single_views").select("recipient_id,opened_at").eq("item_id", file.id);
    if (limits.error) throw Error(limits.error.message);
    const passwords = await passwordStatus([file.id]);
    return data.map((g: Grant) => {
      const limit = limits.data.find(v => v.recipient_id === g.recipient_id);
      return { ...g, protected: passwords.some(p => p.recipient_id === g.recipient_id), once: !!limit, viewed: !!limit?.opened_at };
    });
  }, [file.id, file.owner, supportsOnce]);
  async function reload() {
    setGrants(await fetchGrants());
    setLoaded(true);
  }
  useEffect(() => {
    let active = true;
    if (file.shared !== "with") fetchGrants().then(data => {
      if (!active) return;
      setGrants(data);
      setLoaded(true);
    }).catch((e) => { if (active) setMessage(e.message); });
    else
      sharedDetail(file.id)
        .then(async result => {
          const {data,error} = await api.rpc("cloud_editor_actions",{resource:file.id});
          if(error) throw Error(error.message);
          if (!active) return;
          setActions(data ?? []);
          setDetail(result);
        })
        .catch((e) => { if (active) setMessage(e.message); });
    return () => { active = false; };
  }, [file.id, file.shared, fetchGrants]);
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      await fn();
    } catch (e) {
      setMessage(
        e instanceof Error ? e.message : "Could not update access. Try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function find() {
    const short = shortCode(code);
    if (!short && !contactPattern.test(code.trim()))
      throw Error("Enter the full recipient code from their Shared tab.");
    const { data, error } = short
      ? await api.rpc("cloud_find_recipient_code", { code: short })
      : await api.rpc("cloud_find_recipient", { contact: code.trim() });
    if (error) throw Error(error.message);
    if (!data)
      throw Error(
        "Recipient unavailable. Check the code or try again in a minute.",
      );
    setSelected((old) => Array.from(new Set([...old, data as string])));
    setCode("");
  }
  async function save() {
    let iso: string | null = null;
    if (expiry.trim()) {
      const time = Date.parse(expiry);
      if (!Number.isFinite(time) || time <= Date.now())
        throw Error("Choose today or a future expiry date.");
      iso = new Date(time).toISOString();
    }
    const change = passwordEnabled && password ? "set" : !passwordEnabled && keepPassword ? "remove" : "keep";
    if (passwordEnabled && !(keepPassword && !password) && password.trim().length < 12)
      throw Error("Use at least 12 characters.");
    const { error } = await api.rpc(supportsOnce ? "cloud_save_protected_share" : "cloud_set_share", {
      ...(supportsOnce ? { once_only: once, password_change: change, passphrase: change === "set" ? password : null } : {}),
      resource: file.id,
      recipients: selected,
      permission_level: role,
      actions: role === "editor" ? actions : [],
      expiry: iso,
    });
    if (error) throw Error(error.message);
    invalidateLibrary();
    setSelected([]);
    setPassword("");
    enablePassword(false);
    setEditingProtected(undefined);
    setOnce(false);
    setExpiry("");
    showCalendar(false);
    await reload();
    setMessage("Access saved.");
  }
  function revoke(id: string | null) {
    confirm("revoke",
      "Remove access?",
      id
        ? "Remove this direct grant? Other folder grants can still apply."
        : "Remove all direct grants on this item?",
      () =>
        void run(async () => {
          const { error } = await api.rpc("cloud_revoke_share", {
            resource: file.id,
            recipient: id,
            revoke_all: id === null,
          });
          if (error) throw Error(error.message);
          invalidateLibrary();
          await reload();
          setMessage("Access removed.");
        }),
    );
  }
  async function edit(operation: EditorAction) {
    if (operation === "upload") {
      const files = await chooseDocuments();
      if (!files?.length) return;
      await workspace.transfer("Upload", files.map(entry => ({...entry,parent:file.id,owner:file.owner})));
      setMessage("Upload queued in the owner's folder.");
    } else {
      const {error} = await api.rpc("cloud_editor_change",{resource:file.id,operation,label:label.trim()});
      if (error) throw Error(error.message);
      setLabel(""); invalidateLibrary(); setMessage(operation === "rename" ? "Item renamed." : "Subfolder created.");
    }
  }
  if (file.shared === "with") {
    if (accessOnly) return detail
      ? <AccessSummary detail={detail} actions={actions} />
      : <Label muted>{message || "Checking permissions…"}</Label>;
    const editor = detail?.permission === "editor";
    const rows = detail ? [
      { icon: editor ? Pencil : Eye, title: "Your access", value: editor ? "Editor" : "Viewer" },
      { icon: detail.inherited ? Folder : Users, title: "Shared", value: detail.inherited ? "Via parent folder" : "Directly with you" },
      ...(file.owner ? [{ icon: UserRound, title: "Owner code", value: recipientCode(file.owner) }] : []),
      { icon: CalendarDays, title: "Shared on", value: formatDate(detail.sharedAt) },
      { icon: Clock, title: "Expires", value: detail.expiresAt
        ? formatDate(detail.expiresAt)
        : "No expiry" },
    ] : [];
    return (
      <>
        <SelectionPreview files={[file]} />
        {detail?.passwordRevision && <Label strong size={14}>Password required every time you open this file</Label>}
        {detail?.once && <Label strong size={14}>{detail.once === "used" ? "View once · Already viewed" : "View once · One preview remaining"}</Label>}
        {detail ? (
          <View style={{ borderRadius: 16, borderWidth: 1, borderColor: c.line, paddingHorizontal: 14 }}>
            {rows.map(({ icon: Icon, title, value }, index) => (
              <View key={title} style={[layout.row, { minHeight: 44, paddingVertical: 10, gap: 8,
                borderTopWidth: index ? 1 : 0, borderColor: c.line }]}>
                <Icon size={16} color={index ? c.muted : c.accent} />
                <View style={{ flex: 2 }}><Label muted size={13}>{title}</Label></View>
                <View style={{ flex: 3, alignItems: "flex-end" }}>
                  <Label strong={index === 0} size={13}>{value}</Label>
                </View>
              </View>
            ))}
          </View>
        ) : <Label muted size={14}>{message || "Loading sharing details…"}</Label>}
        {!!actions.length && <Label strong size={14}>Available actions</Label>}
        {actions.some(a => a !== "upload") && <Field hint="New name" value={label} onChangeText={setLabel}/>}
        {actions.map(a => <Action key={a} outline icon={a === "upload" ? Upload : a === "rename" ? Pencil : FolderPlus}
          title={a === "rename" ? "Rename" : a === "create_folder" ? "Create subfolder" : "Upload files"}
          disabled={busy || (a!=="upload" && !label.trim())} onPress={() => void run(() => edit(a))} />)}
        {detail && message && <Label>{message}</Label>}
      </>
    );
  }
  return (
    <>
      <Row
        title={file.name}
        detail={file.owner ? "Owner · " + recipientCode(file.owner) : "Owner"}
        icon={file.kind === "folder" ? Folder : File}
        onPress={() => {}}
      />
      {file.kind!=="folder"&&<OriginalLimit key={file.id} id={file.id}/>}
      {file.kind==="folder"&&<>
        <Action outline small title="Request uploads for 24 hours" icon={Inbox} disabled={busy} onPress={()=>{
          setRole("editor");setActions(["upload"]);setExpiry(new Date(Date.now()+86400000).toISOString());
          setMessage("Choose a recipient and save access, then share this folder link.");
        }}/>
        {role==="editor"&&actions.includes("upload")&&<Label muted size={12}>Recipients can see existing folder contents. Use an empty folder for private requests. Save access before sending a link.</Label>}
      </>}
      <Field hint="Recipient code" value={code} onChangeText={setCode} />
      <Action
        title="Find recipient"
        icon={Search}
        disabled={busy || !code.trim()}
        onPress={() => void run(find)}
      />
      {selected.map((id) => (
        <Row
          key={id}
          title={recipientCode(id)}
          detail="Selected · Tap to remove"
          icon={Check}
          onPress={() => setSelected(selected.filter((v) => v !== id))}
        />
      ))}
      {supportsOnce && <Row title="Require password" icon={Lock} checked={passwordEnabled} disabled={busy}
        detail={passwordEnabled ? "Required every time the file opens. Downloads and copies are blocked." :
          keepPassword ? "Saving will remove the password." : "Ask for a password on every open"}
        onPress={() => { enablePassword(!passwordEnabled); setPassword(""); }} />}
      {passwordEnabled && <Field hint={keepPassword ? "New password (leave blank to keep current)" : "File password"}
        placeholder="At least 12 characters" secret autoComplete="off" value={password} onChangeText={setPassword} />}
      {supportsOnce && <Row title="View once" icon={Eye} checked={once} disabled={busy}
        detail={once ? "One preview per recipient. Downloads and copies are blocked. Closing the preview ends access." : "Limit each recipient to one preview"}
        onPress={() => { setOnce(!once); setRole("viewer"); setActions([]); }} />}
      {!once && <Row
        title={"Permission · " + role}
        detail={role === "editor" ? "Choose what this recipient can do" : "View within the owner’s access limits"}
        icon={Users}
        onPress={() => setRole(role === "viewer" ? "editor" : "viewer")}
      />}
      {role === "editor" && (Object.keys(actionLabels) as EditorAction[]).filter(a => a === "rename" || file.kind === "folder").map(a =>
        <Row key={a} title={actionLabels[a]} icon={Check} detail={(actions.includes(a) ? "Allowed" : "Off") + (a === "upload" ? " · Uses the folder owner's quota" : "")}
          onPress={() => setActions(old => old.includes(a) ? old.filter(v => v !== a) : [...old,a])}/>)}
      <Row icon={CalendarDays} title="Expiry date" disabled={busy}
        detail={expiry ? formatDate(expiry) : "No expiry"}
        onPress={() => showCalendar(!calendarOpen)} />
      {calendarOpen && <>
        <Label muted size={12}>Access ends at the end of the day you choose, in your local time.</Label>
        <Calendar minimum={new Date().setHours(0, 0, 0, 0)}
          value={expiry ? new Date(expiry).setHours(0, 0, 0, 0) : undefined}
          choose={day => {
            setExpiry(day === undefined ? "" : endOfLocalDay(day));
            showCalendar(false);
          }} />
      </>}
      <Action
        title="Save access"
        icon={Check}
        disabled={busy || !selected.length || (passwordEnabled && !(keepPassword && !password) && password.trim().length < 12)}
        onPress={() => void run(save)}
      />
      <Action
        title="Copy registered-user link"
        icon={Users}
        onPress={() => {
          Clipboard.setString("cloudspace://shared/" + file.id);
          setMessage("Link copied. Recipients must sign in.");
        }}
      />
      <Action
        title="Share registered-user link"
        icon={Users}
        onPress={() =>
          void run(async () => {
            await Share.share({ message: "cloudspace://shared/" + file.id });
          })
        }
      />
      <Label strong>Direct access</Label>
      {loaded && !grants.length && <Label muted>No direct recipients.</Label>}
      {grants.map((g) => (
        <React.Fragment key={g.recipient_id}>
          <Row
            title={recipientCode(g.recipient_id)}
            detail={
              (g.once ? (g.viewed ? "View once · Viewed" : "View once · Unopened") : g.permission) +
              (g.protected ? " · Password required" : "") +
              " · Shared " +
              formatDate(g.created_at) +
              (g.expires_at
                ? " · Expires " + formatDate(g.expires_at)+" · "+expiryLabel(g.expires_at,now)
                : " · No expiry") +
              " · Tap to edit"
            }
            icon={Users}
            onPress={() => {
              setSelected([g.recipient_id]);
              setPassword("");
              setEditingProtected(g.protected ? g.recipient_id : undefined);
              enablePassword(!!g.protected);
              setOnce(!!g.once);
              setRole(g.permission); setActions(g.editor_actions);
              setExpiry(g.expires_at ?? "");
              showCalendar(false);
            }}
          />
          <Action
            title="Remove recipient"
            icon={UserMinus}
            disabled={busy}
            onPress={() => revoke(g.recipient_id)}
          />
        </React.Fragment>
      ))}
      {grants.length > 0 && (
        <Action
          title="Remove all direct access"
          icon={UserMinus}
          disabled={busy}
          onPress={() => revoke(null)}
        />
      )}
      <Action
        title="Refresh access"
        icon={RefreshCw}
        disabled={busy}
        onPress={() => void run(reload)}
      />
      {busy || (!message && !loaded) ? <Label>Loading…</Label> : null}
      {message ? <Label>{message}</Label> : null}
      {confirmation}
    </>
  );
}
