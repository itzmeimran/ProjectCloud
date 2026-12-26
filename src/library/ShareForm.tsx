import { useScreenEvent } from "../services/screenEvents";
import React, { useEffect, useState } from "react";
import { Clipboard, ScrollView, Share, View } from "react-native";
import {
  Bell,
  CalendarDays,
  ChevronLeft,
  CirclePlus,
  Copy,
  Download,
  Eye,
  EyeOff,
  FolderPlus,
  History,
  Link2,
  Lock,
  MessageCircle,
  Pause,
  Pencil,
  Play,
  QrCode,
  Search,
  Send,
  Settings2,
  ShieldCheck,
  Stamp,
  Trash2,
  Upload,
  UserMinus,
  Users,
  X,
} from "lucide-react-native";
import { Action, ButtonSurface, Field, Label, layout, MenuItem, Row, useColors } from "../ui";
import { useConfirmation } from "../ConfirmationSheet";
import { api } from "../services/supabase";
import { invalidateLibrary } from "../services/library";
import { contactPattern, passwordStatus } from "../services/sharing";
import { shareTool, type ShareOptions } from "../services/shareTools";
import { recipientCode, shortCode } from "../services/recipientCode";
import { formatDate, endOfLocalDay } from "../dates";
import { Calendar } from "./Browse";
import { type Entry, isPdf } from "./model";
import { SelectionPreview } from "./FilePreview";
import { OriginalLimit } from "./OriginalLimit";
import { ScanCode } from "./RecipientQR";
import { SharingActivity, Conversation } from "./SharingActivity";

type Grant = {
  recipient_id: string;
  permission: string;
  expires_at: string | null;
  editor_actions: string[];
  option?: ShareOptions;
  protected: boolean;
  once: boolean;
  viewed: boolean;
};
const initial = {
  role: "viewer",
  actions: [] as string[],
  limit: "",
  seconds: "",
  download: true,
  watermark: false,
  alerts: false,
};
type Preset = typeof initial;
type Saved = { label: string } & ({ kind: "group"; value: string[] } | { kind: "preset"; value: Preset });
type Contacts = { recent?: { id: string }[]; saved?: Saved[] };
const sections = {
  compose: "Share",
  manage: "Manage access",
  activity: "Sharing activity",
  conversation: "Comments and requests",
  saved: "Groups and presets",
};
const editActions = [
  { id: "rename", title: "Rename", icon: Pencil },
  { id: "create_folder", title: "Create subfolders", icon: FolderPlus },
  { id: "upload", title: "Upload files", icon: Upload },
];

