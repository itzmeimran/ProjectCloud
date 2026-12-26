import { useScreenEvent } from "../services/screenEvents";
import React, { useCallback, useEffect, useState } from "react";
import { View } from "react-native";
import { Ban, Check, Clock, Flag, LogOut, Pencil, RefreshCw, Send, X } from "lucide-react-native";
import { Action, ButtonSurface, Field, Label, MenuItem, layout, report, useColors } from "../ui";
import { useConfirmation } from "../ConfirmationSheet";
import { invalidateLibrary } from "../services/library";
import { shareTool } from "../services/shareTools";
import type { sharedDetail } from "../services/sharing";
import { recipientCode } from "../services/recipientCode";
import { formatDate } from "../dates";
import type { Entry } from "./model";

type History = {
  people?: { recipient_id: string; opens: number; last_seen?: string; active_until?: string }[];
  events?: { recipient_id: string; event: string; occurred_at: string }[];
};
type Message = {
  id: string;
  kind: string;
  author: string;
  created_at: string;
  content: string;
  decision?: string;
};
const when = (date: string) =>
  formatDate(date) +
  " · " +
  new Date(date).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
export function SharingActivity({ file }: { file: Entry }) {
  const [history, set] = useState<History>();
  const [now, tick] = useState(Date.now);
  const shareVersion = useScreenEvent("shares");
  const load = useCallback(
    () =>
      shareTool<History>("history", file.id)
        .then((h) => {
          set(h);
          tick(Date.now());
        })
        .catch(report),
    [file.id],
  );
  useEffect(() => {
    void load();
  }, [load, shareVersion]);
  return (
    <>
      <Label strong>Viewed by</Label>
      {history?.people?.map((person) => (
        <View key={person.recipient_id} style={{ gap: 4 }}>
          <Label strong size={14}>
            {recipientCode(person.recipient_id)}
          </Label>
          <Label muted size={13}>
            {person.active_until && Date.parse(person.active_until) > now ? "Viewing now · " : ""}
            {person.opens ? person.opens + (person.opens === 1 ? " open" : " opens") : "Unopened"}
            {person.last_seen ? " · " + when(person.last_seen) : ""}
          </Label>
        </View>
      ))}
      {history && !history.people?.length && <Label muted>No direct recipients.</Label>}
      <Label strong>Recent activity</Label>
      <Label muted size={12}>
        Counts reflect recorded previews. Download authorization doesn’t confirm a completed transfer.
      </Label>
      {history?.events?.map((event, i) => (
        <View key={i} style={{ gap: 3 }}>
          <Label size={14}>
            {event.event} · {recipientCode(event.recipient_id)}
          </Label>
          <Label size={12} muted>
            {when(event.occurred_at)}
          </Label>
        </View>
      ))}
      <Action small plain icon={RefreshCw} title="Refresh activity" onPress={load} />
    </>
  );
}

