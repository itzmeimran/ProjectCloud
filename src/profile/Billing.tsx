import React, { useState } from "react";
import { CheckCircle, CreditCard } from "lucide-react-native";
import { View } from "react-native";
import { Action, Label, layout, Page, report, useColors } from "../ui";
import { Props } from "../routes";
import { workspace } from "../services/workspace";

export function Billing({ route, navigation }: Props<"Billing">) {
  const [complete, setComplete] = useState(false);
  const [busy, setBusy] = useState(false);
  const c = useColors();
  const { gb } = route.params;
  async function pay() {
    setBusy(true);
    try {
      await workspace.preferences({ plan: gb });
      setComplete(true);
    } catch (error) {
      report(error);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Page>
      {complete ? (
        <>
          <CheckCircle color={c.accent} size={38} />
          <Label strong size={28}>
            Your plan is ready
          </Label>
          <Label>{gb} GB is now available in this workspace.</Label>
          <Action
            primary
            title="View storage"
            onPress={() => navigation.replace("Utility", { page: "Storage" })}
          />
        </>
      ) : (
        <>
          <Label strong size={28}>
            Billing
          </Label>
          <View style={[layout.card, { backgroundColor: c.card }]}>
            <CreditCard color={c.accent} />
            <Label strong size={20}>
              {gb} GB of storage
            </Label>
            <Label>
              Monthly total ·{" "}
              {gb === 500 ? "$4.99" : gb === 2000 ? "$12.99" : "$0"}
            </Label>
            <Label muted>
              Sample card ending in 4242. This payment is simulated.
            </Label>
          </View>
          <Action
            primary
            disabled={busy}
            title={busy ? "Updating plan…" : "Confirm demo payment"}
            onPress={pay}
          />
        </>
      )}
    </Page>
  );
}
