import React, { useMemo, useState } from "react";
import { View } from "react-native";
import { useIsFocused } from "@react-navigation/native";
import { RotateCcw } from "lucide-react-native";
import { Controls } from "../library/Controls";
import { FileSkeleton } from "../library/FileSkeleton";
import { StorageCard } from "../library/StorageCard";
import { storageInsights } from "../library/storageInsights";
import type { Entry } from "../library/model";
import { invalidateLibrary, useLibraryPage } from "../services/library";
import type { Props } from "../routes";
import { Action, Label } from "../ui";
import { ProfilePage } from "./ProfilePage";
import { SettingsGroup } from "./SettingsGroup";
import { CleanupSuggestions, StorageBreakdown, StorageFileRow } from "./StorageDetails";

export function StorageScreen({ navigation, inventory, open }: {
  navigation: Props<"Utility">["navigation"];
  inventory?: { files: Entry[]; error?: string };
  open: (file: Entry) => void;
}) {
  const [selected, setSelected] = useState<Entry>();
  const focused = useIsFocused();
  const largest = useLibraryPage({ scope: "uploads", ordering: "Size" }, focused, false, 5);
  const files = inventory?.error ? undefined : inventory?.files;
  const insights = useMemo(() => files && storageInsights(files), [files]);
  const go = (page: Props<"Utility">["route"]["params"]["page"]) => navigation.push("Utility", { page });
  return (
    <ProfilePage title="Storage" navigation={navigation}>
      <View style={{ gap: 22, paddingBottom: 28 }}>
        <StorageCard inventory={files} loading={!inventory} label="Plans" storage={() => go("Storage plans")} />
        {insights?.groups.length ? <StorageBreakdown insights={insights} /> : (
          <SettingsGroup title="Storage breakdown">
            <View style={{ padding: 16, gap: 8 }}>
              {!inventory ? <FileSkeleton rows={2} /> : <Label muted>{inventory.error ?? "No files in storage yet."}</Label>}
              {!!inventory?.error && <Action plain icon={RotateCcw} title="Retry" onPress={invalidateLibrary} />}
            </View>
          </SettingsGroup>
        )}
        <CleanupSuggestions insights={insights} open={go} />
        <SettingsGroup title="Largest files">
          {largest.entries.slice(0, 5).map(file => (
            <StorageFileRow key={file.id} file={file} open={open} actions={setSelected} />
          ))}
          {!largest.entries.length && (
            <View style={{ padding: 16, gap: 8 }}>
              {largest.busy && !largest.error ? <FileSkeleton rows={3} /> :
                <Label muted>{largest.error || "No files in storage yet."}</Label>}
              {!!largest.error && <Action plain icon={RotateCcw} title="Retry" onPress={largest.refresh} />}
            </View>
          )}
        </SettingsGroup>
      </View>
      {selected && <Controls initial="actions" ids={[selected.id]} items={[selected]} parent={selected.parent}
        close={() => setSelected(undefined)} done={() => setSelected(undefined)} transfers={() => go("Transfers")} />}
    </ProfilePage>
  );
}
