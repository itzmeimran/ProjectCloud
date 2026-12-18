import { useLibraryPage, manage, emptyTrash } from "../services/library";
import { UploadQueue } from "../library/UploadQueue";
import { PageNavigation } from "../library/PageNavigation";
import { Security } from "./Security";

import { StorageCard } from "../library/Home";

import React, { useState } from "react";

import { FlatList, View } from "react-native";

import {
  ListChecks, ArchiveRestore, SquareCheck, Square, Clock, MailCheck, CreditCard,
  Check,
  CheckCircle,
  ChevronRight,
  Copy,
  File,
  HardDrive,
  Monitor,
  Trash2,
} from "lucide-react-native";

import {
  Action,
  confirm,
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
    [help, setHelp] = useState("");

  const remote = ["Trash", "Recent", "Recent uploads"].includes(page);
  const library = useLibraryPage(
    {
      scope:
        page === "Trash" ? "trash" : page === "Recent" ? "recent" : "uploads",
      ordering: page === "Recent" ? "Accessed" : "Created",
    },
    remote,
  );
  const [selected, setSelected] = useState<string[]>([]);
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
    used = state.consumed,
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

  const open = (f: Entry) => {
    if (f.kind === "folder")
      navigation.push("Workspace", { tab: "Files", folder: f.id });
    else {
      useWorkspace.setState({ preview: f });
      workspace.tag(f.id, { accessed: Date.now() }).catch(report);

      navigation.navigate("Preview", { id: f.id, kind: f.kind });
    }
  };

  if (page === "Transfers") return <UploadQueue open={open} />;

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

    return (
      <FlatList
        style={{ backgroundColor: c.bg }}

        contentContainerStyle={layout.body}

        data={remote ? library.entries : data}
        refreshing={library.busy}
        onRefresh={library.refresh}
        ListHeaderComponent={
          page === "Trash" && library.entries.length ? (
            <View>
              <Action
                icon={ListChecks}
                title="Select all"
                onPress={() =>
                  library
                    .selectAll()
                    .then((items) => setSelected(items.map((i) => i.id)))
                    .catch(report)
                }
              />
              <Action
                icon={ListChecks}
                title="Select page"
                onPress={() => setSelected(library.entries.map((i) => i.id))}
              />
              {!!selected.length && (
                <>
                  <Action
                    icon={ArchiveRestore}
                    title="Restore selected"
                    onPress={() =>
                      manage({ type: "restore", ids: selected })
                        .then(() => setSelected([]))
                        .catch(report)
                    }
                  />
                  <Action
                    icon={Trash2}
                    title="Delete selected forever"
                    onPress={() =>
                      confirm(
                        "Delete selected items?",
                        "This action is permanent.",
                        () =>
                          manage({ type: "purge", ids: selected })
                            .then(() => setSelected([]))
                            .catch(report),
                      )
                    }
                  />
                </>
              )}
              <Action
                icon={Trash2}
                title="Empty trash"
                onPress={() =>
                  confirm(
                    "Empty trash?",
                    "All trashed items will be scheduled for permanent deletion.",
                    () =>
                      emptyTrash()
                        .then(() => setSelected([]))
                        .catch(report),
                  )
                }
              />
            </View>
          ) : null
        }
        ListFooterComponent={remote ? <PageNavigation page={library} /> : null}

        keyExtractor={(f) => f.id}

        ListEmptyComponent={
          <Label muted>
            {library.error || library.busy
              ? ""
              : page === "Trash"
                ? "Trash is empty."
                : "No matching files."}
          </Label>
        }

        renderItem={({ item: f }) =>
          page === "Trash" ? (
            <View style={card}>
              <Action
                icon={selected.includes(f.id) ? SquareCheck : Square}
                title={
                  (selected.includes(f.id) ? "Selected · " : "Select · ") +
                  f.name
                }
                onPress={() =>
                  setSelected((ids) =>
                    ids.includes(f.id)
                      ? ids.filter((i) => i !== f.id)
                      : [...ids, f.id],
                  )
                }
              />

              <View style={layout.row}>
                <Action
                  disabled={f.deletionPending}
                  icon={f.deletionPending ? Clock : ArchiveRestore}
                  title={f.deletionPending ? "Deletion queued" : "Restore"}

                  onPress={() =>
                    workspace

                      .change({ type: "restore", ids: [f.id] })

                      .catch(report)
                  }
                />

                <Action
                  disabled={f.deletionPending}
                  icon={Trash2}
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
      {page === "Settings" && (
        <Row
          title="Animated background"

          icon={Monitor}

          detail={state.prefs["Animated background"] === false ? "Off" : "On"}

          onPress={() =>
            prefs({
              prefs: {
                ...state.prefs,

                "Animated background":
                  state.prefs["Animated background"] === false,
              },
            })
          }
        />
      )}

      {page === "Settings" && (
        <Row title="Simultaneous transfers" detail={String(state.concurrency) + " � Tap to change (1�4)"}
          icon={CheckCircle} onPress={() => prefs({ concurrency: state.concurrency % 4 + 1 })} />
      )}

      {page === "Settings" && (
        <Row
          title="Use mobile data for uploads and downloads"
          detail={state.prefs["Wi-Fi only"] ? "Off · Wi-Fi only" : "On"}
          icon={CheckCircle}
          onPress={() => prefs({ prefs: { ...state.prefs, "Wi-Fi only": !state.prefs["Wi-Fi only"] } })}
        />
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

      {page === "Security" && <Security />}

      {(page === "Connected devices" || page === "Login activity") && (
        <View style={card}>
          <Label strong>Current session</Label>

          <Label muted>This device · Signed in</Label>

          <Action icon={Monitor} title="Manage sessions" onPress={() => go("Security")} />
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
              icon={MailCheck}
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
              Youâ€™re all caught up. Transfer a file to see activity here.
            </Label>
          )}
        </>
      )}

      {page === "Storage" && (
        <>
          <StorageCard label="Plans" storage={() => go("Storage plans")} />

          <Label size={18} strong>
            Storage breakdown
          </Label>

          {groups

            .sort((a, b) => b[1] - a[1])

            .map(([k, v]) => (
              <View key={k} style={card}>
                <Label strong>
                  {k} Â· {formatSize(v)}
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
              {t} Â· {n} GB
            </Label>

            <Label muted>{price}</Label>

            <Action
              icon={state.plan === n ? Check : CreditCard}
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

            "Tap the plus button, then choose files. Follow progress in Transfer.",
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
          Transfers, sharing and plans are demonstrations. No subscription or
          payment is processed.
        </Label>
      )}
    </Page>
  );
}
