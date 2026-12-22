import React, { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, AppState, SectionList, View } from "react-native";
import { useIsFocused } from "@react-navigation/native";
import { MailCheck } from "lucide-react-native";
import { activitySections, startOfWeekWindow, type Activity } from "../services/activity";
import { useOffline } from "../services/connection";
import { markInboxRead, readInbox } from "../services/inbox";
import { useWorkspace, workspace } from "../services/workspace";
import { Action, Label, layout, report, useColors } from "../ui";

const clock = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" });

export function Notifications() {
  const account = useWorkspace(s => s.mediaAccount);
  return <Inbox key={account} account={account} />;
}

function Inbox({ account }: { account?: string }) {
  const c = useColors();
  const focused = useIsFocused();
  const offline = useOffline();
  const notices = useWorkspace(s => s.notices);
  const legacy = useMemo(() => notices.some(n => n.createdAt === undefined), [notices]);
  const jobs = useWorkspace(s => legacy ? s.jobs : undefined);
  const [cloud, setCloud] = useState<Activity[]>([]);
  const [saving, setSaving] = useState(false);
  const [refresh, reload] = useState(0);
  const start = startOfWeekWindow(new Date());
  const request = useMemo(() => account && focused && !offline ? { account, start, refresh } : undefined,
    [account, focused, offline, start, refresh]);
  const [result, setResult] = useState<{ request: NonNullable<typeof request>; failed: boolean }>();
  const pending = !!request && request !== result?.request;
  const failed = !!request && request === result?.request && result.failed;

  useEffect(() => {
    if (!focused) return;
    function resume() {
      reload(value => value + 1);
    }
    const now = new Date();
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const timer = setTimeout(resume, midnight.getTime() - now.getTime());
    const listener = AppState.addEventListener("change", state => { if (state === "active") resume(); });
    return () => { clearTimeout(timer); listener.remove(); };
  }, [focused, start]);

  useEffect(() => {
    if (!request) return;
    const controller = new AbortController();
    readInbox(request.account, request.start, controller.signal).then(rows => {
      if (controller.signal.aborted) return;
      setCloud(rows);
      setResult({ request, failed: false });
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ request, failed: true });
    });
    return () => controller.abort();
  }, [request]);

  const sections = useMemo(() => activitySections([...notices, ...cloud], jobs ?? [], new Date(), start),
    [notices, cloud, jobs, start]);
  const unread = sections.some(section => section.data.some(n => !n.read));
  async function markRead() {
    if (saving || account !== useWorkspace.getState().mediaAccount) return;
    setSaving(true);
    try {
      await workspace.markRead();
      if (account && !offline) {
        const ids = cloud.filter(n => !n.read).map(n => n.id);
        await markInboxRead(account, ids);
        const marked = new Set(ids);
        setCloud(rows => rows.map(n => marked.has(n.id) ? { ...n, read: true } : n));
      }
    } catch (error) { report(error); }
    finally { setSaving(false); }
  }

  return (
    <SectionList
      style={{ flex: 1, backgroundColor: c.bg }}
      contentContainerStyle={{ flexGrow: 1, width: "100%", maxWidth: 800, alignSelf: "center", paddingHorizontal: 22, paddingBottom: 24 }}
      sections={sections}
      keyExtractor={notice => notice.id}
      stickySectionHeadersEnabled={false}
      refreshing={pending && refresh > 0}
      onRefresh={() => reload(n => n + 1)}
      ListHeaderComponent={
        failed && !offline ? <Action small plain title="Couldn’t load cloud alerts. Retry" onPress={() => reload(n => n + 1)} />
        : unread && !(offline && cloud.some(n => !n.read)) ? <View style={{ alignItems: "flex-end" }}>
          <Action small plain icon={MailCheck} title="Mark all read" disabled={saving || pending} onPress={markRead} />
        </View> : undefined
      }
      ListEmptyComponent={pending ? <ActivityIndicator style={{ marginTop: 56 }} color={c.accent} />
        : failed && !offline ? undefined : (
          <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 12 }}>
            <Label muted center>No activities in the last 7 days</Label>
          </View>
        )}
      renderSectionHeader={({ section }) => (
        <View style={{ paddingTop: 14, paddingBottom: 10 }}>
          <Label strong size={15}>{section.title}</Label>
        </View>
      )}
      renderItem={({ item, index, section }) => {
        const last = index === section.data.length - 1;
        return (
          <View style={[layout.row, {
            backgroundColor: c.card, borderColor: c.line, borderWidth: 1, borderTopWidth: index ? 0 : 1,
            borderTopLeftRadius: index ? 0 : 12, borderTopRightRadius: index ? 0 : 12,
            borderBottomLeftRadius: last ? 12 : 0, borderBottomRightRadius: last ? 12 : 0,
            paddingHorizontal: 12, paddingVertical: 14, gap: 9,
          }]}>
            <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: item.read ? "transparent" : c.accent }} />
            <View style={{ flex: 1 }}><Label size={13} strong={!item.read}>{item.text}</Label></View>
            <Label muted size={11}>{clock.format(item.createdAt)}</Label>
          </View>
        );
      }}
    />
  );
}
