import { LibraryTabs } from "./LibraryTabs";
import { useLibraryPage, usePath } from "../services/library";
import { PageNavigation } from "./PageNavigation";
import { nearEnd } from "../services/scrollPage";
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
import { browseRows, fileBlockSize, fileLayouts, folderRows, folderSummary, mediaColumns, mediaLayouts, selectedLayout, storedMode } from "./browseLayouts";
import { MediaRow } from "./MediaRow";
import { usePageScroll } from "./usePageScroll";

import { FolderRow } from "./FolderRow";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { useIsFocused } from "@react-navigation/native";
import {
  BackHandler,
  ActivityIndicator,
  useWindowDimensions,
  FlatList,
  Switch,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import {
  Inbox, Send, ArrowDownWideNarrow, ListChecks, Star, Camera, Images, ChevronLeft,
  Bell,
  Check,
  Ellipsis,
  ChevronDown,
  Columns2,
  List,
  Share2,
  Folder,
  LayoutGrid,
  Clock,
  Plus,
  Search,
  ListFilter,
  Video,
  X,
} from "lucide-react-native";
import { ButtonSurface,
  Action,
  brand,
  fonts,
  Label,
  layout,
  report,
  Sheet,
  useColors,
} from "../ui";
import { Entry } from "./model";
import { Home, AddMode } from "./Home";
import { BrandMark } from "../BrandMark";
import { Controls } from "./Controls";
import { Account } from "../profile/Account";
import { Props } from "../routes";
import { useWorkspace, workspace } from "../services/workspace";
const layoutIcons = { "Basic grid": LayoutGrid, Waterfall: Columns2, List };

export function Workspace({ route, navigation }: Props<"Workspace">) {
  const { tab, folder, queue, account } = route.params;
  const focused = useIsFocused();
  const browsing = focused && !queue && !account && tab !== "Profile";
  const c = useColors(),
    photo = tab === "Photos",
    insets = useSafeAreaInsets();
  const [group, setGroup] = useState<(typeof groups)[number]>("Month");
  const [photoSort, setPhotoSort] = useState<(typeof photoSorts)[number]>();
  const [panel, show] = useState<"view" | "sort" | "filters" | "group" | "selection" | null>(
    null,
  );
  const [criteria, update] = useState<Criteria>({
    ...empty,
    kind: route.params.category ?? "All",
  });
  const { kind: filter, range, from, to, min, location } = criteria;
  const media = photo || filter === "image" || filter === "video";
  const folderView = !media && ((tab === "Files" && !route.params.search) || (tab === "Shared" && !!folder));
  const fileMode = useWorkspace(s => selectedLayout(false, s.fileMode));
  const separateMedia = useWorkspace(s => !!s.prefs["Separate media layout"]);
  const groupMedia = !folderView || separateMedia;
  const LayoutIcon = layoutIcons[fileMode];
  const mediaMode = useWorkspace(s => selectedLayout(true, s.photoMode ?? (photo ? undefined : "Tiles")));
  const count = Object.entries(criteria).filter(
    ([key, v]) => v !== empty[key as keyof Criteria] && v != null,
  ).length;
  const name = useWorkspace((s) => s.name);
  const avatar = useWorkspace((s) => s.cloudAvatar ?? s.avatar);

  const [query, setQuery] = useState(""),
    [search, setSearch] = useState(!!route.params.search),
    [sort, setSort] = useState<(typeof sorts)[number]>("Modified"),
    [ids, setIds] = useState<string[]>(
      route.params.selectedId ? [route.params.selectedId] : [],
    ),
    [sheet, setSheet] = useState<AddMode | "actions" | "move" | "share" | null>(
      null,
    );
  const [collection, setCollection] = useState("All photos"),
    [shareTab, setShareTab] = useState("With me"),
    [album, setAlbum] = useState<string | null>(null),
    [selecting, setSelecting] = useState(false);
  const [bulk, setBulk] = useState<Entry[]>([]);
  const [toast, notify] = useState("");
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => notify(""), 3000);
    return () => clearTimeout(timer);
  }, [toast]);
  function clear() {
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
  const history = useWorkspace((s) => s.searches);
  const recent = useLibraryPage(
    { scope: "recent", ordering: "Accessed" },
    browsing && tab === "Home", false, 3,
  );
  const favorites = useLibraryPage({ scope: "favorites" }, browsing && tab === "Home", false, 3);
  const albums = useLibraryPage(
    { scope: "all", category: "folder", ordering: "Name" },
    browsing && photo && collection === "Albums", true,
  );
  const photoOrdering = photoSort ?? (collection === "Recent" ? "Accessed" : photoSorts[0]);
  const groupByDate = photo && (photoOrdering.startsWith("Date taken") || photoOrdering === "Accessed");
  const page = useLibraryPage(
    {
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
  );
  const scrollProps = usePageScroll(page.more);
  const albumX = useRef(0);
  const path = usePath(browsing ? folder : undefined);
  const homeLoadError = recent.error || favorites.error;
  const mediaAccount=useWorkspace(s=>s.mediaAccount);
  const listing = useMemo(() =>
    tab === "Home"
      ? []
      : photo
        ? page.entries.filter(
            (f) =>
              (collection !== "Favorites" || f.favorite) &&
              (collection !== "Videos" || f.kind === "video") &&
              (collection !== "Screenshots" || /screenshot/i.test(f.name)) &&
              (collection !== "Albums" || f.parent === album),
          )
        : page.entries, [tab, photo, page.entries, collection, album]);
  const utility = (page: Props<"Utility">["route"]["params"]["page"]) =>
    page === "Profile"
      ? navigation.push("Workspace", { tab: "Profile", account: true })
      : page === "Transfers"
        ? navigation.push("Workspace", { tab, queue: true })
        : navigation.navigate("Utility", { page });
  const openShared = () => navigation.push("Workspace", { tab: "Shared" });
  function toggle(id: string) {
    setIds((current) =>
      current.includes(id) ? current.filter((x) => x !== id) : [...current, id],
    );
  }
  function open(f: Entry) {
    if (ids.length || selecting) toggle(f.id);
    else if (f.kind === "folder")
      navigation.push("Workspace", {
        tab: f.shared === "with" ? "Shared" : "Files",
        folder: f.id,
      });
    else {
      const index=listing.findIndex(item=>item.id===f.id);
        const neighbors=listing.slice(Math.max(0,index-48),index+49).filter(item=>item.kind==="image" && !item.trashed && !item.deletionPending);
        useWorkspace.setState({ preview:f,mediaNeighbors:neighbors });
      if (f.shared !== "with")
        workspace.tag(f.id, { accessed: Date.now() }).catch(report);
      navigation.navigate("Preview", { id: f.id, kind: f.kind });
    }
  }
  const mini = mediaMode === "Compact thumbnails";
  const summary = useMemo(() => folderSummary(listing, page.hasMore), [listing, page.hasMore]);
  const { width } = useWindowDimensions();
  const columns = mediaColumns(width, mediaMode);
  const rows = useMemo(() => {
    if (!groupMedia) return folderRows(listing, fileMode);
    const formatter = groupByDate ? new Intl.DateTimeFormat("en-US", group === "Year"
      ? { year: "numeric" } : group === "Month" ? { month: "long", year: "numeric" }
        : { month: "long", day: "numeric", year: "numeric" }) : undefined;
    return browseRows(listing, mediaMode === "Waterfall" ? 8 : columns, fileBlockSize(fileMode),
      formatter ? file => {
        const date = photoOrdering === "Accessed" ? file.accessed : file.capturedAt;
        return date ? formatter.format(date) : "Date unavailable";
      } : undefined);
  }, [listing, groupByDate, photoOrdering, group, mediaMode, columns, fileMode, groupMedia]);
  const choosing = selecting || (ids.length > 0 && !sheet);
  const title =
    tab === "Home"
      ? "Your workspace"
      : tab === "Files"
        ? (path[path.length - 1]?.name ??
          (route.params.search ? "Search" : "All files"))
        : tab;
  const header =
    tab === "Home" ? (
      <Home
        focused={browsing}
        files={[
          ...new Map(
            [...recent.entries, ...favorites.entries, ...page.entries].map(
              (f) => [f.id, f],
            ),
          ).values(),
        ]}
        open={open}
        add={setSheet}
        storage={() => utility("Storage")}
        recent={() => utility("Recent")}
        favorites={() => navigation.push("Workspace", { tab: "Favorites" })}
        uploads={() => utility("Recent uploads")}
        plans={() => utility("Storage plans")}
        category={(category) =>
          navigation.push("Workspace", { tab: "Files", category })
        }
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
            <Action plain small title="Shared files"
              onPress={openShared} />
          )}
          {tab === "Favorites" && (
            <Action
              title="Search files"
              icon={search ? X : Search}
              iconOnly
              onPress={() => {
                setSearch(!search);
                setQuery("");
              }}
            />
          )}
        </View>
        <>
          {(tab === "Files" || search) && (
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
                    fontSize: 12,
                    minHeight: 42,
                    color: c.ink,
                  }}
                />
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
          {route.params.search && !query && (
            <View style={[layout.row, { flexWrap: "wrap" }]}>
              {!!history.length && <Action icon={X} title="Clear history" onPress={() => workspace.clearSearches().catch(report)} />}
              {history.map((q) => (
                <Action key={q} icon={Search} title={q} onPress={() => setQuery(q)} />
              ))}
            </View>
          )}
          {tab === "Photos" && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={{ marginTop: 8 }}
              contentContainerStyle={{ gap: 4 }}
            >
              {[
                "All photos",
                "Albums",
                "Recent",
                "Screenshots",
                "Videos",
                "Favorites",
              ].map((t) => (
                <Tool
                  key={t}
                  tab
                  icon={{ Albums: Folder, Recent: Clock, Screenshots: Camera, Videos: Video, Favorites: Star }[t] ?? Images}
                  active={collection === t}
                  title={t}
                  onPress={() => setCollection(t)}
                />
              ))}
            </ScrollView>
          )}
          {tab === "Photos" && collection === "Albums" && (
            <ScrollView horizontal contentContainerStyle={{ gap: 4 }} scrollEventThrottle={64}
              onScroll={({ nativeEvent: e }) => {
                if (nearEnd(e.contentOffset.x, albumX.current, e.layoutMeasurement.width, e.contentSize.width))
                  albums.more?.();
                albumX.current = e.contentOffset.x;
              }}>
              {[null, ...albums.entries.map((f) => f.id)].map((id) => (
                <Action
                  key={id ?? "root"}
                  primary={id === album}
                  icon={Folder}
                  title={
                    albums.entries.find((f) => f.id === id)?.name ?? "All files"
                  }
                  onPress={() => setAlbum(id)}
                />
              ))}
              {albums.loadingMore && <ActivityIndicator color={c.accent} />}
              {!!albums.error && <PageNavigation page={albums} />}
            </ScrollView>
          )}
          {tab === "Shared" && mediaAccount && <Text selectable style={{color:c.ink}}>My recipient code · {mediaAccount}</Text>}
          {tab === "Shared" && (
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
                  onPress={() => setShareTab(t)}
                />
              ))}
            </View>
          )}
          {!choosing && folderView ? (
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
              <Action small plain title="Select" style={{ paddingHorizontal: 2 }} onPress={() => setSelecting(true)} />
            </View>
          ) : !choosing ? (
            <View
              style={[
                layout.row,
                {
                  gap: 4,
                  flexWrap: "wrap",
                  borderBottomWidth: 1,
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
              {photo ? (
                <>
                  <Tool title="Sort" icon={ArrowDownWideNarrow} onPress={() => show("sort")} />
                  {groupByDate && <Tool title={group} icon={Clock} onPress={() => show("group")} />}
                </>
              ) : tab !== "Files" && (
                <Tool icon={ArrowDownWideNarrow} title={sort} onPress={() => show("sort")} />
              )}
              <View style={{ flex: 1 }} />
              <Tool title="Select" icon={Check} onPress={() => setSelecting(true)} />
            </View>
          ) : null}
        </>
      </View>
    );
  const homeScreen = tab === "Home" && !queue && !account;
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }}>
      <Backdrop />
      {choosing ? (
        <View
          style={[
            layout.row,
            {
              gap: 0,
              marginHorizontal: 12,
              minHeight: 48,
              borderBottomWidth: 1,
              borderColor: c.line,
            },
          ]}
        >
          <Action plain title="Exit selection" iconOnly icon={X} onPress={clear} />
          <View style={{ flex: 1 }}>
            <Label strong size={15} lines={1}>
              {ids.length ? ids.length + " selected" : "Select items"}
            </Label>
          </View>
          <Action plain iconOnly icon={ListChecks} title="Selection options" onPress={() => show("selection")} />
          {!!ids.length && (
            <>
              {ids.length === 1 && (
                <Action
                  plain
                  iconOnly
                  title="Share"
                  icon={Share2}
                  onPress={() => setSheet("share")}
                />
              )}
              {!listing.concat(bulk).some(f => ids.includes(f.id) && f.shared === "with") && <Action
                plain
                iconOnly
                title="Move"
                icon={Folder}
                onPress={() => setSheet("move")}
              />}
              <Action
                plain
                iconOnly
                title="Actions"
                icon={Ellipsis}
                onPress={() => setSheet("actions")}
              />
            </>
          )}
        </View>
      ) : (
        <View
          style={[
            layout.row,
            { paddingHorizontal: homeScreen ? 20 : 22, paddingBottom: 8, minHeight: homeScreen ? 52 : 56, gap: 6 },
          ]}
        >
          {folder || queue || account || tab === "Shared" ? (
            <Action
              iconOnly
              plain
              title="Back"
              icon={ChevronLeft}
              onPress={() => navigation.goBack()}
            />
          ) : (
            <BrandMark size={homeScreen ? 32 : 37} />
          )}
          <View style={{ flex: 1 }}>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              style={{
                fontFamily: fonts.heading,
                fontSize: queue || account ? 16 : homeScreen ? 20 : 21,
                letterSpacing: -1.2,
                color: c.ink,
              }}
            >
              {brand}
            </Text>
          </View>
          <Action plain iconOnly icon={Bell} title="Notifications" onPress={() => utility("Notifications")} />
          {tab === "Home" && !queue && (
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
                navigation.navigate("Workspace", { tab: "Profile" })
              }
            >
              <Avatar name={name} uri={avatar} size={34} />
            </ButtonSurface>
          )}
        </View>
      )}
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
        <FlatList
          key={fileMode + mediaMode + group + tab + collection + album + shareTab + groupMedia}
          data={rows}
          {...scrollProps}
          windowSize={5}
          maxToRenderPerBatch={6}
          initialNumToRender={8}
          refreshing={page.refreshing}
          onRefresh={page.offline ? undefined : page.refresh}
          ListFooterComponent={
            page.loadingMore ? <ActivityIndicator accessibilityLabel="Loading more" style={{ padding: 14 }} color={c.accent} />
              : tab === "Home" ? <PageNavigation page={{ error: homeLoadError || page.error, refresh: page.refresh }} />
              : page.error ? <PageNavigation page={page} /> : undefined
          }
          keyExtractor={(r) => r.items[0].id}
          ListHeaderComponent={header}
          contentContainerStyle={{
            paddingHorizontal: homeScreen ? 20 : 22,
            paddingTop: choosing ? 20 : homeScreen ? 10 : 12,
            paddingBottom: 90,
            width: "100%",
            maxWidth: 800,
            alignSelf: "center",
          }}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={
            tab === "Home" ? undefined : page.busy ? (
              <Label muted>{photo ? "Loading photos…" : "Loading files…"}</Label>
            ) : page.error ? undefined : page.offline ? (
              <Label muted>Connect to the internet to load this view.</Label>
            ) : (
              <Label muted>
                {query
                  ? "No files match your search."
                  : tab === "Favorites"
                    ? "Star files or folders to find them here."
                    : tab === "Files"
                      ? "This folder is empty."
                      : "No files in this collection."}
              </Label>
            )
          }
          renderItem={({ item: row, index }) => {
            const first = index === 0 || rows[index - 1].media !== row.media;
            const last = index === rows.length - 1 || rows[index + 1].media !== row.media;
            if (row.media) return (
              <View style={{ marginBottom: last || !mini ? 6 : 1, marginTop: first && index > 0 ? 6 : 0 }}>
                {!!row.label && (
                  <View style={{ marginTop: mini ? 16 : 14, marginBottom: mini ? 4 : 12 }}>
                    <Label strong size={mini ? 14 : 18}>{row.label}</Label>
                  </View>
                )}
                <MediaRow items={row.items} columns={columns} mode={mediaMode}
                  open={open} selected={file => ids.includes(file.id)}
                  longPress={file => {
                    setSelecting(true);
                    toggle(file.id);
                  }} />
              </View>
            );
            return (
              <FolderRow items={row.items} mode={fileMode} first={first} last={last}
                choosing={choosing} ids={ids} open={open}
                longPress={file => {
                  setSelecting(true);
                  toggle(file.id);
                }}
                actions={file => {
                  setIds([file.id]);
                  setSheet("actions");
                }} />
            );
          }}
        />
      )}
      {!queue && tab !== "Profile" && !choosing && (
        <View
          style={{
            position: "absolute",
            bottom: 66 + insets.bottom,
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
            title="Add files or folders"
            icon={Plus}
            onPress={() => setSheet("add")}
          />
        </View>
      )}
      <LibraryTabs
        inset={homeScreen}
        tab={tab}
        onSelect={(tab) => {
          clear();
          setQuery("");
          setSearch(false);
          update(empty);
          navigation.reset({
            index: 0,
            routes: [{ name: "Workspace", params: { tab } }],
          });
        }}
      />
      {!!toast && (
        <View pointerEvents="none" style={{
          position: "absolute", left: 18, right: 18, bottom: 72 + insets.bottom,
          backgroundColor: c.card, borderColor: c.line, borderWidth: 1, padding: 13, borderRadius: 12,
        }}>
          <Text accessibilityLiveRegion="polite" style={{
            color: c.ink, textAlign: "center", fontFamily: fonts.bold, fontSize: 13,
          }}>
            {toast}
          </Text>
        </View>
      )}
      {sheet && (
        <Controls
          select={(id) => {
            setIds([id]);
            setSelecting(true);
            setSheet(null);
          }}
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
          value={criteria}
          files={page.entries}
          apply={(v) => {
            update(v);
            show(null);
          }}
          close={() => show(null)}
        />
      )}
      {panel === "selection" && (
        <Sheet dense title="Selection options" close={() => show(null)}>
          <Tool title={listing.length > 500 ? "Select first 500" : "Select loaded items"} icon={ListChecks} onPress={() => {
            setIds(listing.slice(0, 500).map(file => file.id));
            show(null);
          }} />
          <Tool title="Select all" icon={ListChecks} onPress={() => {
            page.selectAll().then(items => {
              setBulk(items);
              setIds(items.map(file => file.id));
              show(null);
            }).catch(report);
          }} />
        </Sheet>
      )}
      {panel && panel !== "filters" && panel !== "selection" && (
        <Sheet
          dense
          title={
            panel === "view"
              ? media
                ? "Photo and video layout"
                : folderView ? "Folder view" : "View options"
              : panel === "sort"
                ? photo ? "Sort photos and videos" : "Sort files"
                : "Group photos"
          }
          close={() => show(null)}
        >
          {panel === "view" ? (
            <>
              {!media && (
                <>
                  {!folderView && <Label strong size={14}>Folders and files</Label>}
                  <Options items={fileLayouts} selected={fileMode} choose={v => {
                    workspace.preferences({ fileMode: storedMode[v as typeof fileMode] }).catch(report);
                    show(null);
                  }} />
                  {folderView ? (
                    <View style={[layout.row, { paddingVertical: 8 }]}>
                      <View style={{ flex: 1 }}><Label size={14} strong>Separate photo and video layout</Label></View>
                      <Switch accessibilityLabel="Separate photo and video layout" value={separateMedia}
                        onValueChange={value => workspace.preferences({
                          prefs: { ...useWorkspace.getState().prefs, "Separate media layout": value },
                        }).catch(report)} />
                    </View>
                  ) : <Label strong size={14}>Photos and videos</Label>}
                </>
              )}
              {groupMedia && <Options items={mediaLayouts} selected={mediaMode} choose={v => {
                workspace.preferences({ photoMode: storedMode[v as typeof mediaMode] }).catch(report);
                show(null);
              }} />}
            </>
          ) : (
            <Options
              items={panel === "sort" ? photo
                ? collection === "Recent" ? ["Recently opened", ...photoSorts] : photoSorts
                : sorts : groups}
              selected={panel === "sort" ? photo
                ? photoOrdering === "Accessed" ? "Recently opened" : photoOrdering
                : sort : group}
              choose={(v) => {
                if (panel === "group") setGroup(v as typeof group);
                else if (photo) setPhotoSort(v === "Recently opened" ? undefined : v as (typeof photoSorts)[number]);
                else setSort(v as typeof sort);
                show(null);
              }}
            />
          )}
        </Sheet>
      )}
    </SafeAreaView>
  );
}
