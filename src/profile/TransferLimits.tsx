import React, { useState } from "react";
import { View } from "react-native";
import { Clock, Check, Gauge } from "lucide-react-native";
import { Action, Label, layout, report } from "../ui";
import { useWorkspace, workspace } from "../services/workspace";
import { limits, windows, rates } from "../library/transferLimits";
import { formatSize } from "../library/model";
import { SettingsGroup } from "./SettingsGroup";

export function TransferLimits() {
  const prefs = useWorkspace((s) => s.prefs);
  const [busy, set] = useState(false);
  const current = limits(prefs);
  function choose(prefix: string, values: number[], next: number) {
    const changed = { ...useWorkspace.getState().prefs };
    for (const v of values) changed[prefix + v] = next === v;
    set(true);
    workspace
      .preferences({ prefs: changed })
      .catch(report)
      .finally(() => set(false));
  }
  return (
    <SettingsGroup title="Schedule and data usage">
      <View style={{ padding: 16, gap: 10 }}>
        <Label strong size={14}>
          Automatic backup hours
        </Label>
        <View style={[layout.row, { flexWrap: "wrap" }]}>
          {windows.map(({ name }, i) => (
            <Action
              key={name}
              small
              disabled={busy}
              title={name}
              primary={name === current.name}
              outline={name !== current.name}
              icon={name === current.name ? Check : Clock}
              onPress={() =>
                choose(
                  "window",
                  windows.map((_, j) => j),
                  i,
                )
              }
            />
          ))}
        </View>
        <Label muted size={12}>
          Local time. New backup parts wait outside these hours. Manual uploads continue.
        </Label>
        <Label strong size={14}>
          Mobile upload limit
        </Label>
        <View style={[layout.row, { flexWrap: "wrap" }]}>
          {rates.map((r) => (
            <Action
              key={r}
              small
              disabled={busy}
              title={r ? formatSize(r) + "/s" : "Unlimited"}
              primary={r === current.rate}
              outline={r !== current.rate}
              icon={r === current.rate ? Check : Gauge}
              onPress={() => choose("rate", rates, r)}
            />
          ))}
        </View>
        <Label muted size={12}>
          Shared across mobile uploads and unidentified routes. Confirmed Wi-Fi is exempt.
        </Label>
      </View>
    </SettingsGroup>
  );
}
