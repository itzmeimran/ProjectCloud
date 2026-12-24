import { formatDate } from "../dates";
import React, { useState } from "react";
import { View } from "react-native";
import {
  Tags,
  History,
  RefreshCw,
  Check,
  Download,
  Copy,
} from "lucide-react-native";
import { Action, Field, Label, MenuItem, notify, report } from "../ui";
import { folderContents } from "../services/library";
import {
  personalize,
  useWorkspace,
  workspace,
  saveVersion,
} from "../services/workspace";
import type { Entry } from "./model";

export function VersionTools({
  file,
  done,
}: {
  file: Entry;
  done: () => void;
}) {
  const tags = useWorkspace((s) => s.personal.tags?.[file.id]);
  const [draft, set] = useState(tags?.join(", ") ?? "");
  const [editing, edit] = useState(false);
  const [versions, list] = useState<Entry[]>();
  const [busy, wait] = useState(false);
  const owner = useWorkspace((s) => s.mediaAccount);
  if (!owner || file.owner !== owner || file.shared || file.trashed)
    return null;
  async function run(task: () => Promise<void>) {
    if (busy) return;
    wait(true);
    try {
      await task();
    } catch (e) {
      report(e);
    } finally {
      wait(false);
    }
  }
  const prefix = "Version-" + file.id + "-";
  return (
    <View style={{ gap: editing || versions ? 6 : 0 }}>
      <MenuItem
        expanded={editing}
        icon={Tags}
        title={tags?.length ? "Edit tags" : "Add tags"}
        onPress={() => edit(!editing)}
      />
      {editing && (
        <>
          <Field
            hint="Device tags, separated by commas"
            value={draft}
            onChangeText={set}
          />
          <Action
            small
            primary
            icon={Check}
            title="Save tags"
            disabled={busy}
            onPress={() =>
              run(async () => {
                const values = Array.from(
                  new Set(
                    draft
                      .split(",")
                      .map((v) => v.trim().slice(0, 32))
                      .filter(Boolean),
                  ),
                ).slice(0, 12);
                await personalize((p) => ({
                  ...p,
                  tags: { ...p.tags, [file.id]: values },
                }));
                done();
              })
            }
          />
        </>
      )}
      {file.kind === "folder" ? (
        <>
          <MenuItem
            disabled={busy}
            icon={RefreshCw}
            title="Download missing files"
            onPress={() =>
              run(async () => {
                await workspace.transfer(
                  "Download",
                  [file],
                  undefined,
                  false,
                  true,
                );
                done();
                notify("Folder checked. See Transfers for downloads.");
              })
            }
          />
          <View style={{ paddingLeft: 36, paddingRight: 10, paddingBottom: 8 }}>
            <Label muted size={12}>Keeps existing files in Downloads.</Label>
          </View>
        </>
      ) : (
        <>
          <MenuItem
            expanded={!!versions}
            disabled={busy}
            icon={History}
            title="Version history"
            onPress={() =>
              run(async () => {
                if (versions) {
                  list(undefined);
                  return;
                }
                const siblings = await folderContents(
                  file.parent,
                  false,
                  "Name",
                );
                if (owner === useWorkspace.getState().mediaAccount)
                  list(
                    siblings
                      .filter(
                        (v) =>
                          v.name.startsWith(prefix) && v.kind === file.kind,
                      )
                      .sort((a, b) => b.modified - a.modified),
                  );
              })
            }
          />
          {versions && (
            <>
              <Label muted size={12}>
                Manual snapshots are separate encrypted files in this folder.
                They use storage and inherit folder access. Renaming or moving
                them removes them from this list.
              </Label>
              <Action
                small
                outline
                disabled={busy}
                icon={Copy}
                title="Save current version"
                onPress={() =>
                  run(async () => {
                    await saveVersion(
                      file,
                      prefix + Date.now() + "-" + file.name.slice(-100),
                    );
                    done();
                    notify("Snapshot queued");
                  })
                }
              />
              {versions.map((v) => (
                <Action
                  key={v.id}
                  small
                  plain
                  icon={Download}
                  title={
                    "Download · " +
                    formatDate(v.created ?? v.modified)
                  }
                  disabled={busy}
                  onPress={() =>
                    run(async () => {
                      await workspace.transfer("Download", [v]);
                      done();
                    })
                  }
                />
              ))}
            </>
          )}
        </>
      )}
    </View>
  );
}
