import { PullReveal } from "../PullReveal";
import { useScreenEvent } from "../services/screenEvents";
import React, { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, AppState, SectionList, View } from "react-native";
import { useIsFocused } from "@react-navigation/native";
import { Bell, BellOff, CircleCheck, RotateCcw, Settings, WifiOff } from "lucide-react-native";
import { activityDay, activitySections, startOfWeekWindow, unreadSections, visibleAlerts, type Activity } from "../services/activity";
import { AnimatedEmptyState } from "../AnimatedEmptyState";
import type { Props } from "../routes";
import { ProfilePageFrame } from "./ProfilePage";
import { NotificationRow, NotificationToolbar } from "./NotificationRow";
import { useOffline } from "../services/connection";
import { markInboxRead, readInbox } from "../services/inbox";
import { useWorkspace, workspace } from "../services/workspace";
import { Action, Label, layout, report, useColors } from "../ui";

export function Notifications({ navigation }: Pick<Props<"Utility">, "navigation">) {
  const account = useWorkspace(s => s.mediaAccount);
  return (
    <ProfilePageFrame navigation={navigation} headerAction={
      <Action plain iconOnly title="Notification preferences" icon={Settings}
        onPress={() => navigation.push("Utility", { page: "Notification preferences" })} />
    }>
      <Inbox key={account} account={account} />
    </ProfilePageFrame>
  );
}

function Inbox({ account }: { account?: string }) {
  const c = useColors();
  const focused = useIsFocused();
  const offline = useOffline();
  const notices = useWorkspace(s => s.notices);
  const prefs = useWorkspace(s => s.prefs);
  const legacy = useMemo(() => notices.some(n => n.createdAt === undefined), [notices]);
  const jobs = useWorkspace(s => legacy ? s.jobs : undefined);
  const [cloud, setCloud] = useState<Activity[]>([]);
  const [saving, setSaving] = useState(false);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [refresh, reload] = useState(0);
  const inboxVersion = useScreenEvent("inbox");
  const start = startOfWeekWindow(new Date());
  const request = useMemo(() => account && focused && !offline ? { account, start, refresh, inboxVersion } : undefined,
    [account, focused, offline, start, refresh, inboxVersion]);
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

  const sections = useMemo(() => activitySections([...notices, ...visibleAlerts(cloud, prefs)], jobs ?? [], new Date(), start),
    [notices, cloud, jobs, start, prefs]);
  const unread = useMemo(() => unreadSections(sections), [sections]);
  const unreadItems = useMemo(() => unread.flatMap(section => section.data), [unread]);
  const cloudIds = useMemo(() => new Set(cloud.map(item => item.id)), [cloud]);
  const blocked = saving || pending;
  const canMarkAll = unreadItems.length > 0 && !failed && !(offline && unreadItems.some(n => cloudIds.has(n.id)));
  async function markRead(items: Activity[]) {
    if (blocked || account !== useWorkspace.getState().mediaAccount) return;
    setSaving(true);
    try {
      const local = new Set(items.filter(n => !cloudIds.has(n.id)).map(n => n.id));
      if (local.size) await workspace.markRead(local);
      const ids = items.filter(n => cloudIds.has(n.id)).map(n => n.id);
      if (ids.length && account && !offline && account === useWorkspace.getState().mediaAccount) {
        await markInboxRead(account, ids);
        const marked = new Set(ids);
        setCloud(rows => rows.map(n => marked.has(n.id) ? { ...n, read: true } : n));
      }
    } catch (error) { report(error); }
    finally { setSaving(false); }
  }

  return (
    <PullReveal><SectionList
      style={{ flex: 1 }}
      contentContainerStyle={{ flexGrow: 1, width: "100%", maxWidth: 800, alignSelf: "center", paddingHorizontal: 22, paddingTop: 12, paddingBottom: 40 }}
      sections={unreadOnly ? unread : sections}
      keyExtractor={notice => notice.id}
      stickySectionHeadersEnabled={false}
      refreshing={pending && refresh > 0}
      onRefresh={saving || offline ? undefined : () => reload(n => n + 1)}
      ListHeaderComponent={
        <View style={{ gap: 12 }}>
          <Label strong size={28}>Notifications</Label>
          <NotificationToolbar unreadOnly={unreadOnly} select={setUnreadOnly} count={unreadItems.length}
            markAll={canMarkAll ? () => void markRead(unreadItems) : undefined} busy={blocked} />
          {offline && !!sections.length && <Label muted size={13}>Offline · Cloud notifications may be out of date.</Label>}
          {failed && !!sections.length && (
            <Action small plain icon={RotateCcw} title="Couldn’t refresh cloud alerts. Retry" onPress={() => reload(n => n + 1)} />
          )}
        </View>
      }
      ListEmptyComponent={
        pending ? <ActivityIndicator style={{ marginTop: 56 }} color={c.accent} /> :
        failed ? (
          <AnimatedEmptyState icon={BellOff} title="Couldn’t load notifications" detail="Try refreshing your cloud alerts.">
            <Action outline icon={RotateCcw} title="Retry" onPress={() => reload(n => n + 1)} />
          </AnimatedEmptyState>
        ) : offline ? (
          <AnimatedEmptyState icon={WifiOff} title="You’re offline" detail="Reconnect to check for new cloud notifications." />
        ) : unreadOnly ? (
          <AnimatedEmptyState icon={CircleCheck} title="You’re all caught up" detail="No unread notifications in the last 7 days." />
        ) : (
          <AnimatedEmptyState icon={Bell} title="No recent notifications"
            detail="Transfers, sharing updates and storage alerts from the last 7 days appear here." />
        )
      }
      renderSectionHeader={({ section }) => (
        <View style={[layout.row, { paddingTop: 20, paddingBottom: 9 }]}>
          <View style={{ flex: 1 }}><Label strong size={16}>{activityDay(section.data[0].createdAt, new Date())}</Label></View>
          <Label muted size={12}>{section.data.length}</Label>
        </View>
      )}
      renderItem={({ item, index, section }) => (
        <NotificationRow item={item} first={index === 0} last={index === section.data.length - 1}
          markRead={!item.read && !blocked && !(offline && cloudIds.has(item.id))
            ? () => void markRead([item]) : undefined} />
      )}
    /></PullReveal>
  );
}