export function Conversation({
  file,
  detail,
  refresh,
  close,
}: {
  file: Entry;
  detail?: Awaited<ReturnType<typeof sharedDetail>>;
  refresh?: () => Promise<void>;
  close?: () => void;
}) {
  const [feed, set] = useState<Message[]>([]);
  const [text, write] = useState("");
  const [busy, wait] = useState(false);
  const [feedback, tell] = useState("");
  const { confirm, confirmation } = useConfirmation();
  const c = useColors(),
    received = file.shared === "with";
  const shareVersion = useScreenEvent("shares");
  const load = useCallback(() => shareTool<Message[]>("feed", file.id).then(set).catch(report), [file.id]);
  useEffect(() => {
    void load();
  }, [load, shareVersion]);
  async function send(op: string, args: Record<string, unknown> = {}) {
    if (busy) return;
    wait(true);
    tell("");
    try {
      await shareTool(op, file.id, args);
      if (op === "decide" || ["edit", "extend", "again"].includes(String(args.kind))) invalidateLibrary();
      if (op === "leave" || op === "block") {
        invalidateLibrary();
        close?.();
        return;
      }
      if (args.kind === "comment") write("");
      if (args.kind === "report") tell("Report recorded for review.");
      await load();
      await refresh?.();
    } catch (e) {
      tell(e instanceof Error ? e.message : "Please try again.");
    } finally {
      wait(false);
    }
  }
  const post = (kind: string, content: string) => void send("post", { kind, text: content });
  return (
    <>
      {!detail?.options?.disappearing && (
        <>
          {received && detail && !detail.inherited && (
            <View>
              {detail.permission === "viewer" && !detail.once && (
                <MenuItem
                  icon={Pencil}
                  title="Request edit access"
                  disabled={busy}
                  onPress={() => post("edit", "Request to rename")}
                />
              )}
              {detail.expiresAt && (
                <MenuItem
                  icon={Clock}
                  title="Request 7 more days"
                  disabled={busy}
                  onPress={() => post("extend", "Extend access by 7 days")}
                />
              )}
            </View>
          )}
          <Field
            hint="Comment"
            placeholder="Visible to everyone with access"
            value={text}
            onChangeText={write}
          />
          <View style={[layout.row, { gap: 4, flexWrap: "wrap" }]}>
            {["👍", "❤️", "👏", "✅"].map((emoji) => (
              <ButtonSurface
                key={emoji}
                disabled={busy}
                accessibilityLabel={"React " + emoji}
                style={{ backgroundColor: c.tint, borderRadius: 14, padding: 10 }}
                onPress={() => post("reaction", emoji)}
              >
                <Label>{emoji}</Label>
              </ButtonSurface>
            ))}
            <Action
              iconOnly
              primary
              icon={Send}
              disabled={busy || !text.trim() || text.length > 500}
              title="Post comment"
              onPress={() => post("comment", text.trim())}
            />
            <Action plain iconOnly icon={RefreshCw} title="Refresh comments" onPress={load} />
          </View>
        </>
      )}
      {!!feedback && <Label muted>{feedback}</Label>}
      {!detail?.options?.disappearing &&
        feed.map((m) => (
          <View key={m.id} style={{ borderTopWidth: 1, borderColor: c.line, paddingTop: 10, gap: 6 }}>
            <Label muted size={12}>
              {recipientCode(m.author)} · {when(m.created_at)}
            </Label>
            <Label size={14}>
              {m.content}
              {m.decision ? " · " + m.decision : ""}
            </Label>
            {!received && !m.decision && ["edit", "extend", "again"].includes(m.kind) && (
              <View style={layout.row}>
                <Action
                  small
                  outline
                  icon={Check}
                  title="Approve"
                  disabled={busy}
                  onPress={() => void send("decide", { id: m.id, approve: true })}
                />
                <Action
                  small
                  plain
                  icon={X}
                  title="Decline"
                  disabled={busy}
                  onPress={() => void send("decide", { id: m.id, approve: false })}
                />
              </View>
            )}
          </View>
        ))}
      {received && (
        <View>
          {!detail?.inherited && (
            <MenuItem
              icon={LogOut}
              title="Leave shared item"
              onPress={() =>
                confirm(
                  "leave",
                  "Leave shared item?",
                  "Remove your direct access to this item?",
                  () => void send("leave"),
                )
              }
            />
          )}
          <MenuItem
            icon={Flag}
            title="Report inappropriate file"
            onPress={() =>
              confirm("report", "Report file?", "Record a private report for review.", () =>
                post("report", "Inappropriate file"),
              )
            }
          />
          <MenuItem
            icon={Ban}
            danger
            title="Block sender"
            onPress={() =>
              confirm(
                "block",
                "Block sender?",
                "Hide all shares from this owner and block new ones.",
                () => void send("block"),
              )
            }
          />
        </View>
      )}
      {confirmation}
    </>
  );
}
