import React from "react";
import {
  HardDrive, CreditCard } from "lucide-react-native";
import { View } from "react-native";
import { Action, Label, layout, Page, useColors } from "../ui";
import { Props } from "../routes";

export function Billing({ route, navigation }: Props<"Billing">) {
  const c = useColors();
  return (
    <Page>
      <Label strong size={28}>
        Storage plans
      </Label>
      <View style={[layout.card, { backgroundColor: c.card }]}>
        <CreditCard color={c.accent} />
        <Label strong size={20}>
          {route.params.gb} GB of storage
        </Label>
        <Label muted>
          Contact the CloudSpace owner to change your storage quota.
        </Label>
      </View>
      <Action
        primary
        icon={HardDrive}
        title="View storage"
        onPress={() => navigation.replace("Utility", { page: "Storage" })}
      />
    </Page>
  );
}
