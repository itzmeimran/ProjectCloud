import {OriginalLimit} from "./OriginalLimit";
import {Invite,useMinute,expiryLabel} from "./Invite";
import { useConfirmation } from "../ConfirmationSheet";
import React, { useCallback, useEffect, useState } from "react";
import {
  Check, Inbox,
  Folder,
  File,
  Search,
  UserMinus,
  Users,
  RefreshCw,
} from "lucide-react-native";
import { Clipboard, Share } from "react-native";
import { contactPattern, sharedDetail } from "../services/sharing";
import { recipientCode, shortCode } from "../services/recipientCode";
import type { Entry } from "./model";
import { Action, Field, Label, Row } from "../ui";
import { chooseDocuments } from "./chooseDocuments";
import { workspace } from "../services/workspace";
import { api } from "../services/supabase";
import { invalidateLibrary } from "../services/library";

const actionLabels = { rename: "Rename items", create_folder: "Create subfolders", upload: "Upload files" } as const;
type EditorAction = keyof typeof actionLabels;
type Grant = {
  editor_actions: EditorAction[];
  recipient_id: string;
  permission: string;
  created_at: string;
  expires_at: string | null;
};

export function Sharing({ file }: { file: Entry }) {
  const now=useMinute();
  const { confirm, confirmation } = useConfirmation();
  const [detail, setDetail] =
    useState<Awaited<ReturnType<typeof sharedDetail>>>();
  const [code, setCode] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [actions, setActions] = useState<EditorAction[]>([]);
  const [label,setLabel] = useState("");
  const [role, setRole] = useState("viewer");
  const [expiry, setExpiry] = useState("");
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
    return data;
  }, [file.id, file.owner]);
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
      if (!Number.isFinite(time))
        throw Error("Enter a date and time with a timezone.");
      iso = new Date(time).toISOString();
    }
    const { error } = await api.rpc("cloud_set_share", {
      resource: file.id,
      recipients: selected,
      permission_level: role,
      actions: role === "editor" ? actions : [],
      expiry: iso,
    });
    if (error) throw Error(error.message);
    invalidateLibrary();
    setSelected([]);
    setExpiry("");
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
  if (file.shared === "with")
    return (
      <>
        <Label strong>{file.name}</Label>
        {file.owner && <Label>Owner · {recipientCode(file.owner)}</Label>}
        <Label>
          {detail
            ? [
                detail.permission,
                detail.inherited ? "Inherited from folder" : "Direct access",
                "Shared " + new Date(detail.sharedAt).toLocaleDateString(),
                detail.expiresAt
                  ? "Expires " + new Date(detail.expiresAt).toLocaleString()
                  : "No expiry",
              ].join(" · ")
            : message || "Loading…"}
        </Label>
        {actions.some(a => a !== "upload") && <Field hint="New name" value={label} onChangeText={setLabel}/>}
        {actions.map(a => <Action key={a} icon={Check} title={actionLabels[a]} disabled={busy || (a!=="upload" && !label.trim())} onPress={() => void run(() => edit(a))} />)}
        {detail && message && <Label>{message}</Label>}
      </>
    );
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
      <Row
        title={"Permission · " + role}
        detail={role === "editor" ? "Choose what this recipient can do" : "View within the owner’s access limits"}
        icon={Users}
        onPress={() => setRole(role === "viewer" ? "editor" : "viewer")}
      />
      {role === "editor" && (Object.keys(actionLabels) as EditorAction[]).filter(a => a === "rename" || file.kind === "folder").map(a =>
        <Row key={a} title={actionLabels[a]} icon={Check} detail={(actions.includes(a) ? "Allowed" : "Off") + (a === "upload" ? " · Uses the folder owner's quota" : "")}
          onPress={() => setActions(old => old.includes(a) ? old.filter(v => v !== a) : [...old,a])}/>)}
      <Field
        hint="Expiry (optional, e.g. 2027-01-31T18:00Z)"
        value={expiry}
        onChangeText={setExpiry}
      />
      <Action
        title="Save access"
        icon={Check}
        disabled={busy || !selected.length}
        onPress={() => void run(save)}
      />
      <Invite target={file.id} recipient={selected.length===1?selected[0]:undefined} expiry={expiry}/>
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
              g.permission +
              " · Shared " +
              new Date(g.created_at).toLocaleDateString() +
              (g.expires_at
                ? " · Expires " + new Date(g.expires_at).toLocaleString()+" · "+expiryLabel(g.expires_at,now)
                : " · No expiry") +
              " · Tap to edit"
            }
            icon={Users}
            onPress={() => {
              setSelected([g.recipient_id]);
              setRole(g.permission); setActions(g.editor_actions);
              setExpiry(g.expires_at ?? "");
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
