import React, { useState } from "react";
import { FlatList, View } from "react-native";
import {
  Check,
  CheckCircle,
  ChevronRight,
  Clock,
  Copy,
  File,
  HardDrive,
  Monitor,
  Trash2,
} from "lucide-react-native";
import {
  Action,
  confirm,
  Field,
  Label,
  layout,
  Page,
  report,
  Row,
  useColors,
} from "../ui";
import { Props } from "../routes";
import { activeFiles, Entry, formatSize } from "../library/model";
import { useWorkspace, workspace } from "../services/workspace";
export function Utility({ route, navigation }: Props<"Utility">) {
  const { page } = route.params,
    c = useColors(),
    state = useWorkspace(),
    [name, setName] = useState(state.name),
    [help, setHelp] = useState("");
  const prefs = (values: Parameters<typeof workspace.preferences>[0]) =>
    workspace.preferences(values).catch(report);
  const go = (next: typeof page) => navigation.push("Utility", { page: next });
  const card = [layout.card, { backgroundColor: c.card }];
  function toggle(label: string) {
    return (
      <Row
        key={label}
        title={label}
        detail={state.prefs[label] ? "On" : "Off"}
        icon={CheckCircle}
        onPress={() =>
          prefs({ prefs: { ...state.prefs, [label]: !state.prefs[label] } })
        }
      />
    );
  }
  const live = activeFiles(state.files),
    used = state.files.reduce((s, f) => s + f.size, 0),
    total = state.plan * 1e9;
  const groups = Object.entries(
    state.files.reduce<Record<string, number>>((r, f) => {
      if (f.kind !== "folder") {
        const k = live.includes(f) ? f.kind : "Trash";
        r[k] = (r[k] ?? 0) + f.size;
      }
      return r;
    }, {}),
  );
  if (
    [
      "Recent",
      "Recent uploads",
      "Offline files",
      "Duplicates",
      "Trash",
    ].includes(page)
  ) {
    const names = new Set<string>();
    const data =
      page === "Trash"
        ? state.files.filter((f) => f.trashed)
        : page === "Recent"
          ? live
              .filter((f) => f.accessed)
              .sort((a, b) => (b.accessed ?? 0) - (a.accessed ?? 0))
          : page === "Offline files"
            ? live.filter((f) => f.offline)
            : page === "Duplicates"
              ? live.filter((f) => {
                  const key = f.name + "|" + f.size;
                  const dup = names.has(key);
                  names.add(key);
                  return dup && f.kind !== "folder";
                })
              : live
                  .filter((f) => f.kind !== "folder")
                  .sort((a, b) => b.modified - a.modified);
    const open = (f: Entry) => {
      if (f.kind === "folder")
        navigation.push("Workspace", { tab: "Files", folder: f.id });
      else {
        workspace.tag(f.id, { accessed: Date.now() }).catch(report);
        navigation.navigate("Preview", { id: f.id });
      }
    };
    return (
      <FlatList
        style={{ backgroundColor: c.bg }}
        contentContainerStyle={layout.body}
        data={data}
        keyExtractor={(f) => f.id}
        ListEmptyComponent={
          <Label muted>
            {page === "Trash" ? "Trash is empty." : "No matching files."}
          </Label>
        }
        renderItem={({ item: f }) =>
          page === "Trash" ? (
            <View style={card}>
              <Label strong>{f.name}</Label>
              <View style={layout.row}>
                <Action
                  title="Restore"
                  onPress={() =>
                    workspace
                      .change({ type: "restore", ids: [f.id] })
                      .catch(report)
                  }
                />
                <Action
                  title="Delete forever"
                  onPress={() =>
                    confirm(
                      "Delete permanently?",
                      f.name + " and its contents will be removed.",
                      () =>
                        workspace
                          .change({ type: "purge", ids: [f.id] })
                          .catch(report),
                    )
                  }
                />
              </View>
            </View>
          ) : (
            <Row
              title={f.name}
              detail={formatSize(f.size)}
              icon={File}
              onPress={() => open(f)}
            />
          )
        }
      />
    );
  }
  return (
    <Page>
      {page === "Profile" && (
        <>
          <Field hint="Display name" value={name} onChangeText={setName} />
          <Action
            primary
            title="Save profile"
            disabled={!name.trim()}
            onPress={() =>
              workspace
                .preferences({ name: name.trim() })
                .then(() => navigation.goBack())
                .catch(report)
            }
          />
        </>
      )}
      {page === "Settings" &&
        (["Light", "Dark", "System"] as const).map((t) => (
          <Row
            key={t}
            title={t}
            detail={t === state.theme ? "Selected" : undefined}
            icon={t === state.theme ? Check : Monitor}
            onPress={() => prefs({ theme: t })}
          />
        ))}
      {page === "Security" && (
        <>
          <Label muted>These settings simulate security on this device.</Label>
          <Row
            title="Two-factor authentication"
            detail={state.twoFactor ? "Enabled" : "Disabled"}
            icon={CheckCircle}
            onPress={() => prefs({ twoFactor: !state.twoFactor })}
          />
          {toggle("Biometric unlock")}
          <Row
            title="Connected devices"
            icon={Monitor}
            onPress={() => go("Connected devices")}
          />
          <Row
            title="Login activity"
            icon={Clock}
            onPress={() => go("Login activity")}
          />
        </>
      )}
      {page === "Connected devices" &&
        state.devices.map((d, i) => (
          <View key={d} style={card}>
            <Label strong>{d}</Label>
            {i === 0 ? (
              <Label muted>Active now</Label>
            ) : (
              <Action
                title="Disconnect"
                onPress={() =>
                  confirm("Disconnect device?", d, () =>
                    prefs({ devices: state.devices.filter((x) => x !== d) }),
                  )
                }
              />
            )}
          </View>
        ))}
      {page === "Login activity" && (
        <View style={card}>
          <Label strong>Current session</Label>
          <Label muted>This device · Local demo</Label>
        </View>
      )}
      {page === "Language" &&
        ["English", "English (UK)", "English (India)"].map((l) => (
          <Row
            key={l}
            title={l}
            detail={state.language === l ? "Selected" : undefined}
            icon={Check}
            onPress={() => prefs({ language: l })}
          />
        ))}
      {page === "Notification preferences" &&
        ["Upload notifications", "Sharing notifications", "Storage alerts"].map(
          toggle,
        )}
      {page === "Automatic backup" && (
        <>
          <Label muted>
            Configure demo backup preferences. Use Add photos to queue a
            foreground transfer.
          </Label>
          {toggle("Automatic backup")}
          {toggle("Wi-Fi only")}
          {toggle("Include videos")}
        </>
      )}
      {page === "Notifications" && (
        <>
          {state.notices.some((n) => !n.read) && (
            <Action
              title="Mark all read"
              onPress={() => workspace.markRead().catch(report)}
            />
          )}
          {state.notices.length ? (
            state.notices.map((n) => (
              <View key={n.id} style={card}>
                <Label strong={!n.read}>{n.text}</Label>
              </View>
            ))
          ) : (
            <Label muted>
              You’re all caught up. Transfer a file to see activity here.
            </Label>
          )}
        </>
      )}
      {page === "Transfers" && (
        <>
          <Label muted>
            Transfers simulate progress while the workspace is open.
          </Label>
          {!state.jobs.length && <Label>No transfers yet.</Label>}
          {state.jobs.map((j) => (
            <View key={j.id} style={card}>
              <Label strong>{j.file.name}</Label>
              <Label muted>
                {j.direction} · {j.status} · {j.progress}%
              </Label>
              <View style={{ backgroundColor: c.line, height: 5 }}>
                <View
                  style={{
                    backgroundColor: c.accent,
                    height: 5,
                    width: `${j.progress}%`,
                  }}
                />
              </View>
              {j.error && <Label>{j.error}</Label>}
              {(j.status === "Running" || j.status === "Paused") && (
                <Action
                  title={j.status === "Running" ? "Pause" : "Resume"}
                  onPress={() => workspace.pause(j.id).catch(report)}
                />
              )}
              {j.status === "Running" ? (
                <Action
                  title="Cancel transfer"
                  onPress={() => workspace.cancel(j.id).catch(report)}
                />
              ) : (
                j.status !== "Complete" &&
                j.status !== "Paused" && (
                  <Action
                    title="Retry"
                    onPress={() =>
                      workspace.transfer(j.direction, [j.file]).catch(report)
                    }
                  />
                )
              )}
            </View>
          ))}
        </>
      )}
      {page === "Storage" && (
        <>
          <View style={card}>
            <Label strong size={30}>
              {formatSize(used)}
            </Label>
            <Label muted>
              used of {formatSize(total)} · {formatSize(total - used)} available
            </Label>
          </View>
          <Label size={18} strong>
            Storage breakdown
          </Label>
          {groups
            .sort((a, b) => b[1] - a[1])
            .map(([k, v]) => (
              <View key={k} style={card}>
                <Label strong>
                  {k} · {formatSize(v)}
                </Label>
                <View style={{ backgroundColor: c.tint, height: 5 }}>
                  <View
                    style={{
                      width: `${(v / total) * 100}%`,
                      height: 5,
                      backgroundColor: c.accent,
                    }}
                  />
                </View>
              </View>
            ))}
          <Row
            title="Duplicates"
            icon={Copy}
            onPress={() => go("Duplicates")}
          />
          <Row title="Trash" icon={Trash2} onPress={() => go("Trash")} />
          <Row
            title="Compare storage plans"
            icon={HardDrive}
            onPress={() => go("Storage plans")}
          />
        </>
      )}
      {page === "Storage plans" &&
        [
          [100, "Personal", "Included"],
          [500, "Plus", "$4.99 / month"],
          [2000, "Studio", "$12.99 / month"],
        ].map(([n, t, price]) => (
          <View key={n} style={card}>
            <Label strong>
              {t} · {n} GB
            </Label>
            <Label muted>{price}</Label>
            <Action
              title={state.plan === n ? "Current plan" : "Choose " + t}
              disabled={state.plan === n || used > Number(n) * 1e9}
              onPress={() => navigation.navigate("Billing", { gb: Number(n) })}
            />
          </View>
        ))}
      {page === "Help and support" &&
        [
          [
            "How do I upload files?",
            "Tap the plus button, then choose files. Follow progress in the upload queue.",
          ],
          [
            "How do I recover a file?",
            "Open Profile, then Trash and choose Restore.",
          ],
          [
            "How does sharing work?",
            "Open a file menu to share its demo details.",
          ],
        ].map(([q, a]) => (
          <Row
            key={q}
            title={q}
            detail={help === q ? a : undefined}
            icon={ChevronRight}
            onPress={() => setHelp(help === q ? "" : q)}
          />
        ))}
      {page === "Privacy policy" && (
        <Label>
          Workspace settings and file metadata are saved on this device. Media
          previews use local device files.
        </Label>
      )}
      {page === "Terms" && (
        <Label>
          Accounts, transfers, permissions and plans are demonstrations. No
          subscription or payment is processed.
        </Label>
      )}
    </Page>
  );
}
