import { PullReveal } from "../PullReveal";
import { formatDate } from "../dates";
import { PhotoReview } from "./PhotoReview";
import { ScreenHeader } from "../WorkspaceHeader";
import { useFileViewers } from "./FileViewers";
import { ShareFilters, useShareBadges } from "./ShareFilters";
import { singleView } from "../services/sharing";
import { shareTool, viewPrompt, type ShareOptions } from "../services/shareTools";
import { ConfirmationSheet } from "../ConfirmationSheet";
import {extensionQuery} from "./organizationRules";
import {SearchTerm,SearchTools} from "./SearchTools";
import {useFileDrop} from "./FileTools";
import { Visits, recordVisit } from "./Dashboard";
import { Compare, GalleryHint } from "./GalleryExtras";
import { useReducedMotion } from "../useMotionPreference";
import { galleryTimestamp, memories, relativeGroup } from "./galleryTimeline";
import { Memories, useGallerySelection } from "./GallerySelection";
import { GalleryList } from "./GalleryList";
import { useLibraryPage, usePath } from "../services/library";
import { mediaWindow } from "../media/paging";
import { Heart as FavoriteIcon,
  Inbox, Send, ArrowDownWideNarrow, ListChecks, ChevronLeft, Eye,
  Ellipsis,
  ChevronDown,
  Columns2,
  List,
  Share2,
  Folder,
  LayoutGrid,
  Plus, ImagePlus,
  Search,
  ListFilter,
  X,
} from "lucide-react-native";
import { AnimatedEmptyState } from "../AnimatedEmptyState";
import { LibraryFileCard } from "./LibraryFileCard";
import { FilesEmptyState } from "./FilesEmptyState";
import { PrivateCopies } from "../profile/PrivateCopies";
import { RecipientCard } from "./RecipientCard";
import { FileSkeleton } from "./FileSkeleton";
import { PageNavigation } from "./PageNavigation";
import { PhotoToolbar, type Album, type Collection } from "./PhotoToolbar";
import { Avatar } from "../profile/Avatar";
import { AccountSettings } from "../profile/AccountDialog";
import { UploadQueue } from "./UploadQueue";
import { Backdrop } from "../Artwork";
import {
  groups,
  sorts,
  photoSorts,
  FilterSheet,
  Tool,
  Options,
  empty,
  tomorrow,
  type Criteria,
} from "./Browse";
import { browseRows, datedFolderRows, fileBlockSize, fileLayouts, folderRows, folderSummary, mediaColumns, mediaLayouts, selectedLayout, storedMode } from "./browseLayouts";
import { compactGap, MediaRow } from "./MediaRow";
import { usePageScroll } from "./usePageScroll";
import { usePhotoZoom } from "./usePhotoZoom";
import { openMusic } from "../media/MusicBar";

import { FolderRow } from "./FolderRow";
import React, { useEffect, useMemo, useState } from "react";
import { useIsFocused } from "@react-navigation/native";
import {
  BackHandler, LayoutAnimation,
  ActivityIndicator,
  useWindowDimensions,
  Switch,
  AppState,Platform,TextInput,
  View,
} from "react-native";
import {
  SafeAreaView,
} from "react-native-safe-area-context";

import { tapFeedback, ButtonSurface,
  Action,
  fonts,
  typeSize,
  Label,
  layout,
  report, notify,
  Sheet,
  useColors,
} from "../ui";
import type { Entry } from "./model";
import { Home, AddMode } from "./Home";
import { BrandMark } from "../BrandMark";
import { Controls } from "./Controls";
import { Account } from "../profile/Account";
import { Props } from "../routes";
import { auth,personalize,useWorkspace, workspace } from "../services/workspace";
const layoutIcons = { "Basic grid": LayoutGrid, Waterfall: Columns2, List };

export function Workspace(props: Props<"Workspace">) {
  const c = useColors();
  const { route } = props;
  const folder=route.params.folder;
  const guarded=useWorkspace(s=>!!folder && !!s.personal.guards?.includes(folder));
  const [verified,unlock]=useState<string>();
  useEffect(()=>{
    if(!guarded||!folder)return;
    const sub=AppState.addEventListener("change",state=>{if(state==="background")unlock(undefined)});
    return ()=>sub.remove();
  },[guarded,folder]);
  if(guarded && verified!==folder)return <SafeAreaView style={{flex:1,justifyContent:"center",padding:24,gap:14,backgroundColor:c.bg}}>
    <Label strong center>Folder locked</Label>
    <Label muted center>Unlock this folder on this device. Files can still appear in search and other views.</Label>
    <Action primary icon={Folder} title="Unlock folder" onPress={()=>auth.verifyDevice().then(()=>{if(AppState.currentState==="active")unlock(folder)}).catch(report)}/>
    <Action plain icon={ChevronLeft} title="Back" onPress={()=>props.navigation.goBack()}/>
  </SafeAreaView>;
  return (
    <SafeAreaView edges={["top", "left", "right"]} style={{ flex: 1, backgroundColor: c.bg }}>
      <Backdrop />
      <WorkspaceContent key={route.params.tab} {...props} />
    </SafeAreaView>
  );
}