export function ShareForm({ files }: { files: Entry[] }) {
  const c = useColors();
  const { confirm, confirmation } = useConfirmation();
  const file = files[0],
    bulk = files.length > 1;
  const preview = files.every(
    (f) => f.kind !== "folder" && (isPdf(f) || ["image", "video", "audio"].includes(f.kind)),
  );
  const folders = files.every((f) => f.kind === "folder");
  const [section, go] = useState<keyof typeof sections>("compose");
  const [contacts, setContacts] = useState<Contacts>({});
  const [grants, setGrants] = useState<Grant[]>([]);
  const [added, setAdded] = useState<string[]>([]);
  // A recent recipient stays selected only while its autofilled code is unchanged.
  const [recipient, setRecipient] = useState<string | { id: string }>("");
  const code = typeof recipient === "string" ? recipient : recipientCode(recipient.id);
  const selected = typeof recipient === "string" ? added : [...added, recipient.id];
  const [scan, setScan] = useState(false);
  const [advanced, expand] = useState(false);
  const [editing, edit] = useState<Grant>();
  const [settings, configure] = useState(initial);
  const [secret, protect] = useState(false);
  const [custom, setCustom] = useState(false);
  const [disappear, setDisappear] = useState(false);
  const [limitsOpen, showLimits] = useState(false);
  const [password, setPassword] = useState("");
  const [note, setNote] = useState("");
  const [label, setLabel] = useState("");
  const [start, setStart] = useState("");
  const [expiry, setExpiry] = useState("");
  const [calendar, show] = useState<"start" | "expiry">();
  const [message, tell] = useState("");
  const [busy, wait] = useState(false);
  const [pending, setPending] = useState(0);
  const keep = editing?.protected && selected.length === 1 && selected[0] === editing.recipient_id;
  const restricted = secret || settings.watermark || !!settings.limit || !!settings.seconds;
  const change = (v: Partial<Preset>) => configure((old) => ({ ...old, ...v }));
  function removeRecipient(id: string) {
    if (typeof recipient !== "string" && recipient.id === id) setRecipient("");
    else setAdded((old) => old.filter((x) => x !== id));
  }
  async function run(task: () => Promise<void>) {
    if (busy) return;
    wait(true);
    tell("");
    try {
      await task();
    } catch (e) {
      tell(e instanceof Error ? e.message : "Please try again.");
    } finally {
      wait(false);
    }
  }
  const shareVersion = useScreenEvent("shares");
  const refresh = React.useCallback(async () => {
    const people = await shareTool<Contacts>("contacts");
    setContacts(people);
    if (bulk) return;
    const [direct, limits, passwords, opts, feed] = await Promise.all([
      api
        .from("cloud_shares")
        .select("recipient_id,permission,editor_actions,expires_at")
        .eq("item_id", file.id)
        .order("created_at"),
      api.from("cloud_single_views").select("recipient_id,opened_at").eq("item_id", file.id),
      passwordStatus([file.id]),
      shareTool<ShareOptions[]>("options", file.id),
      shareTool<{ kind: string; decision?: string }[]>("feed", file.id),
    ]);
    if (direct.error || limits.error) throw Error("Couldn’t load access.");
    setPending(feed.filter((m) => !m.decision && ["edit", "again", "extend"].includes(m.kind)).length);
    setGrants(
      direct.data.map((g) => {
        const match = (v: { recipient_id: string }) => v.recipient_id === g.recipient_id;
        const limit = limits.data.find(match);
        return {
          ...g,
          option: opts.find(match),
          once: !!limit,
          viewed: !!limit?.opened_at,
          protected: passwords.some(match),
        };
      }),
    );
  }, [file.id, bulk]);
  useEffect(() => {
    void Promise.resolve()
      .then(refresh)
      .catch((e) => tell(e.message));
  }, [refresh, shareVersion]);
  function navigate(next: keyof typeof sections) {
    go(next);
    tell("");
    setScan(false);
    show(undefined);
  }
  function load(g?: Grant) {
    setDisappear(false);
    const o = g?.option;
    showLimits(false);
    setCustom(false);
    edit(g);
    setAdded(g ? [g.recipient_id] : []);
    setRecipient("");
    setNote(o?.note ?? "");
    setStart(o?.starts_at ?? "");
    setExpiry(g?.expires_at ?? "");
    setPassword("");
    protect(!!g?.protected);
    configure({
      role: g?.permission ?? "viewer",
      actions: g?.editor_actions ?? [],
      limit: g?.once ? "1" : String(o?.view_limit ?? ""),
      seconds: String(o?.duration_seconds ?? ""),
      download: o?.allow_download ?? true,
      watermark: !!o?.watermark,
      alerts: !!o?.alerts,
    });
    expand(!!g);
    navigate("compose");
  }
  async function find(input: string) {
    if (typeof recipient !== "string" && input === code) {
      setAdded(selected);
      setRecipient("");
      return;
    }
    const short = shortCode(input);
    if (!short && !contactPattern.test(input.trim())) throw Error("Enter a complete recipient code.");
    const { data, error } = short
      ? await api.rpc("cloud_find_recipient_code", { code: short })
      : await api.rpc("cloud_find_recipient", { contact: input.trim() });
    if (error || !data) throw Error("Recipient unavailable. Check the code.");
    setAdded(Array.from(new Set([...selected, data as string])));
    setRecipient("");
  }
  async function save() {
    if (disappear && (!settings.limit || settings.role !== "viewer" || editing))
      throw Error("Choose a view limit and View only for a new disappearing share.");
    if (settings.role === "editor" && !settings.actions.length)
      throw Error("Choose an editing permission or switch to View only.");
    if (selected.length > 25) throw Error("Share with up to 25 recipients at a time.");
    if (note.trim().length > 400) throw Error("Use 400 characters or fewer for your message.");
    if (expiry && (Date.parse(expiry) <= Date.now() || (start && Date.parse(expiry) <= Date.parse(start))))
      throw Error("Choose an expiry after access starts.");
    if (secret && !(keep && !password) && password.trim().length < 12)
      throw Error("Use at least 12 characters.");
    if ((custom || settings.limit) && !/^[1-9]\d{0,2}$/.test(settings.limit))
      throw Error("Choose between 1 and 999 views.");
    if (
      settings.seconds &&
      (!/^\d+$/.test(settings.seconds) || +settings.seconds < 10 || +settings.seconds > 14400)
    )
      throw Error("Enter 10 to 14,400 seconds.");
    const { error } = await api.rpc(disappear ? "cloud_disappearing_batch" : "cloud_share_batch", {
      resources: files.map((f) => f.id),
      recipients: selected,
      settings: {
        ...settings,
        actions: settings.role === "editor" ? settings.actions : [],
        limit: settings.limit ? +settings.limit : null,
        seconds: settings.seconds ? +settings.seconds : null,
        password: secret && password ? "set" : !secret && keep ? "remove" : "keep",
        start: start || null,
        expiry: expiry || null,
        alerts: !disappear && settings.alerts,
        note: disappear ? "" : note.trim(),
      },
      passphrase: secret && password ? password : null,
    });
    if (disappear && error?.code === "PGRST202")
      throw Error("Disappearing shares aren’t available on this server yet. Nothing was shared.");
    if (error) throw Error(error.message);
    invalidateLibrary();
    load();
    tell("Access saved.");
    await refresh();
  }
  function revoke(id: string | null) {
    confirm(
      "revoke",
      "Remove access?",
      id ? "Other folder permissions may still apply." : "Remove all direct recipients?",
      () =>
        void run(async () => {
          const { error } = await api.rpc("cloud_revoke_share", {
            resource: file.id,
            recipient: id,
            revoke_all: !id,
          });
          if (error) throw Error(error.message);
          invalidateLibrary();
          await refresh();
        }),
    );
  }
  function dateRow(kind: "start" | "expiry") {
    const value = kind === "start" ? start : expiry;
    return (
      <>
        <Row
          icon={CalendarDays}
          title={kind === "start" ? "Access starts" : "Expiry date"}
          detail={value ? formatDate(value) : kind === "start" ? "Immediately" : "No expiry"}
          onPress={() => show(calendar === kind ? undefined : kind)}
        />
        {calendar === kind && (
          <Calendar
            minimum={new Date().setHours(0, 0, 0, 0)}
            value={value ? new Date(value).setHours(0, 0, 0, 0) : undefined}
            choose={(day) => {
              if (kind === "start") setStart(day === undefined ? "" : new Date(day).toISOString());
              else setExpiry(day === undefined ? "" : endOfLocalDay(day));
              show(undefined);
            }}
          />
        )}
      </>
    );
  }
  const link = "cloudspace://shared/" + file.id;
  const addSaved = (kind: "group" | "preset") =>
    void run(async () => {
      await shareTool("save", undefined, {
        kind,
        text: label.trim(),
        value: kind === "group" ? selected : settings,
      });
      setLabel("");
      await refresh();
      tell("Saved.");
    });
  return (
    <>
      {section !== "compose" && (
        <MenuItem title={sections[section]} icon={ChevronLeft} onPress={() => navigate("compose")} />
      )}
      {section === "compose" && (
        <>
          <SelectionPreview files={files} />
          {!editing && (
            <>
              <View style={{ gap: 6 }}>
                <Label size={12} strong>
                  Share with
                </Label>
                <View style={[layout.row, { gap: 4, alignItems: "center" }]}>
                  <View style={{ flex: 1 }}>
                    <Field
                      hideLabel
                      hint="Recipient code"
                      placeholder="Recipient code"
                      value={code}
                      onChangeText={setRecipient}
                    />
                  </View>
                  <Action
                    plain
                    iconOnly
                    icon={QrCode}
                    title="Scan recipient code"
                    onPress={() => setScan(!scan)}
                  />
                  <Action
                    iconOnly
                    primary
                    icon={Search}
                    title="Add recipient"
                    disabled={busy || !code.trim()}
                    onPress={() => void run(() => find(code))}
                  />
                </View>
              </View>
              {scan && (
                <ScanCode
                  close={() => setScan(false)}
                  add={(v) => {
                    setScan(false);
                    void run(() => find(v));
                  }}
                />
              )}
              {!!contacts.recent?.length && !selected.length && (
                <>
                  <Label muted size={12}>
                    Recent recipients
                  </Label>
                  <ScrollView
                    horizontal
                    keyboardShouldPersistTaps="handled"
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={{ gap: 8 }}
                  >
                    {contacts.recent.map(({ id }) => (
                      <ButtonSurface
                        key={id}
                        accessibilityRole="button"
                        disabled={busy}
                        onPress={() => {
                          tell("");
                          setScan(false);
                          setRecipient({ id });
                        }}
                        style={{ backgroundColor: c.tint, padding: 12, borderRadius: 14 }}
                      >
                        <Label strong size={12}>
                          {recipientCode(id)}
                        </Label>
                      </ButtonSurface>
                    ))}
                  </ScrollView>
                </>
              )}
            </>
          )}
          {!!selected.length && (
            <View style={[layout.row, { flexWrap: "wrap", gap: 4 }]}>
              {selected.map((id) => (
                <Action
                  small
                  key={id}
                  title={recipientCode(id)}
                  icon={X}
                  iconPosition="end"
                  disabled={busy}
                  onPress={() => (editing ? load() : removeRecipient(id))}
                />
              ))}
            </View>
          )}
          <View style={{ borderWidth: 1, borderColor: c.line, borderRadius: 16, overflow: "hidden" }}>
            <Row
              title="Permission"
              icon={Users}
              detail={settings.role === "viewer" ? "View only" : "View and edit"}
              disabled={disappear || settings.limit === "1"}
              onPress={() =>
                change(
                  settings.role === "viewer"
                    ? { role: "editor", actions: ["rename"] }
                    : { role: "viewer", actions: [] },
                )
              }
            />
            {settings.role === "editor" &&
              editActions
                .filter((a) => folders || a.id === "rename")
                .map((a) => (
                  <Row
                    key={a.id}
                    icon={a.icon}
                    title={a.title}
                    checked={settings.actions.includes(a.id)}
                    onPress={() =>
                      change({
                        actions: settings.actions.includes(a.id)
                          ? settings.actions.filter((x) => x !== a.id)
                          : [...settings.actions, a.id],
                      })
                    }
                  />
                ))}
            {preview && (
              <Row
                icon={Lock}
                title="Require password"
                checked={secret}
                detail={
                  secret
                    ? "Ask every time the file opens"
                    : keep
                      ? "Saving will remove the password"
                      : undefined
                }
                onPress={() => {
                  protect(!secret);
                  setPassword("");
                }}
              />
            )}
            {secret && (
              <View style={{ paddingHorizontal: 14 }}>
                <Field
                  secret
                  autoComplete="off"
                  value={password}
                  onChangeText={setPassword}
                  hint={keep ? "Leave blank to keep password" : "At least 12 characters"}
                />
              </View>
            )}
            {preview && (
              <Row
                title="View limit"
                icon={Eye}
                detail={
                  settings.limit === "1"
                    ? "View once"
                    : settings.limit
                      ? settings.limit + " views"
                      : "Unlimited"
                }
                onPress={() => showLimits(!limitsOpen)}
              />
            )}
            {preview && limitsOpen && (
              <View style={{ paddingHorizontal: 14, gap: 6, paddingVertical: 8 }}>
                <View style={[layout.row, { flexWrap: "wrap", gap: 4 }]}>
                  {["", "1", "3", "5", "custom"].map((v) => {
                    const active = custom
                      ? v === "custom"
                      : v === "custom"
                        ? !["", "1", "3", "5"].includes(settings.limit)
                        : settings.limit === v;
                    return (
                      <ButtonSurface
                        key={v}
                        accessibilityState={{ selected: active }}
                        accessibilityRole="button"
                        style={{
                          backgroundColor: active ? c.tint : c.card,
                          paddingVertical: 11,
                          paddingHorizontal: 9,
                          borderRadius: 12,
                        }}
                        onPress={() => {
                          setCustom(v === "custom");
                          if (v !== "custom") showLimits(false);
                          change({
                            limit: v === "custom" ? "10" : v,
                            ...(v === "1" ? { role: "viewer", actions: [] } : {}),
                          });
                        }}
                      >
                        <Label muted={!active} strong={active} size={13}>
                          {v === "custom" ? "Custom" : v === "1" ? "Once" : v || "Unlimited"}
                        </Label>
                      </ButtonSurface>
                    );
                  })}
                </View>
                {(custom || !["", "1", "3", "5"].includes(settings.limit)) && (
                  <Field
                    hint="Number of views"
                    value={settings.limit}
                    onChangeText={(limit) =>
                      change({ limit, ...(limit === "1" ? { role: "viewer", actions: [] } : {}) })
                    }
                  />
                )}
              </View>
            )}
            {preview && !editing && (!!settings.limit || disappear) && (
              <Row
                icon={EyeOff}
                title="Disappear after last view"
                checked={disappear}
                detail={
                  disappear
                    ? "Removes this share from both accounts. No history, comments, alerts or repeat requests. Your original stays."
                    : "Off keeps the file in Viewed for another view request."
                }
                onPress={() => {
                  if (!disappear) change({ role: "viewer", actions: [] });
                  setDisappear(!disappear);
                }}
              />
            )}
            {dateRow("expiry")}
            <MenuItem
              title="Advanced options"
              expanded={advanced}
              icon={Settings2}
              onPress={() => expand(!advanced)}
            />
          </View>
          {advanced && (
            <>
              {dateRow("start")}
              {preview && (
                <>
                  <Field
                    hint="Seconds per view"
                    placeholder="Unlimited"
                    value={settings.seconds}
                    onChangeText={(seconds) => change({ seconds })}
                  />
                  {!!settings.seconds && (
                    <Label muted size={12}>
                      {settings.limit === "1"
                        ? "The preview closes when time runs out and can’t be reopened."
                        : "The timer restarts on each open. Choose View once to prevent reopening."}
                    </Label>
                  )}
                  {!files.some((f) => f.kind === "audio") && (
                    <Row
                      icon={Stamp}
                      title="Recipient watermark"
                      checked={settings.watermark}
                      onPress={() => change({ watermark: !settings.watermark })}
                    />
                  )}
                  <Row
                    icon={Download}
                    title="Allow downloads"
                    checked={!restricted && settings.download}
                    disabled={restricted}
                    detail={restricted ? "Disabled by preview restrictions" : undefined}
                    onPress={() => change({ download: !settings.download })}
                  />
                  <Label muted size={12}>
                    Android blocks screenshots and screen recording in ProjectCloud.
                  </Label>
                </>
              )}
              {preview && !disappear && (
                <Row
                  icon={Bell}
                  title="Notify me when opened"
                  checked={settings.alerts}
                  onPress={() => change({ alerts: !settings.alerts })}
                />
              )}
              {!disappear && (
                <Field hint="Personal message" placeholder="Optional" value={note} onChangeText={setNote} />
              )}
              {folders && (
                <Action
                  small
                  outline
                  icon={Upload}
                  title="Request uploads for 24 hours"
                  onPress={() => {
                    change({ role: "editor", actions: ["upload"] });
                    setStart("");
                    setExpiry(new Date(Date.now() + 86400000).toISOString());
                    tell("Recipients can see this folder. Use an empty folder for private requests.");
                  }}
                />
              )}
              {!bulk && !folders && <OriginalLimit id={file.id} />}
            </>
          )}
          {!editing && (bulk || selected.some((id) => grants.some((g) => g.recipient_id === id))) && (
            <Label muted size={13}>
              Sharing updates existing permissions for the selected recipients.
            </Label>
          )}
          {!!message && (
            <Label muted size={13}>
              {message}
            </Label>
          )}
          <Action
            primary
            icon={Send}
            title={
              busy
                ? "Saving…"
                : editing
                  ? "Save changes"
                  : bulk
                    ? "Share " + files.length + " items"
                    : "Share"
            }
            disabled={busy || !selected.length}
            onPress={() => void run(save)}
          />
          <View>
            <MenuItem icon={Users} title="Groups and presets" onPress={() => navigate("saved")} />
            {!bulk && (
              <>
                <MenuItem
                  icon={ShieldCheck}
                  title={"Manage access · " + grants.length}
                  onPress={() => navigate("manage")}
                />
                <MenuItem icon={History} title="Sharing activity" onPress={() => navigate("activity")} />
                <MenuItem
                  icon={MessageCircle}
                  title={"Comments and requests" + (pending ? " · " + pending + " pending" : "")}
                  onPress={() => navigate("conversation")}
                />
              </>
            )}
          </View>
        </>
      )}
      {section === "saved" && (
        <>
          <Label muted size={13}>
            Save selected recipients as a group or reuse the current permissions. Passwords, dates and
            messages stay private.
          </Label>
          <Field value={label} onChangeText={setLabel} hint="Name" />
          <View style={[layout.row, { flexWrap: "wrap" }]}>
            <Action
              small
              outline
              icon={CirclePlus}
              title="Save group"
              disabled={!selected.length || !label.trim() || busy}
              onPress={() => addSaved("group")}
            />
            <Action
              small
              outline
              icon={Settings2}
              title="Save preset"
              disabled={!label.trim() || busy}
              onPress={() => addSaved("preset")}
            />
          </View>
          {contacts.saved?.map((s) => (
            <View key={s.kind + s.label} style={layout.row}>
              <View style={{ flex: 1 }}>
                <Row
                  title={s.label}
                  icon={s.kind === "group" ? Users : Settings2}
                  detail={s.kind === "group" ? s.value.length + " recipients" : "Permission preset"}
                  onPress={() => {
                    if (s.kind === "group") {
                      if (editing) load();
                      else setRecipient("");
                      setAdded(s.value);
                    } else {
                      if (
                        (!preview &&
                          (s.value.limit || s.value.seconds || !s.value.download || s.value.watermark)) ||
                        (s.value.watermark && files.some((f) => f.kind === "audio")) ||
                        (!folders && s.value.actions.some((a) => a !== "rename"))
                      )
                        return tell("This preset doesn’t fit the selection.");
                      setCustom(false);
                      configure(s.value);
                    }
                    navigate("compose");
                  }}
                />
              </View>
              <Action
                plain
                iconOnly
                title={"Delete " + s.label}
                icon={Trash2}
                onPress={() =>
                  void run(async () => {
                    await shareTool("forget", undefined, { kind: s.kind, text: s.label });
                    await refresh();
                  })
                }
              />
            </View>
          ))}
        </>
      )}
      {section === "manage" && (
        <>
          <View style={[layout.row, { flexWrap: "wrap" }]}>
            <Action
              small
              outline
              title="Copy link"
              icon={Copy}
              onPress={() => {
                Clipboard.setString(link);
                tell("Link copied.");
              }}
            />
            <Action
              small
              outline
              title="Share link"
              icon={Link2}
              onPress={() =>
                void run(async () => {
                  await Share.share({ message: link });
                })
              }
            />
          </View>
          <Label muted size={12}>
            Only recipients with access can open this link. Tap a recipient to edit permissions.
          </Label>
          {!grants.length && <Label muted>No direct recipients.</Label>}
          {grants.map((g) => (
            <View key={g.recipient_id} style={{ borderWidth: 1, borderColor: c.line, borderRadius: 16 }}>
              <Row
                icon={Users}
                title={recipientCode(g.recipient_id)}
                detail={[
                  g.permission === "editor" ? "View and edit" : "View only",
                  g.option?.paused && "Paused",
                  g.option?.disappearing && "Disappearing",
                  g.option?.starts_at && "From " + formatDate(g.option.starts_at),
                  g.protected && "Password",
                  g.once && (g.viewed ? "Viewed" : "View once"),
                  g.option?.view_limit && g.option.views + " / " + g.option.view_limit + " views",
                  g.expires_at && "Until " + formatDate(g.expires_at),
                ]
                  .filter(Boolean)
                  .join(" · ")}
                onPress={() =>
                  g.option?.disappearing
                    ? tell("Remove access before changing a disappearing share.")
                    : load(g)
                }
              />
              <View style={layout.row}>
                <Action
                  small
                  plain
                  icon={g.option?.paused ? Play : Pause}
                  title={g.option?.paused ? "Resume" : "Pause"}
                  disabled={busy}
                  onPress={() =>
                    void run(async () => {
                      await shareTool("pause", file.id, {
                        person: g.recipient_id,
                        paused: !g.option?.paused,
                      });
                      invalidateLibrary();
                      await refresh();
                    })
                  }
                />
                <Action
                  small
                  plain
                  danger
                  icon={UserMinus}
                  title="Remove"
                  disabled={busy}
                  onPress={() => revoke(g.recipient_id)}
                />
              </View>
            </View>
          ))}
          {!!grants.length && (
            <Action
              plain
              danger
              icon={UserMinus}
              title="Remove all direct access"
              onPress={() => revoke(null)}
            />
          )}
        </>
      )}
      {section === "activity" && <SharingActivity file={file} />}
      {section === "conversation" && <Conversation file={file} refresh={refresh} />}
      {section !== "compose" && !!message && (
        <Label muted size={13}>
          {message}
        </Label>
      )}
      {confirmation}
    </>
  );
}
