import {DeviceGuard} from "./DeviceGuard";
import React, { useEffect, useState } from "react";
import { ActivityIndicator, AppState, Platform, View } from "react-native";
import { useIsFocused } from "@react-navigation/native";
import { KeyRound, Monitor, RefreshCw, ShieldAlert, Smartphone, WifiOff } from "lucide-react-native";
import type { Props } from "../routes";
import { useOffline } from "../services/connection";
import { api, checked } from "../services/supabase";
import { useWorkspace } from "../services/workspace";
import { Action, Label, layout, useColors } from "../ui";
import { ProfilePage } from "./ProfilePage";
import { SettingsGroup, SettingsRow, SettingsStatus } from "./SettingsGroup";
import { SignOutOthers } from "./SignOutOthers";

type DeviceSession = {
  is_current: boolean;
  platform: string;
  signed_in_at: string;
  last_refresh?: string | null;
  ended?: boolean;
};

const date = new Intl.DateTimeFormat(undefined, {
  day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit",
});
const time = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

function DeviceCard({ session }: { session: DeviceSession }) {
  const c = useColors();
  const current = session.is_current;
  const history = session.ended !== undefined;
  const badge = current ? "Active now" : session.ended ? "Ended" : "Signed in";
  const android = current && Platform.OS === "android" ? Platform.constants : undefined;
  const name = android?.Model || session.platform;
  const Icon = android || ["Android", "iOS"].includes(session.platform) ? Smartphone : Monitor;
  return (
    <View style={[layout.row, { padding: 16, borderRadius: 18, borderWidth: 1,
      borderColor: c.line, backgroundColor: c.card, alignItems: "flex-start" }]}>
      <View style={{ width: 42, height: 42, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: c.tint }}>
        <Icon color={c.accent} size={22} />
      </View>
      <View style={{ flex: 1, gap: 5 }}>
        <View style={[layout.row, { flexWrap: "wrap", gap: 8 }]}>
          <Label strong size={16}>{name}</Label>
          {(current || history) && <View style={[layout.row, { borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3, gap: 5, backgroundColor: session.ended ? c.bg : c.tint }]}>
            <View style={{ height: 7, width: 7, borderRadius: 4, backgroundColor: current ? "#16966e" : session.ended ? c.muted : c.accent }} />
            <Label strong size={11}>{badge}</Label>
          </View>}
        </View>
        {android && <Label muted size={13}>Android {android.Release}</Label>}
        <Label muted size={13}>Signed in {(history ? time : date).format(Date.parse(session.signed_in_at))}</Label>
        {!current && session.last_refresh && <Label muted size={13}>Last refresh {date.format(Date.parse(session.last_refresh))}</Label>}
      </View>
    </View>
  );
}

function LoginTimeline({ rows }: { rows: DeviceSession[] }) {
  const groups = new Map<string, DeviceSession[]>();
  for (const row of rows) {
    const label = new Date(row.signed_in_at).toLocaleDateString(undefined, {
      weekday: "short", month: "short", day: "numeric", year: "numeric",
    });
    const group = groups.get(label);
    if (group) group.push(row);
    else groups.set(label, [row]);
  }
  return <>
    <Label muted size={13}>Up to 50 recorded sign-ins, shown in your local time. A device can appear more than once.</Label>
    {Array.from(groups, ([label, sessions]) => (
      <View key={label} style={{ gap: 10 }}>
        <Label muted strong size={13}>{label}</Label>
        {sessions.map((session, index) => <DeviceCard key={session.signed_in_at + index} session={session} />)}
      </View>
    ))}
  </>;
}

export function ConnectedDevices({ navigation, history = false }: Pick<Props<"Utility">, "navigation"> & { history?: boolean }) {
  const account = useWorkspace(s => s.mediaAccount);
  const offline = useOffline();
  const focused = useIsFocused();
  const c = useColors();
  const [revision, reload] = useState(0);
  const [result, setResult] = useState<{ account: string; revision: number; sessions?: DeviceSession[] }>();
  const refresh = () => reload(value => value + 1);
  useEffect(() => {
    if (!account || offline || !focused) return;
    const controller = new AbortController();
    const listener = AppState.addEventListener("change", state => {
      if (state === "active") reload(value => value + 1);
    });
    async function load() {
      try {
        if (history) checked(await api.rpc("cloud_record_login").abortSignal(controller.signal));
        const sessions: DeviceSession[] = checked(await api.rpc(history ? "cloud_login_activity" : "cloud_connected_devices").abortSignal(controller.signal));
        if (!controller.signal.aborted) setResult({ account: account!, revision, sessions });
      } catch {
        if (!controller.signal.aborted) setResult({ account: account!, revision });
      }
    }
    void load();
    return () => { controller.abort(); listener.remove(); };
  }, [account, focused, offline, revision, history]);
  const loading = !offline && !!account && (result?.account !== account || result.revision !== revision);
  const rows = result?.account === account ? result?.sessions : undefined;
  const current = rows?.find(row => row.is_current);
  const others = rows?.filter(row => !row.is_current) ?? [];
  return (
    <ProfilePage title={history ? "Login activity" : "Connected devices"} navigation={navigation}>
      <View style={{ gap: 16, paddingBottom: 24 }}>
        <View style={[layout.row, { justifyContent: "space-between" }]}>
          <Label strong size={16}>{history ? "Recent sign-ins" : "This device"}</Label>
          <Action small plain icon={RefreshCw} title="Refresh" disabled={loading || offline} onPress={refresh} />
        </View>
        {offline ? <SettingsStatus icon={WifiOff} tone="attention" title="You’re offline"
          detail="Reconnect to check your sessions." />
          : loading ? <ActivityIndicator color={c.accent} accessibilityLabel="Checking sessions" />
          : history && rows?.length ? <LoginTimeline rows={rows} />
          : !current ? <SettingsStatus icon={ShieldAlert} tone="attention" title="Couldn’t verify sessions"
            detail="Refresh to try again." /> : <>
            <DeviceCard session={current} />
            <DeviceGuard key={account+":"+revision}/>
            <Label strong size={16}>Other sessions ({others.length})</Label>
            {!others.length ? <Label muted size={14}>No other sessions found.</Label> : <>
              {others.map((session, index) => <DeviceCard key={session.signed_in_at + index} session={session} />)}
              <Label muted size={13}>A refresh shows when a session renewed access. It can happen in the background.</Label>
              <SignOutOthers onSuccess={refresh} />
            </>}
          </>}
        <SettingsGroup title="Account security">
          {history && <SettingsRow icon={Monitor} title="Connected devices" detail="Review sessions or sign out other devices."
            onPress={() => navigation.push("Utility", { page: "Connected devices" })} />}
          <SettingsRow icon={KeyRound} title="Change password"
            onPress={() => navigation.push("Utility", { page: "Change password" })} />
        </SettingsGroup>
      </View>
    </ProfilePage>
  );
}
