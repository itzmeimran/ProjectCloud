import { AccountSettings } from "./AccountDialog";
import { ProfilePage, ProfilePageFrame } from "./ProfilePage";
import { RequestAccountDeletion } from "./RequestAccountDeletion";
import { ChangePassword } from "./ChangePassword";
import { EditProfile } from "./EditProfile";
import { ProfilePreferences } from "./ProfilePreferences";
import { PolicyScreen } from "./PolicyScreen";
import { FileSkeleton } from "../library/FileSkeleton";
import { openMusic } from "../media/MusicBar";
import { recordAccess, useLibraryPage, useStorageFiles } from "../services/library";
import { UploadQueue } from "../library/UploadQueue";
import { PageNavigation } from "../library/PageNavigation";
import { Notifications } from "./Notifications";
import { Security } from "./Security";

import { StorageScreen } from "./StorageScreen";
import { possibleDuplicates } from "../library/storageInsights";
import { TrashScreen } from "./TrashScreen";

import React, { useMemo } from "react";
import { HelpScreen } from "./HelpScreen";
import { ConnectedDevices } from "./ConnectedDevices";
import { OfflineFilesScreen } from "./OfflineFilesScreen";
import { useIsFocused } from "@react-navigation/native";
import { useShallow } from "zustand/react/shallow";

import { ActivityIndicator, FlatList, useWindowDimensions, View } from "react-native";
import { browseRows, mediaColumns } from "../library/browseLayouts";
import { FileIcon } from "../library/FileIcon";
import { MediaRow } from "../library/MediaRow";
import { usePageScroll } from "../library/usePageScroll";

import {
  CreditCard,
  Check,
} from "lucide-react-native";

import {
  Action,
  Label,
  layout,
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
    })));

  const remote = page === "Recent" || page === "Recent uploads";
  const focused = useIsFocused();
  const library = useLibraryPage(
    {
      scope: page === "Recent" ? "recent" : "uploads",
      ordering: page === "Recent" ? "Accessed" : "Created",
    },
    remote && focused, true,
  );
  const scrollProps = usePageScroll(library.more);
  const columns = mediaColumns(useWindowDimensions().width);
  const prefs = (values: Parameters<typeof workspace.preferences>[0]) =>
    workspace.preferences(values).catch(report);


  const card = [layout.card, { backgroundColor: c.card }];

  const inventory = useStorageFiles(focused && (page === "Duplicates" || page === "Storage"));
  const live = useMemo(() => page === "Duplicates"
    ? activeFiles(inventory?.files ?? state.files) : [], [inventory?.files, state.files, page]);
  const used = state.consumed;

  const open = (f: Entry, localOnly = false) => {
    if (f.kind === "folder")
      navigation.push("Workspace", { tab: "Files", folder: f.id });
    else {
      if (!localOnly && !library.offline) recordAccess(f.id).catch(report);
      openMusic(f);
      if (f.kind === "audio") return;
      useWorkspace.setState({ preview: f });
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

  if (page === "Notifications") return <Notifications navigation={navigation} />;
  if (page === "Help and support") return <HelpScreen navigation={navigation} />;
  if (page === "Connected devices" || page === "Login activity")
    return <ConnectedDevices key={page} navigation={navigation} history={page === "Login activity"} />;
  if (page === "Offline files") return <OfflineFilesScreen navigation={navigation} open={file => open(file, true)} />;
  if (page === "Privacy policy" || page === "Terms") return <PolicyScreen page={page} navigation={navigation} />;
  if (page === "Transfers") return <ProfilePageFrame navigation={navigation}><UploadQueue open={open} /></ProfilePageFrame>;
  if (page === "Profile") return <ProfilePageFrame navigation={navigation}>
    <AccountSettings open={next => navigation.push("Utility", { page: next })} />
  </ProfilePageFrame>;

  if (remote || page === "Duplicates") {
    const data = remote ? library.entries : possibleDuplicates(live);

    return (
      <ProfilePageFrame navigation={navigation}>
      <View style={{ paddingHorizontal: 22, paddingTop: 12 }}>
        <Label strong size={28}>{page === "Recent" ? "Recently opened" : page}</Label>
      </View>
      <FlatList
        style={{ backgroundColor: c.bg }}
        contentContainerStyle={[layout.body, { gap: 6, width: "100%", maxWidth: 800, alignSelf: "center" }]}
        data={browseRows(data, columns)}
        ListHeaderComponent={page === "Duplicates" && data.length > 0
          ? <Label muted size={13}>These files match another file by name and size. Check the contents before removing a copy.</Label>
          : undefined}
        refreshing={remote && (library.busy || library.refreshing)}
        onRefresh={remote ? library.refresh : undefined}
        {...scrollProps}
        windowSize={5}
        ListFooterComponent={library.loadingMore ? <ActivityIndicator color={c.accent} />
          : remote && library.error ? <PageNavigation page={library} /> : undefined}
        keyExtractor={row => row.items[0].id}
        ListEmptyComponent={
          library.error ? undefined : library.busy || (page === "Duplicates" && !inventory)
            ? <FileSkeleton />
            : <Label muted>{inventory?.error ?? "No matching files."}</Label>
        }

        renderItem={({ item: row }) => {
          if (row.media) return (
            <MediaRow items={row.items} columns={columns} open={open}
              caption={page === "Duplicates" ? file => (
                <View>
                  <Label size={12} lines={1}>{file.name}</Label>
                  <Label size={11} muted>{formatSize(file.size)}</Label>
                </View>
              ) : undefined} />
          );
          const file = row.items[0];
          return <Row title={file.name} detail={formatSize(file.size)} icon={<FileIcon file={file} size={38} />} onPress={() => open(file)} />;
        }}
      />
      </ProfilePageFrame>
    );
  }

  return (
    <ProfilePage title={page} navigation={navigation}>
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

    </ProfilePage>
  );
}
