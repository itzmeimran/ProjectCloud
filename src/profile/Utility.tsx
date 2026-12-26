import { PullReveal } from "../PullReveal";
import { AccountSettings } from "./AccountDialog";
import { ProfilePage, ProfilePageFrame } from "./ProfilePage";
import { RequestAccountDeletion } from "./RequestAccountDeletion";
import { ChangePassword } from "./ChangePassword";
import { EditProfile } from "./EditProfile";
import { ProfilePreferences } from "./ProfilePreferences";
import { PolicyScreen } from "./PolicyScreen";
import { FileSkeleton } from "../library/FileSkeleton";
import { openMusic } from "../media/MusicBar";
import { invalidateLibrary, invalidateRemovedFiles, recordAccess, useLibraryPage, useStorageFiles } from "../services/library";
import { UploadQueue } from "../library/UploadQueue";
import { PageNavigation } from "../library/PageNavigation";
import { Notifications } from "./Notifications";
import { Security } from "./Security";

import { StorageScreen } from "./StorageScreen";
import { api } from "../services/supabase";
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
  Trash2 as RemoveCopies, X as CloseReview, RotateCcw as RetryScan,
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
    remote && focused, true, undefined, remote,
  );
  const scrollProps = usePageScroll(library.more);
  const columns = mediaColumns(useWindowDimensions().width);
  const prefs = (values: Parameters<typeof workspace.preferences>[0]) =>
    workspace.preferences(values).catch(report);


  const card = [layout.card, { backgroundColor: c.card }];

  const storagePage = page === "Duplicates" || page === "Storage";
  const stored = useStorageFiles(focused && storagePage);
  const inventory = storagePage ? stored : undefined;
  const live = useMemo(() => page === "Duplicates"
    ? activeFiles(inventory?.files ?? state.files) : [], [inventory?.files, state.files, page]);
  const used = state.consumed;
  const owner=useWorkspace(s=>s.mediaAccount);
  type Scan = { files:Entry[]; owner:string; retry:number; ids:Set<string>; error?:string };
  const [scan,setScan]=React.useState<Scan>();
  const [confirmed,confirm]=React.useState<Scan>();
  const [removing,remove]=React.useState(false);
  const [retry,reload]=React.useReducer(n=>n+1,0);
  const photoFiles=inventory?.error ? undefined : inventory?.files;
  React.useEffect(()=>{
    const files=photoFiles;
    if(library.offline || !focused || page!=="Duplicates" || !files || !owner)return;
    const controller=new AbortController();
    void api.rpc("cloud_photo_duplicates").abortSignal(controller.signal).then(({data,error})=>{
      if(controller.signal.aborted)return;
      setScan({files,owner,retry,ids:new Set(Array.isArray(data)?data:[]),error:error||!Array.isArray(data)?"Could not check duplicate photos.":undefined});
    });
    return ()=>controller.abort();
  },[focused,page,photoFiles,owner,retry,library.offline]);
  React.useEffect(() => navigation.addListener("blur", () => confirm(undefined)), [navigation]);

  const open = (f: Entry, localOnly = false) => {
    if (f.kind === "folder")
      navigation.push("Workspace", { tab: "Files", folder: f.id });
    else {
      if (!localOnly && !library.offline) recordAccess(f.id).catch(report);
      openMusic(f);
      if (f.kind === "audio") return;
      useWorkspace.setState({ preview: f, mediaNeighbors: undefined });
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
    const ready=scan && scan.owner===owner && scan.retry===retry && scan.files===photoFiles ? scan : undefined;
    const confirming=!!ready && confirmed===ready;
    const data = remote ? library.entries : live.filter(file=>ready?.ids.has(file.id));
    async function trashCopies(){
      if(!confirming || !focused || library.offline || !owner || owner!==useWorkspace.getState().mediaAccount || !data.length || removing)return;
      remove(true);
      try{
        const {error}=await api.rpc("cloud_photo_duplicates",{remove_ids:data.map(f=>f.id)});
        if(error)throw Error("Could not remove copies. Refresh and review the list again.");
        await invalidateRemovedFiles(data.map(file=>file.id));
        reload();
      }catch(error){report(error);}finally{remove(false);confirm(undefined);}
    }

    return (
      <ProfilePageFrame navigation={navigation}>
      <View style={{ paddingHorizontal: 22, paddingTop: 12 }}>
        <Label strong size={28}>{page === "Recent" ? "Recently opened" : page}</Label>
      </View>
      <PullReveal><FlatList
        style={{ backgroundColor: c.bg }}
        contentContainerStyle={[layout.body, { gap: 6, width: "100%", maxWidth: 800, alignSelf: "center" }]}
        data={browseRows(data, columns)}
        ListHeaderComponent={page === "Duplicates" && !library.offline && data.length > 0
          ? <View style={{gap:10,paddingBottom:12}}>
              <Label strong>{data.length} extra photos · {formatSize(data.reduce((n,f)=>n+f.size,0))}</Label>
              <Label muted>These are exact copies across all folders. The earliest upload of each photo stays in place. Space is freed after permanent deletion.</Label>
              {confirming && <Label>Move all {data.length} listed copies to Trash? Sharing links for those copies will stop working.</Label>}
              <Action icon={RemoveCopies} disabled={removing} title={removing?"Moving…":confirming?"Confirm move to Trash":"Remove all duplicate photos"}
                onPress={()=>confirming?void trashCopies():confirm(ready)} />
              {confirming && <Action plain disabled={removing} icon={CloseReview} title="Cancel" onPress={()=>confirm(undefined)} />}
            </View>
          : undefined}
        refreshing={remote && (library.busy || library.refreshing)}
        onRefresh={remote ? library.refresh : undefined}
        {...scrollProps}
        windowSize={5}
        ListFooterComponent={library.loadingMore ? <ActivityIndicator color={c.accent} />
          : remote && library.error ? <PageNavigation page={library} /> : undefined}
        keyExtractor={row => row.items[0].id}
        ListEmptyComponent={
          page==="Duplicates" && library.offline ? <Label muted>Connect to check duplicate photos.</Label> :
          page==="Duplicates" && (inventory?.error || ready?.error) ?
            <Action icon={RetryScan} title="Check failed. Tap to retry" onPress={()=>{invalidateLibrary();reload();}} />
          : library.error ? undefined : library.busy || (page === "Duplicates" && !ready)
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
      /></PullReveal>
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