function WorkspaceContent({ route, navigation }: Props<"Workspace">) {
  const { tab, folder, queue, account } = route.params;
  const focused = useIsFocused();
  const browsing = focused && !queue && !account && tab !== "Profile";
  const c = useColors(),
    photo = tab === "Photos",
    reduceMotion = useReducedMotion();
  function animateSearch() {
    if (!reduceMotion) LayoutAnimation.configureNext({
      duration: 190, create: { type: "easeOut", property: "opacity" },
      update: { type: "easeInEaseOut" }, delete: { type: "easeIn", property: "opacity" },
    });
  }
  const [group, setGroup] = useState<(typeof groups)[number]>("Month");
  const [photoSort, setPhotoSort] = useState<(typeof photoSorts)[number]>();
  const [panel, show] = useState<"view" | "sort" | "filters" | null>(
    null,
  );
  const [criteria, update] = useState<Criteria>({
    ...empty,
    kind: route.params.category ?? "All",
  });
  const { kind: filter, range, from, to, min, location } = criteria;
  const media = photo || filter === "image" || filter === "video";
  const folderView = !media && ((tab === "Files" && !route.params.search) || (tab === "Shared" && !!folder));
  const fileMode = useWorkspace(s => selectedLayout(false, s.fileMode ?? (tab === "Files" ? "Compact list" : undefined)));
  const separateMedia = useWorkspace(s => !!s.prefs["Separate media layout"]);
  const folderControls = folderView || (tab === "Files" && !media);
  const groupMedia = !folderControls || separateMedia;
  const [useCards, setUseCards] = useState(true);
  const sharedRoot = tab === "Shared" && !folder;
  const [sharedCards, setSharedCards] = useState(true);
  const showCards = tab === "Favorites" ? useCards : sharedRoot && sharedCards;
  const filesList = tab === "Files" && fileMode === "List";
  const LayoutIcon = layoutIcons[fileMode];
  const mediaMode = useWorkspace(s => selectedLayout(true, s.photoMode ?? (photo ? undefined : "Tiles")));
  useEffect(()=>useWorkspace.subscribe((next,prev)=>{
    if(browsing && !reduceMotion && (prev.fileMode!==next.fileMode || prev.photoMode!==next.photoMode))
      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
  }),[browsing,reduceMotion]);
  const count = Object.entries(criteria).filter(
    ([key, v]) => v !== empty[key as keyof Criteria] && v != null,
  ).length;
  const name = useWorkspace((s) => s.name);
  const avatar = useWorkspace((s) => s.cloudAvatar ?? s.avatar);

  const folderKey=folder??"root";
  const savedSort=useWorkspace(s=>s.personal.sorting?.[folderKey]);
  const pins=useWorkspace(s=>s.personal.pins);
  const [query, setQuery] = useState(""),
    [search, setSearch] = useState(!!route.params.search),
    [sort, setSort] = useState<(typeof sorts)[number]>(tab === "Files" && folderView ? sorts.find(v=>v===savedSort)??"Created" : "Modified"),
    [ids, setIds] = useState<string[]>([]),
    [sheet, setSheet] = useState<AddMode | "actions" | "move" | "share" | null>(
      null,
    );
  const [collection, setCollection] = useState<Collection>("All photos"),
    [shareTab, setShareTab] = useState("With me"),
    [shareFilter, setShareFilter] = useState("All"),
    [selectedAlbum, setAlbum] = useState<Album>(),
    [selecting, setSelecting] = useState(false);
  const album = selectedAlbum?.id ?? null;
  const [reviewPhotos,showReview]=useState(false);
  const guards=useWorkspace(s=>s.personal.guards);
  const [unlockedAlbum,unlockAlbum]=useState<string>();
  useEffect(()=>{
    if(!unlockedAlbum)return;
    const sub=AppState.addEventListener("change",state=>{
      if(state==="background"){
        unlockAlbum(undefined);setAlbum(undefined);setCollection("All photos");showReview(false);
      }
    });
    return ()=>sub.remove();
  },[unlockedAlbum]);
  const [autoVideo,setAutoVideo]=useState<string>();
  const [compare,setCompare]=useState(false);
  const [bulk, setBulk] = useState<Entry[]>([]);
  function clear() {
    setCompare(false);
    setBulk([]);
    setIds([]);
    setSheet(null);
    setSelecting(false);
  }
  useEffect(() => {
    const listener = BackHandler.addEventListener("hardwareBackPress", () => {
      if (!navigation.isFocused()) return false;
      if (ids.length || selecting) {
        setIds([]);
        setSelecting(false);
        return true;
      }
      if (search) {
        setSearch(false);
        setQuery("");
        return true;
      }
      return false;
    });
    return () => listener.remove();
  }, [ids.length, search, navigation, selecting]);
  const drop=useFileDrop(clear);
  const history = useWorkspace((s) => s.searches);
  const recent = useLibraryPage(
    { scope: "recent", ordering: "Accessed" },
    browsing && tab === "Home", false, 50, tab === "Home",
  );
  const favorites = useLibraryPage({ scope: "favorites" }, browsing && tab === "Home", false, 3, tab === "Home");
  const photoOrdering = photoSort ?? (collection === "Recent" ? "Accessed" : photoSorts[0]);
  const groupByDate = photo && (photoOrdering.startsWith("Date taken") || photoOrdering === "Accessed");
  const smart=photo && ["Camera","WhatsApp","Downloads"].includes(collection);
  const sources=useWorkspace(s=>smart?s.jobs:undefined);
  const smartIds=useMemo(()=>{
    const ids=new Set<string>();
    for(const j of sources??[]){
      if(j.status!=="Complete" || j.direction!=="Upload")continue;
      const path=(j.file.uri??"").replaceAll("%2F","/");
      if(collection==="Downloads"?/download(s)?\//i.test(path):collection==="WhatsApp"?/whatsapp/i.test(path):/dcim\/camera/i.test(path))ids.add(j.file.id);
    }
    return ids;
  },[sources,collection]);
  const page = useLibraryPage(
    {
      ...(sharedRoot && shareFilter!=="All"?{filter_name:shareFilter}:{}),
      scope:
        photo && collection === "Screenshots"
          ? "screenshots"
          : tab === "Shared"
            ? folder
              ? "received_folder"
              : shareTab === "With me"
                ? "received"
                : "sent"
            : photo && collection === "Albums"
              ? "album"
              : photo && collection === "Favorites"
                ? "favorite_photos"
                : tab === "Favorites"
                  ? "favorites"
                  : tab === "Home"
                    ? "uploads"
                    : photo
                      ? collection === "Recent" ? "recent_photos" : "photos"
                      : location
                        ? "folder"
                        : route.params.search
                          ? "accessible"
                          : route.params.category
                            ? "all"
                            : "folder",
      parent:
        photo && collection === "Albums" ? album : location || folder || null,
      term: query.trim(),
      ordering: photo ? photoOrdering : tab === "Home" ? "Created" : sort,
      category:
        photo && collection === "Videos"
          ? "video"
          : filter === "All"
            ? undefined
            : filter,
      min_bytes: Number(min) * 1e6,
      since_at:
        from != null
          ? new Date(from).toISOString()
          : range
            ? new Date(
                new Date().setHours(0, 0, 0, 0) - range * 86400000,
              ).toISOString()
            : undefined,
      until_at: to != null ? new Date(tomorrow(to)).toISOString() : undefined,
    },
    browsing, tab !== "Home", tab === "Home" ? 3 : groupMedia && mediaMode === "Compact thumbnails" ? 100 : 50,
    !focused && !queue && !account && tab !== "Profile",
  );
  const scrollProps = usePageScroll(page.more);
  const path = usePath(folder, browsing, tab === "Files");
  const homeLoadError = recent.error || favorites.error;
  const mediaAccount=useWorkspace(s=>s.mediaAccount);
  const [pendingView, setPendingView] = useState<Entry>();
  const showViewers = (sharedRoot && shareTab === "By me") || tab === "Files" || tab === "Favorites";
  const viewers = useFileViewers(browsing && showViewers ? mediaAccount : undefined);
  const extension = route.params.search ? extensionQuery(query) : "";
  const visibleItems = React.useCallback((entries: Entry[]) =>
    tab === "Home"
      ? []
      : photo
        ? entries.filter(
            (f) =>
              (!f.parent || !guards?.includes(f.parent) || (album===f.parent && unlockedAlbum===album)) &&
              (!smart || smartIds.has(f.id) || (collection==="WhatsApp"?/whatsapp|[-_]wa[0-9]+/i.test(f.name):collection==="Camera"?/^(img|vid|dsc|pxl)[-_]?[0-9]/i.test(f.name):/^download/i.test(f.name))) &&
              (collection !== "Favorites" || f.favorite) &&
              (collection !== "Videos" || f.kind === "video") &&
              (collection !== "Screenshots" || /screenshot/i.test(f.name)) &&
              (collection !== "Albums" || f.parent === album),
          )
        : extension ? entries.filter(f=>f.kind!=="folder" && f.name.toLowerCase().endsWith(extension))
        : folderView && pins?.length ? [...entries].sort((a,b)=>Number(pins.includes(b.id))-Number(pins.includes(a.id))) : entries, [tab, photo, collection, album,pins,folderView,smart,smartIds,extension,guards,unlockedAlbum]);
  const listing = useMemo(() => visibleItems(page.entries), [visibleItems, page.entries]);
  const shareBadges = useShareBadges(sharedRoot && browsing, listing);
  const utility = (page: Props<"Utility">["route"]["params"]["page"]) =>
    page === "Profile"
      ? navigation.push("Workspace", { tab: "Profile", account: true })
      : page === "Transfers"
        ? navigation.push("Workspace", { tab, queue: true })
        : navigation.navigate("Utility", { page });
  const openShared = () => navigation.push("Workspace", { tab: "Shared" });
  function toggle(id: string) {
    if (ids.length === 1 && ids[0] === id) { clear(); return; }
    setIds((current) =>
      current.includes(id) ? current.filter((x) => x !== id) : [...current, id],
    );
  }
  function open(f: Entry, localOnly = false, carousel?:Entry[], checked = false) {
    if (!checked && !ids.length && !selecting && f.shared === "with" && f.kind !== "folder" && mediaAccount) {
      void Promise.all([singleView(f.id, mediaAccount), shareTool<ShareOptions[]>("options", f.id)]).then(([limit, [options]]) => {
        if (!navigation.isFocused() || useWorkspace.getState().mediaAccount !== mediaAccount) return;
        if (limit === "used" || (options?.view_limit && options.views >= options.view_limit)) {
          setBulk([f]);
          setIds([f.id]);
          setSheet("share");
        }
        else if (limit || options?.view_limit) setPendingView({ ...f, shareOptions: options });
        else open(f, localOnly, carousel, true);
      }).catch(report);
      return;
    }
    if(!ids.length && !selecting && !localOnly)recordVisit(f);
    if (ids.length || selecting) toggle(f.id);
    else if (f.kind === "folder")
      navigation.push("Workspace", {
        tab: f.shared === "with" ? "Shared" : "Files",
        folder: f.id,
      });
    else {
      if (!localOnly && f.shared !== "with")
        workspace.tag(f.id, { accessed: Date.now() }).catch(report);
      openMusic(f, { entries: listing, ordering: sort, complete: folderView && !queue &&
        !query && !count && !page.hasMore && listing.some(item => item.id === f.id) });
      if (f.kind === "audio") return;
      const neighbors = mediaWindow(carousel??listing, f.id);
      useWorkspace.setState({ preview:f,mediaNeighbors:neighbors });
      navigation.navigate("Preview", { id: f.id, kind: f.kind });
    }
  }
  const mini = mediaMode === "Compact thumbnails";
  const summary = useMemo(() => folderSummary(listing, page.hasMore), [listing, page.hasMore]);
  const { width } = useWindowDimensions();
  const zoom = usePhotoZoom(photo && mediaMode!=="Waterfall", mediaColumns(width, mediaMode));
  const columns = zoom.columns;
  const selection = useGallerySelection(route.key, listing, ids, setIds);
  const memoriesList = useMemo(() => photo && collection === "All photos" && !query && !count
    ? memories(listing, new Date()) : [], [listing, photo, collection, query, count]);
  const rows = useMemo(() => {
    if (showCards) return folderRows(listing, "List");
    const mediaBlock = mediaMode === "Waterfall" ? 8 : columns;
    if (tab === "Files" && folderView) {
      return datedFolderRows(listing, fileMode, groupMedia ? mediaBlock : undefined);
    }
    if (!groupMedia) return folderRows(listing, fileMode);
    const now = new Date();
    const formatter = groupByDate ? new Intl.DateTimeFormat("en-US", group === "Year"
      ? { year: "numeric" } : group === "Month" ? { month: "long", year: "numeric" }
        : { month: "long", day: "numeric", year: "numeric" }) : undefined;
    return browseRows(listing, mediaBlock, fileBlockSize(fileMode),
      formatter ? file => {
        const date = galleryTimestamp(file, photoOrdering === "Accessed");
        return date !== undefined ? relativeGroup(date, group, group === "Day" ? formatDate(date) : formatter.format(date), now) : "Date unavailable";
      } : undefined);
  }, [listing, groupByDate, photoOrdering, group, mediaMode, columns, fileMode, groupMedia, tab, folderView, showCards]);
  const picked=useMemo(()=>new Set(ids),[ids]);
  const pair=ids.length===2 ? listing.filter(f=>ids.includes(f.id)&&f.kind==="image" && f.shared!=="with") : [];
  const choosing = selecting || (ids.length > 0 && (photo || !sheet));
  const receivedSelection = choosing && listing.concat(bulk).some(f => picked.has(f.id) && f.shared === "with");
  const [pendingSelection, setPendingSelection] = useState<string[]>();
  const selectingAll = pendingSelection === ids;
  const selectionRequest = React.useRef(0);
  useEffect(() => () => { selectionRequest.current++; }, [ids, tab, folder, query, shareTab]);
  async function selectAll() {
    const request = ++selectionRequest.current;
    setPendingSelection(ids);
    try {
      const items = visibleItems(await page.selectAll());
      if (request !== selectionRequest.current) return;
      setBulk(items);
      setIds(items.map(item => item.id));
    } catch (error) {
      if (request === selectionRequest.current) report(error);
    } finally {
      setPendingSelection(current => current === ids ? undefined : current);
    }
  }
  const emptyFolder = tab === "Files" && !listing.length && !query.trim() && !count &&
    !route.params.search && !page.busy && !page.error && !page.offline;
  const title =
    tab === "Home"
      ? "Your workspace"
      : tab === "Files"
        ? (path[path.length - 1]?.name ??
          (route.params.search ? "Search" : folder ? "Folder" : "All files"))
        : sharedRoot ? "Shared files" : tab;
  const header =
    tab === "Home" ? (
      <Home
        focused={browsing}
        loading={recent.busy || page.busy}
        recentFiles={recent.entries.slice(0,3)}
        resume={recent.entries}
        favoriteFiles={favorites.entries}
        recentUploads={page.entries}
        open={(file,neighbors)=>open(file,false,neighbors)}
        add={setSheet}
        backup={()=>utility("Automatic backup")}
        storage={() => utility("Storage")}
        recent={() => utility("Recent")}
        favorites={() => navigation.push("Workspace", { tab: "Favorites" })}
        uploads={() => utility("Recent uploads")}
        transfers={() => utility("Transfers")}
        search={() =>
          navigation.push("Workspace", { tab: "Files", search: true })
        }
      />
    ) : (
      <View
        style={{
          gap: photo ? 8 : choosing ? 16 : 12,
          paddingBottom: choosing || (photo && mini) ? 0 : 12,
        }}
      >
        <View style={layout.row}>
          <View style={{ flex: 1 }}>
            <Label size={28} strong>
              {title}
            </Label>
            {folder && (
              <View style={[layout.row, { flexWrap: "wrap" }]}>
                <Tool
                  icon={Folder} title="My files"
                  onPress={() => navigation.push("Workspace", { tab: "Files" })}
                />
                {path.slice(0, -1).map((p) => (
                  <Tool
                    key={p.id}
                    icon={Folder} title={p.name}
                    onPress={() =>
                      navigation.push("Workspace", {
                        tab: "Files",
                        folder: p.id,
                      })
                    }
                  />
                ))}
              </View>
            )}
          </View>
          {tab === "Files" && !folder && !choosing && (
            <Action plain small icon={Share2} title="Shared files"
              onPress={openShared} />
          )}
          {(tab === "Favorites" || sharedRoot) && (
            <Action
              outline
              title={search ? "Close search" : sharedRoot ? "Search shared files" : "Search favorites"}
              icon={search ? X : Search}
              iconOnly
              onPress={() => {
                animateSearch();
                setSearch(!search);
                setQuery("");
              }}
            />
          )}
        </View>
        <>
          {!route.params.search && (tab === "Files" || search) && (
            <View style={[layout.row, { gap: 7 }]}>
              <View
                style={[
                  layout.row,
                  {
                    flex: 1,
                    gap: 6,
                    borderRadius: 10,
                    minHeight: 44,
                    paddingHorizontal: 10,
                    backgroundColor: c.card,
                    borderWidth: 1,
                    borderColor: c.line,
                  },
                ]}
              >
                <View style={{ width: 16 }}><Search size={16} color={c.muted} /></View>
                <TextInput
                  autoFocus={search}
                  accessibilityLabel="Search files"
                  placeholder={
                    tab === "Files" && !route.params.search
                      ? "Search this folder"
                      : "Search files and folders"
                  }
                  placeholderTextColor={c.muted}
                  value={query}
                  onSubmitEditing={({ nativeEvent }) => workspace.saveSearch(nativeEvent.text).catch(report)}
                  returnKeyType="search"
                  onChangeText={setQuery}
                  style={{
                    flex: 1,
                    minWidth: 0,
                    fontFamily: fonts.body,
                    fontSize: typeSize(12),
                    minHeight: 42,
                    color: c.ink,
                  }}
                />
                {!!query && <Action iconOnly plain small title="Clear search text" icon={X} onPress={() => { animateSearch(); setQuery(""); }} />}
              </View>
              {tab === "Files" && !choosing && (
                <>
                  <Action small outline iconOnly title={count ? "Filter (" + count + ")" : "Filter"} icon={ListFilter}
                    style={{ borderRadius: 10, borderColor: count ? c.accent : c.line, backgroundColor: count ? c.tint : c.card }}
                    onPress={() => show("filters")} />
                  <Action small outline title={sort} icon={ChevronDown} iconPosition="end"
                    style={{ borderRadius: 10, maxWidth: "33%" }} onPress={() => show("sort")} />
                </>
              )}
            </View>
          )}
          {tab==="Files" && !folder && !route.params.search && !choosing && !query && !count && <Visits folders focused={browsing} open={open}/>}
          {route.params.search && !choosing && <SearchTools criteria={criteria} update={update} term={query} set={setQuery} open={open}/>}
          {route.params.search && !query && (
            <View style={[layout.row, { flexWrap: "wrap" }]}>
              {!!history.length && <Action icon={X} title="Clear history" onPress={() => workspace.clearSearches().catch(report)} />}
              {history.map((q) => (
                <View key={q} style={[layout.row,{gap:0}]}><Action icon={Search} title={q} onPress={() => setQuery(q)} /><Action small iconOnly plain title={"Remove "+q} icon={X} onPress={()=>workspace.clearSearches(q).catch(report)}/></View>
              ))}
            </View>
          )}
          {photo && !choosing && (
            <PhotoToolbar collection={collection} album={selectedAlbum} mode={mediaMode}
              count={count} sort={photoSort} group={group}
              review={Platform.OS==="android" ? ()=>showReview(true) : undefined}
              choose={(value, selected) => {
                if(selected && guards?.includes(selected.id)){
                  void auth.verifyDevice().then(()=>{
                    unlockAlbum(selected.id);setCollection(value);setAlbum(selected);
                  }).catch(report);
                  return;
                }
                unlockAlbum(undefined);
                setCollection(value);
                setAlbum(selected);
                if (value === "Videos" && filter !== "All") update({ ...criteria, kind: "All" });
              }}
              view={() => show("view")} filter={() => show("filters")}
              organize={(order, period) => {
                setPhotoSort(order);
                setGroup(period);
              }} />
          )}
          {photo && !choosing && <GalleryHint/>}
          {smart&&!choosing&&<Label muted size={12}>Suggestions from filenames and available source paths in loaded photos.</Label>}
          {sharedRoot && mediaAccount && !choosing && !search && <RecipientCard account={mediaAccount} notify={notify} />}
          {sharedRoot && !choosing && (
            <View
              style={[
                layout.row,
                {
                  backgroundColor: c.line,
                  padding: 3,
                  borderRadius: 11,
                  gap: 0,
                  marginTop: 4,
                },
              ]}
            >
              {["With me", "By me"].map((t) => (
                <Action
                  key={t}
                  small
                  plain={t !== shareTab}
                  accessibilityRole="tab"
                  selected={t === shareTab}
                  title={t}
                  icon={t === "With me" ? Inbox : Send}
                  style={{ flex: 1 }}
                  onPress={() => {setShareTab(t);setShareFilter("All");}}
                />
              ))}
            </View>
          )}
          {sharedRoot && !choosing && <ShareFilters sent={shareTab==="By me"} value={shareFilter} choose={setShareFilter}
            manage={file=>{setBulk([file]);setIds([file.id]);setSheet("share");}}/>}
          {!choosing && !!memoriesList.length && <Memories files={memoriesList} open={() => {
            const first = memoriesList[0];
            useWorkspace.setState({ preview: first, mediaNeighbors: memoriesList });
            navigation.navigate("Preview", { id: first.id, kind: first.kind });
          }} />}
          {!choosing && folderControls ? (
            emptyFolder ? null :
            <View style={[layout.row, { gap: 8 }]}>
              <View style={{ flex: 1 }}>
                {!page.busy && !page.error && <Label size={12} muted>{summary}</Label>}
              </View>
              {tab === "Shared" && (
                <Action small plain iconOnly title="Sort files" icon={ArrowDownWideNarrow} onPress={() => show("sort")} />
              )}
              <ButtonSurface accessibilityLabel={"Folder view, " + fileMode} onPress={() => show("view")}
                style={[layout.row, { minHeight: 42, paddingHorizontal: 10, gap: 6, borderRadius: 10,
                  backgroundColor: c.card, borderColor: c.line, borderWidth: 1 }]}>
                <LayoutIcon size={15} color={c.ink} />
                <Label size={12} strong>{fileMode}</Label>
                <ChevronDown size={14} color={c.muted} />
              </ButtonSurface>
            </View>
          ) : !choosing && !photo ? (
            <View
              style={[
                layout.row,
                {
                  gap: 4,
                  flexWrap: "wrap",
                  borderBottomWidth: tab === "Favorites" || sharedRoot ? 0 : 1,
                  borderColor: c.line,
                  paddingBottom: 4,
                },
              ]}
            >
              <Tool
                title="View"
                icon={LayoutGrid}
                onPress={() => show("view")}
              />
              {tab !== "Files" && (
                <Tool icon={ArrowDownWideNarrow} title={sort} onPress={() => show("sort")} />
              )}
              <View style={{ flex: 1 }} />
            </View>
          ) : null}
        </>
      </View>
    );
  const homeScreen = tab === "Home" && !queue && !account;
  return (
    <>
      {choosing && <ScreenHeader back={clear}
        notifications={() => utility("Notifications")} />}
      {choosing ? (
        <View
          style={[
            layout.row,
            {
              gap: 0, flexWrap: "wrap",
              minHeight: 48, backgroundColor: c.card, borderRadius: 16, marginTop: 6,
              maxWidth: 780, width: "94%", alignSelf: "center",
              borderWidth: 1,
              borderColor: c.line,
            },
          ]}
        >
          <Action plain title="Exit selection" iconOnly icon={X} onPress={clear} />
          <View style={{ flex: 1, minWidth: 86 }}>
            <Label strong size={15} lines={1}>
              {ids.length ? ids.length + " selected" : "Select items"}
            </Label>
          </View>
          <Action small plain icon={ListChecks} title={selectingAll ? "Selecting…" : "Select all"} disabled={selectingAll} onPress={selectAll} />
          {!!ids.length && (
            <View style={[layout.row, { width: "100%", gap: 0, flexWrap: "wrap", borderTopWidth: 1, borderColor: c.line }]}>
              {pair.length===2 && <Action plain small title="Compare" icon={Columns2} onPress={()=>setCompare(true)}/>}
              {(!receivedSelection || ids.length === 1) && (
                <Action
                  plain
                  small
                  title={receivedSelection ? "Details" : "Share"}
                  icon={receivedSelection ? Eye : Share2}
                  onPress={() => setSheet("share")}
                />
              )}
              {!receivedSelection && <Action
                plain
                small
                title="Move"
                icon={Folder}
                onPress={() => setSheet("move")}
              />}
              <Action
                plain
                small
                title="More"
                icon={Ellipsis}
                onPress={() => setSheet("actions")}
              />
            </View>
          )}
        </View>
      ) : (
        <ScreenHeader back={folder || queue || account || tab === "Shared" ? navigation.goBack : undefined}
          notifications={() => utility("Notifications")}>
          {homeScreen && (
            <ButtonSurface
              accessibilityRole="button"
              accessibilityLabel="Open profile"
              hitSlop={4}
              style={{
                width: 36,
                height: 36,
                borderRadius: 18,
                backgroundColor: "#dedfff",
                justifyContent: "center",
                alignItems: "center",
              }}
              onPress={() =>
                navigation.replaceParams({ tab: "Profile" })
              }
            >
              <Avatar name={name} uri={avatar} size={34} />
            </ButtonSurface>
          )}
        </ScreenHeader>
      )}
      {tab === "Files" && !queue && !folder && !route.params.search && !choosing && !query && !count &&
        <PrivateCopies />}
      {route.params.search && !choosing && !queue && <View style={[layout.row,{paddingHorizontal:18,paddingBottom:8}]}>
        <TextInput style={{flex:1,color:c.ink,backgroundColor:c.card,padding:12,borderRadius:14}} autoFocus accessibilityLabel="Search files" placeholder="Search or type .pdf" placeholderTextColor={c.muted}
          value={query} onChangeText={setQuery} onSubmitEditing={()=>workspace.saveSearch(query).catch(report)}/>
        {!!query&&<Action iconOnly plain icon={X} title="Clear search" onPress={()=>setQuery("")}/>}
        <Action iconOnly outline icon={ListFilter} title="Filters" onPress={()=>show("filters")}/>
        <Action iconOnly outline icon={ArrowDownWideNarrow} title="Sort" onPress={()=>show("sort")}/>
      </View>}
      {reviewPhotos && photo && <PhotoReview files={listing} close={()=>showReview(false)} open={(f,group)=>open(f,false,group)}/>}
      {account ? (
        <AccountSettings open={utility} />
      ) : queue ? (
        <UploadQueue open={open} />
      ) : tab === "Profile" ? (
        <Account
          go={(page) =>
            page === "Shared"
              ? navigation.push("Workspace", { tab: "Shared" })
              : utility(page)
          }
        />
      ) : (
        <View style={{ flex: 1, overflow: "hidden" }} {...zoom.handlers}>
        <View style={{ flex: 1 }} {...(photo ? selection.handlers : {})}>
        <SearchTerm.Provider value={query}>
        <PullReveal><GalleryList columns={columns} anchor={zoom.anchor} preview={photo && browsing && !choosing && !reduceMotion?setAutoVideo:undefined} gallery={photo} recent={photoOrdering === "Accessed"} pinching={zoom.pinching}
          scrollEnabled={!drop.dragging && !zoom.pinching && !selection.dragging}
          key={fileMode + mediaMode + group + tab + collection + album + shareTab + groupMedia}
          data={rows}
          {...scrollProps}
          windowSize={5}
          maxToRenderPerBatch={6}
          initialNumToRender={photo ? 6 : 8}
          refreshing={page.refreshing}
          onRefresh={page.offline ? undefined : page.refresh}
          ListFooterComponent={
            page.loadingMore ? <ActivityIndicator accessibilityLabel="Loading more" style={{ padding: 14 }} color={c.accent} />
              : tab === "Home" ? <PageNavigation page={{ error: homeLoadError || page.error, refresh: page.refresh }} />
              : page.error ? <PageNavigation page={page} />
              : page.more && listing.length < page.entries.length
                ? <Action plain icon={ChevronDown} title="Check more files" onPress={page.more} /> : undefined
          }
          keyExtractor={(r) => r.items[0].id}
          ListHeaderComponent={header}
          contentContainerStyle={{
            paddingHorizontal: homeScreen ? 20 : 22,
            paddingTop: homeScreen ? 10 : 12,
            paddingBottom: 90,
            width: "100%",
            maxWidth: 800,
            alignSelf: "center",
          }}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={
            tab === "Home" ? undefined : page.busy ? (
              photo ? <FileSkeleton mode="Basic grid"/> : <FileSkeleton mode={showCards ? "List" : fileMode} />
            ) : page.error ? undefined : page.offline ? (
              <View style={{alignItems:"center",padding:24,gap:10}}>
                <BrandMark size={42}/><Label strong>You’re offline</Label>
                <Label muted center>Reconnect to refresh ProjectCloud. Downloaded files are still available.</Label>
                <Action outline icon={Folder} title="Offline files" onPress={()=>utility("Offline files")}/>
              </View>
            ) : page.hasMore ? (
              <Label muted center>No matches in the files loaded so far.</Label>
            ) : tab === "Files" ? (
              <FilesEmptyState query={query} filtered={count > 0} folder={!!folder} searching={!!route.params.search}
                clear={() => { setQuery(""); update(empty); }}
                add={() => setSheet("add")} />
            ) : tab === "Shared" ? (
              sharedRoot && shareFilter==="Viewed" && !query.trim() && !count ?
                <AnimatedEmptyState icon={Eye} title="Nothing in Viewed yet" detail="Files appear here after your last available view. You can ask the owner for another." />
              : sharedRoot && shareFilter!=="All" ? <AnimatedEmptyState icon={Search} title="No matching shares" detail="Try another sharing filter.">
                <Action plain small icon={X} title="Clear filter" onPress={()=>setShareFilter("All")}/>
              </AnimatedEmptyState> : query.trim() ? (
                <AnimatedEmptyState icon={Search} title="No shared files found" detail="Try another file or folder name.">
                  <Action small plain icon={X} title="Clear search" onPress={() => setQuery("")} />
                </AnimatedEmptyState>
              ) : folder ? (
                <AnimatedEmptyState icon={Folder} title="This folder is empty" detail="Files added to this shared folder will appear here." />
              ) : shareTab === "With me" ? (
                <AnimatedEmptyState icon={Inbox} title="No active shares" detail="Check Viewed for files you’ve finished or share your recipient code to receive files." />
              ) : (
                <AnimatedEmptyState icon={Send} title="No files shared yet" detail="Choose a file or folder and tap Share to give someone access.">
                  <Action small outline icon={Folder} title="Browse files" onPress={() => navigation.push("Workspace", { tab: "Files" })} />
                </AnimatedEmptyState>
              )
            ) : tab === "Favorites" ? (
              query.trim() ? (
                <AnimatedEmptyState icon={Search} title="No matching favorites" detail="Try a different file or folder name.">
                  <Action small plain icon={X} title="Clear search" onPress={() => setQuery("")} />
                </AnimatedEmptyState>
              ) : (
                <AnimatedEmptyState icon={FavoriteIcon} title="No favorites yet" detail="Tap the heart on a file or folder to keep it here.">
                  <Action small outline icon={Folder} title="Browse files" onPress={() => navigation.push("Workspace", { tab: "Files" })} />
                </AnimatedEmptyState>
              )
            ) : (
              <Label muted>
                {query
                  ? "No files match your search."
                  : "No files in this collection."}
              </Label>
            )
          }
          renderItem={({ item: row, index }) => {
            const first = index === 0 || !!row.label || rows[index - 1].media !== row.media;
            const last = index === rows.length - 1 || !!rows[index + 1].label || rows[index + 1].media !== row.media;
            const heading = row.label ? (
              <View accessibilityRole="header" style={{
                marginTop: photo ? (mini ? 16 : 14) : index ? 14 : 2,
                marginBottom: photo ? (mini ? 4 : 12) : 8,
              }}>
                <Label strong muted={filesList} size={photo ? (mini ? 14 : 18) : filesList ? 13 : 16}>{row.label}</Label>
              </View>
            ) : null;
            if (showCards || (filesList && !row.media)) {
              const file = row.items[0];
              const card=(<LibraryFileCard
                    shareBadge={sharedRoot && shareFilter==="Viewed" ? "No views left" : sharedRoot?shareBadges.get(file.id):undefined}
                    viewers={viewers.get(file.id)}
                    sharing={sharedRoot || file.shared === "with" ? () => { setIds([file.id]); setSheet("share"); } : undefined}
                    file={file} choosing={choosing} selected={picked.has(file.id)}
                    open={() => open(file)} notify={notify}
                    select={() => { setSelecting(true); toggle(file.id); }}
                    actions={() => { setIds([file.id]); setSheet("actions"); }} />);
              return <>{heading}{tab==="Files" && choosing && folderView && !file.shared ? drop.row(file,picked.has(file.id),card):card}</>;
            }
            if (row.media) return (
              <View style={{ marginBottom: last || !mini ? 6 : compactGap, marginTop: first && index > 0 && !heading ? 6 : 0 }}>
                {heading}
                <MediaRow autoVideo={autoVideo} previewVideos={photo && browsing && !choosing && !zoom.pinching} items={row.items} columns={columns} mode={mediaMode}
                  zoomScale={photo && mediaMode!=="Waterfall" ? zoom.scale : undefined}
                  startOnTile={photo && mediaMode!=="Waterfall" ? zoom.startOnTile : undefined}
                  open={open} selected={file => picked.has(file.id)}
                  longPress={file => {
                    if (photo) selection.start(file);
                    else { setSelecting(true); toggle(file.id); }
                  }} />
              </View>
            );
            return (
              <>
                {heading}
                <FolderRow items={row.items} mode={fileMode} first={first} last={last} viewers={viewers}
                  choosing={choosing} ids={ids} open={open}
                  longPress={file => {
                    setSelecting(true);
                    toggle(file.id);
                  }}
                  actions={file => {
                    setIds([file.id]);
                    setSheet("actions");
                  }} />
              </>
            );
          }}
        /></PullReveal>
        </SearchTerm.Provider>
        </View>
        </View>
      )}
      {!queue && tab !== "Profile" && !choosing && !emptyFolder && (
        <View
          style={{
            position: "absolute",
            bottom: 12,
            right: 17,
            shadowColor: "#272378",
            shadowOpacity: 0.22,
            shadowRadius: 9,
            shadowOffset: { width: 0, height: 4 },
            elevation: 6,
            borderRadius: 16,
            backgroundColor: c.accent,
            padding: 2,
          }}
        >
          <Action
            primary
            iconOnly
            title={photo?"Add photos or videos":"Add files or folders"}
            icon={photo?ImagePlus:Plus}
            onPress={() => setSheet(photo?"gallery":"add")}
          />
        </View>
      )}
      {compare && <Compare files={pair} close={()=>setCompare(false)}/>}
      {pendingView && <ConfirmationSheet title={pendingView.shareOptions?.view_limit ? "Limited views" : "View once"} icon={Eye} danger={false}
        message={viewPrompt(pendingView.name, pendingView.shareOptions)}
        confirmLabel={pendingView.shareOptions?.view_limit ? "Use one view" : "Open once"} onCancel={() => setPendingView(undefined)}
        onConfirm={() => {
          const confirmed = { ...pendingView, singleViewConfirmed: !pendingView.shareOptions?.view_limit };
          setPendingView(undefined);
          open(confirmed, false, [confirmed], true);
        }} />}
      {sheet && (
        <Controls
          items={[
            ...new Map(
              [...bulk, ...page.entries].map((f) => [f.id, f]),
            ).values(),
          ]}
          initial={sheet}
          ids={ids}
          parent={folder ?? null}
          close={clear}
          done={clear}
          notify={notify}
          transfers={() => utility("Transfers")}
        />
      )}
      {panel === "filters" && (
        <FilterSheet
          media={photo ? collection === "Videos" ? "video" : "all" : undefined}
          value={criteria}
          files={page.entries}
          apply={(v) => {
            animateSearch();
            update(v);
            show(null);
          }}
          close={() => show(null)}
        />
      )}
      {panel && panel !== "filters" && (
        <Sheet
          dense
          title={
            panel === "view"
              ? media
                ? "Photo and video layout"
                : folderView ? "Folder view" : "View options"
              : "Sort files"
          }
          close={() => show(null)}
        >
          {panel === "view" ? (
            <>
              {(tab === "Favorites" || sharedRoot) && (
                <View style={[layout.row, { justifyContent: "space-between", paddingVertical: 8 }]}>
                  <Label strong size={14}>File cards</Label>
                  <Switch accessibilityLabel="File cards" value={showCards}
                    onValueChange={value => { tapFeedback(); if (sharedRoot) setSharedCards(value); else setUseCards(value); }} />
                </View>
              )}
              {!showCards && !media && (
                <>
                  {!folderControls && <Label strong size={14}>Folders and files</Label>}
                  <Options items={fileLayouts} selected={fileMode} choose={v => {
                    workspace.preferences({ fileMode: storedMode[v as typeof fileMode] }).catch(report);
                    show(null);
                  }} />
                  {folderControls ? (
                    <View style={[layout.row, { paddingVertical: 8 }]}>
                      <View style={{ flex: 1 }}><Label size={14} strong>Separate photo and video layout</Label></View>
                      <Switch accessibilityLabel="Separate photo and video layout" value={separateMedia}
                        onValueChange={value => { tapFeedback(); workspace.preferences({
                          prefs: { ...useWorkspace.getState().prefs, "Separate media layout": value },
                        }).catch(report); }} />
                    </View>
                  ) : <Label strong size={14}>Photos and videos</Label>}
                </>
              )}
              {!showCards && groupMedia && <Options items={mediaLayouts} selected={mediaMode} choose={v => {
                workspace.preferences({ photoMode: storedMode[v as typeof mediaMode] }).catch(report);
                show(null);
              }} />}
            </>
          ) : (
            <Options items={sorts} selected={sort} choose={value => {
              setSort(value as typeof sort);
              if(tab==="Files"&&folderView)personalize(p=>({...p,sorting:{...p.sorting,[folderKey]:value}})).catch(report);
              show(null);
            }} />
          )}
        </Sheet>
      )}
    </>
  );
}
