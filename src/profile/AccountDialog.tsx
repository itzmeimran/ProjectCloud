import React from "react";
import { SettingsGroup, SettingsRow } from "./SettingsGroup";
import { UserRound, Lock, Trash2 } from "lucide-react-native";
import { Label, Page } from "../ui";
export function AccountSettings({ open }: { open: (page: "Edit profile" | "Change password" | "Request account deletion") => void }) {
  const actions = [
    ["Edit profile", UserRound],
    ["Change password", Lock],
    ["Request account deletion", Trash2],
  ] as const;
  return (
    <Page transparent gap={16}>
      <Label size={28} strong>
        Account settings
      </Label>
      <SettingsGroup>
        {actions.map(([title, icon]) => (
          <SettingsRow key={title} title={title} icon={icon} onPress={() => open(title)} />
        ))}
      </SettingsGroup>
    </Page>
  );
}
