import { useScreenEvent } from "../services/screenEvents";
import React, { useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import { Clock, UserCheck } from "lucide-react-native";
import { ButtonSurface, Label, Row, Sheet, report, useColors } from "../ui";
import { formatDate } from "../dates";
import { recipientCode } from "../services/recipientCode";
import { shareFlags, shareTool, type ShareFlag } from "../services/shareTools";
import type { Entry } from "./model";
import { invalidateLibrary, useLibraryRevision, visitedEntries } from "../services/library";

export function useShareBadges(enabled: boolean, files: Entry[]) {
  const ids = enabled ? files.map((f) => f.id).join(",") : "";
  const [badges, set] = useState(new Map<string, string>());
  const revision = useLibraryRevision() + useScreenEvent("shares");
  useEffect(() => {
    if (!ids) return;
    let alive = true;
    void shareFlags(ids.split(","))
      .then((rows) => {
        if (!alive) return;
        const tags = new Map<string, Set<string>>();
        for (const row of rows) {
          const labels = tags.get(row.item_id) ?? new Set<string>();
          for (const value of badgeLabels(row)) if (value) labels.add(value);
          tags.set(row.item_id, labels);
        }
        set(new Map(Array.from(tags, ([id, labels]) => [id, Array.from(labels).join(" · ")])));
      })
      .catch(report);
    return () => {
      alive = false;
    };
  }, [ids, revision]);
  return badges;
}
function badgeLabels(f: ShareFlag) {
  return [
    f.paused && "Paused",
    f.starts_at && Date.parse(f.starts_at) > Date.now() && "Scheduled",
    f.password && "Password",
    f.once_only && "View once",
    f.view_limit && f.view_limit + " views",
    f.duration_seconds && "Timed",
    f.watermark && "Watermark",
    f.restricted && "No download",
  ];
}
type Past = { item_id: string; recipient_id: string; owner_id: string; name?: string; expires_at: string };
export function ShareFilters({
  sent,
  value,
  choose,
  manage,
}: {
  sent: boolean;
  value: string;
  choose: (filter: string) => void;
  manage: (file: Entry) => void;
}) {
  const c = useColors();
  const [panel, show] = useState("");
  const [expired, setExpired] = useState<Past[]>([]);
  const [blocked, setBlocked] = useState<string[]>([]);
  const [feedback, tell] = useState("");
  const shareVersion = useScreenEvent("shares");
  useEffect(() => {
    if (!panel) return;
    let alive = true;
    if (panel === "Expired") {
      void shareTool<Past[]>("expired", undefined, { kind: sent ? "sent" : "received" })
        .then(rows => { if (alive) setExpired(rows); }).catch(report);
    } else {
      void shareTool<{ blocked?: string[] }>("contacts")
        .then(rows => { if (alive) setBlocked(rows.blocked ?? []); }).catch(report);
    }
    return () => { alive = false; };
  }, [panel, sent, shareVersion]);
  async function renew(row: Past) {
    if (sent) {
      const [file] = await visitedEntries(row.owner_id, [row.item_id], new AbortController().signal);
      if (!file) return tell("This item is no longer available.");
      show("");
      manage(file);
    } else {
      await shareTool("post", row.item_id, { kind: "extend", text: "Extend access by 7 days" });
      tell("Extension requested.");
    }
  }
  async function open(name: string) {
    tell("");
    setExpired([]);
    setBlocked([]);
    show(name);
  }
  return (
    <>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
        {[
          "All",
          "Unopened",
          ...(sent ? [] : ["Viewed"]),
          "Viewing now",
          "Expiring soon",
          "Expired",
          "Protected",
          "Requests",
          ...(sent ? [] : ["Blocked"]),
        ].map((name) => (
          <ButtonSurface
            key={name}
            accessibilityRole="button"
            accessibilityState={{ selected: value === name }}
            onPress={() =>
              name === "Expired" || name === "Blocked" ? void open(name).catch(report) : choose(name)
            }
            style={{
              paddingHorizontal: 13,
              paddingVertical: 10,
              borderRadius: 18,
              backgroundColor: value === name ? c.tint : c.card,
              borderWidth: 1,
              borderColor: value === name ? c.accent : c.line,
            }}
          >
            <Label strong={value === name} muted={value !== name} size={12}>
              {name}
            </Label>
          </ButtonSurface>
        ))}
      </ScrollView>
      {!!panel && (
        <Sheet
          dense
          title={panel === "Expired" ? "Expired shares" : "Blocked senders"}
          close={() => show("")}
        >
          {!!feedback && <Label muted>{feedback}</Label>}
          {panel === "Expired" ? (
            <>
              {!expired.length && <Label muted>No expired shares.</Label>}
              {expired.map((row) => (
                <View key={row.item_id + row.recipient_id}>
                  <Row
                    icon={Clock}
                    title={row.name || "From " + recipientCode(row.owner_id)}
                    detail={
                      formatDate(row.expires_at) +
                      (sent ? " · " + recipientCode(row.recipient_id) : " · Request 7 more days")
                    }
                    onPress={() => void renew(row).catch(report)}
                  />
                </View>
              ))}
            </>
          ) : (
            <>
              {!blocked.length && <Label muted>No blocked senders.</Label>}
              {blocked.map((person) => (
                <Row
                  key={person}
                  icon={UserCheck}
                  title={recipientCode(person)}
                  detail="Unblock sender"
                  onPress={() =>
                    void shareTool("unblock", undefined, { person })
                      .then(() => {
                        invalidateLibrary();
                        return open("Blocked");
                      })
                      .catch(report)
                  }
                />
              ))}
            </>
          )}
        </Sheet>
      )}
    </>
  );
}
