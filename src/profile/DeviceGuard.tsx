import { useScreenEvent } from "../services/screenEvents";
import { formatDate } from "../dates";
import React, { useEffect, useState } from "react";
import { View } from "react-native";
import { ShieldCheck, ShieldAlert } from "lucide-react-native";
import { api } from "../services/supabase";
import { Action, Label, report } from "../ui";
import { ConfirmationSheet } from "../ConfirmationSheet";
import { SettingsStatus } from "./SettingsGroup";

type State = { expires: string | null; requests: string[] };
export function DeviceGuard() {
  const [value, set] = useState<State>();
  const [target, ask] = useState<string>();
  const [busy, wait] = useState(false);
  const revision = useScreenEvent("devices");
  useEffect(() => {
    let active = true;
    void api
      .rpc("cloud_device_control", { op: "status" })
      .then(({ data, error }) => {
        if (active && !error) set(data);
      });
    return () => {
      active = false;
    };
  }, [revision]);
  if (!value) return null;
  const enabled = !!value.expires;
  const title = enabled
    ? "Turn off device approval"
    : "Require approval for 7 days";
  async function apply() {
    if (busy || !target) return;
    wait(true);
    try {
      const toggle = target === "toggle";
      const { data, error } = await api.rpc("cloud_device_control", {
        op: toggle ? (enabled ? "disable" : "enable") : "approve",
        target: toggle ? null : target,
      });
      if (error) throw Error(error.message);
      set(data);
      ask(undefined);
    } catch (e) {
      report(e);
    } finally {
      wait(false);
    }
  }
  return (
    <View style={{ gap: 10 }}>
      <Label strong>Trusted device approval</Label>
      <Label muted size={13}>
        {enabled
          ? "Active until " +
            formatDate(value.expires!) +
            ". Refresh this page to see requests."
          : "Use this session to approve access to your workspace on other devices."}
      </Label>
      <Action
        small
        outline
        icon={ShieldCheck}
        title={title}
        onPress={() => ask("toggle")}
      />
      {value.requests.length > 0 && (
        <SettingsStatus
          icon={ShieldAlert}
          tone="attention"
          title="New sign-in requests"
          detail="Only approve a code shown on your own device. Sign out other sessions if you didn’t initiate these requests."
        />
      )}
      {value.requests.map((t) => (
        <Action
          key={t}
          icon={ShieldCheck}
          title={"Review " + t.slice(0, 8)}
          onPress={() => ask(t)}
        />
      ))}
      {target && (
        <ConfirmationSheet
          danger={target === "toggle" && enabled}
          icon={ShieldCheck}
          title={
            target === "toggle"
              ? title + "?"
              : "Approve " + target.slice(0, 8) + "?"
          }
          message={
            target !== "toggle"
              ? "Confirm that the code matches the device you are signing in on."
              : enabled
                ? "Existing verified sessions will regain workspace access."
                : "All other sessions will need approval. If you sign out or lose this session, you may have to wait seven days to regain access."
          }
          confirmLabel={
            target === "toggle" ? (enabled ? "Turn off" : "Enable") : "Approve"
          }
          busy={busy}
          onCancel={() => ask(undefined)}
          onConfirm={apply}
        />
      )}
    </View>
  );
}
