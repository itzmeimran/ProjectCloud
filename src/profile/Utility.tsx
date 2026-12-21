import { RequestAccountDeletion } from "./RequestAccountDeletion";
import { ChangePassword } from "./ChangePassword";
import { EditProfile } from "./EditProfile";
import { ProfilePreferences } from "./ProfilePreferences";
import { recordAccess, useLibraryPage, useStorageFiles } from "../services/library";
import { UploadQueue } from "../library/UploadQueue";
import { PageNavigation } from "../library/PageNavigation";
import { Security } from "./Security";

import { StorageScreen } from "./StorageScreen";
import { TrashScreen } from "./TrashScreen";

import React, { useMemo, useState } from "react";
import { useIsFocused } from "@react-navigation/native";
import { useShallow } from "zustand/react/shallow";

import { FlatList, View } from "react-native";

import {
  MailCheck, CreditCard,
  Check,
  ChevronRight,
  File,
  Monitor,
} from "lucide-react-native";

import {
  Action,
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
    state = useWorkspace(useShallow(s => ({
      files: s.files, consumed: s.consumed, plan: s.plan, language: s.language,
      notices: page === "Notifications" ? s.notices : undefined,
    }))),
    [help, setHelp] = useState("");

  const remote = page === "Recent" || page === "Recent uploads";
  const focused = useIsFocused();
  const library = useLibraryPage(
    {
      scope: page === "Recent" ? "recent" : "uploads",
      ordering: page === "Recent" ? "Accessed" : "Created",
    },
    remote && focused,
  );
  const prefs = (values: Parameters<typeof workspace.preferences>[0]) =>
    workspace.preferences(values).catch(report);

  const go = (next: typeof page) => navigation.push("Utility", { page: next });

  const card = [layout.card, { backgroundColor: c.card }];

  const inventory = useStorageFiles(focused && (page === "Duplicates" || page === "Storage"));
  const live = useMemo(() => page === "Duplicates" || page === "Offline files"
    ? activeFiles(inventory?.files ?? state.files) : [], [inventory?.files, state.files, page]);
  const used = state.consumed;

  const open = (f: Entry, localOnly = false) => {
    if (f.kind === "folder")
      navigation.push("Workspace", { tab: "Files", folder: f.id });
    else {
      useWorkspace.setState({ preview: f });
      if (!localOnly && !library.offline) recordAccess(f.id).catch(report);

      navigation.navigate("Preview", { id: f.id, kind: f.kind });
    }
  };

  if (page === "Settings" || page === "Automatic backup" || page === "Notification preferences") return <ProfilePreferences page={page} navigation={navigation} />;
  if (page === "Request account deletion") return <RequestAccountDeletion navigation={navigation} />;
  if (page === "Change password") return <ChangePassword navigation={navigation} />;
  if (page === "Edit profile") return <EditProfile navigation={navigation} />;
  if (page === "Security") return <Security navigation={navigation} />;
  if (page === "Storage") return <StorageScreen navigation={navigation} inventory={inventory} open={open} />;
  if (page === "Trash") return <TrashScreen navigation={navigation} />;

  if (page === "Transfers") return <UploadQueue open={open} />;

  if (
    [
      "Recent",

      "Recent uploads",

      "Offline files",

      "Duplicates",

    ].includes(page)
  ) {
    const names = new Set<string>();

    const data =
      page === "Recent"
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
        refreshing={remote ? library.busy : page === "Duplicates" && !inventory}
        onRefresh={library.refresh}
        ListFooterComponent={remote ? <PageNavigation page={library} /> : undefined}

        keyExtractor={(f) => f.id}

        ListEmptyComponent={
          <Label muted>
            {library.error || library.busy
              ? ""
              : page === "Duplicates" && !inventory ? "Loading files…" : inventory?.error ?? "No matching files."}
          </Label>
        }

        renderItem={({ item: f }) => (
          <Row
            title={f.name}
            detail={formatSize(f.size)}
            icon={File}
            onPress={() => open(f)}
          />
        )}
      />
    );
  }

  return (
    <Page>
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

      {page === "Notifications" && (
        <>
          {state.notices?.some((n) => !n.read) && (
            <Action
              icon={MailCheck}
              title="Mark all read"

              onPress={() => workspace.markRead().catch(report)}
            />
          )}

          {state.notices?.length ? (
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
