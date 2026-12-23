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
  last_refresh: string | null;
};

const date = new Intl.DateTimeFormat(undefined, {
  day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit",
});

function DeviceCard({ session }: { session: DeviceSession }) {
  const c = useColors();
  const current = session.is_current;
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
          {current && <View style={[layout.row, { borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3, gap: 5, backgroundColor: c.tint }]}>
            <View style={{ height: 7, width: 7, borderRadius: 4, backgroundColor: "#16966e" }} />
            <Label strong size={11}>Active now</Label>
          </View>}
        </View>
        {android && <Label muted size={13}>Android {android.Release}</Label>}
        <Label muted size={13}>Signed in {date.format(Date.parse(session.signed_in_at))}</Label>
        {!current && session.last_refresh && <Label muted size={13}>Last refresh {date.format(Date.parse(session.last_refresh))}</Label>}
      </View>
    </View>
  );
}

export function ConnectedDevices({ navigation }: Pick<Props<"Utility">, "navigation">) {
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
        const sessions: DeviceSession[] = checked(await api.rpc("cloud_connected_devices").abortSignal(controller.signal));
        if (!controller.signal.aborted) setResult({ account: account!, revision, sessions });
      } catch {
        if (!controller.signal.aborted) setResult({ account: account!, revision });
      }
    }
    void load();
    return () => { controller.abort(); listener.remove(); };
  }, [account, focused, offline, revision]);
  const loading = !offline && !!account && (result?.account !== account || result.revision !== revision);
  const rows = result?.account === account ? result?.sessions : undefined;
  const current = rows?.find(row => row.is_current);
  const others = rows?.filter(row => !row.is_current) ?? [];
  return (
    <ProfilePage title="Connected devices" navigation={navigation}>
      <View style={{ gap: 16, paddingBottom: 24 }}>
        <View style={[layout.row, { justifyContent: "space-between" }]}>
          <Label strong size={16}>This device</Label>
          <Action small plain icon={RefreshCw} title="Refresh" disabled={loading || offline} onPress={refresh} />
        </View>
        {offline ? <SettingsStatus icon={WifiOff} tone="attention" title="You’re offline"
          detail="Reconnect to check your sessions." />
          : loading ? <ActivityIndicator color={c.accent} accessibilityLabel="Checking sessions" />
          : !current ? <SettingsStatus icon={ShieldAlert} tone="attention" title="Couldn’t verify sessions"
            detail="Refresh to try again." /> : <>
            <DeviceCard session={current} />
            <Label strong size={16}>Other sessions ({others.length})</Label>
            {!others.length ? <Label muted size={14}>No other sessions found.</Label> : <>
              {others.map((session, index) => <DeviceCard key={session.signed_in_at + index} session={session} />)}
              <Label muted size={13}>A refresh shows when a session renewed access. It can happen in the background.</Label>
              <SignOutOthers onSuccess={refresh} />
            </>}
          </>}
        <SettingsGroup title="Account security">
          <SettingsRow icon={KeyRound} title="Change password"
            onPress={() => navigation.push("Utility", { page: "Change password" })} />
        </SettingsGroup>
      </View>
    </ProfilePage>
  );
}
