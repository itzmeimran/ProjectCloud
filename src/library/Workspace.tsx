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
  modes,
  FilterSheet,
  Tool,
  Options,
  SizeSlider,
  empty,
  tomorrow,
  type Criteria,
  type Mode,
} from "./Browse";

import { GalleryThumbnail } from "../media/GalleryThumbnail";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { useIsFocused } from "@react-navigation/native";
import {
  BackHandler,
  ActivityIndicator,
  StyleSheet,
  useWindowDimensions,
  FlatList,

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
  File,
  FileText,
  Folder,
  LayoutGrid,
  Image as ImageIcon,
  Clock,
  Share2,
  Music,
  Plus,
  Play,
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
import { Entry, formatSize, isPdf } from "./model";
import { Home, AddMode } from "./Home";
import { imageAspect } from "./media";
import { BrandMark } from "../BrandMark";
import { Controls } from "./Controls";
import { Account } from "../profile/Account";
import { Props } from "../routes";
import { useWorkspace, workspace } from "../services/workspace";
export const kindIcons = {
  folder: Folder,
  image: ImageIcon,
  document: FileText,
  audio: Music,
  video: Video,
  other: File,
};
export function Workspace({ route, navigation }: Props<"Workspace">) {
  const { tab, folder, queue, account } = route.params;
  const focused = useIsFocused();
  const browsing = focused && !queue && !account && tab !== "Profile";
  const c = useColors(),
    photo = tab === "Photos",
    insets = useSafeAreaInsets(),
    mode = useWorkspace((s) =>
      photo
        ? (s.photoMode ?? "Compact list")
        : (s.fileMode ?? (s.grid ? "Medium grid" : "Detailed list")),
    );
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
    browsing && tab === "Home", false, 2,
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
    browsing, photo || tab === "Files" || tab === "Favorites", tab === "Home" ? 2 : photo && mode === "Compact list" ? 100 : 50,
  );
  const scrollY = useRef(0);
  const albumX = useRef(0);
  const dragging = useRef(false);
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
  const compact = mode === "Compact list",
    mini = photo && compact,
    masonry = mode === "Masonry";
  const photoDivider = {
    borderRightWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: c.card === "#ffffff" ? "#ffffff" : "#000000",
  };
  const { width } = useWindowDimensions();
  const columns = mini
    ? Math.max(1, Math.floor((Math.min(width, 800) - 44) / 75))
    : mode === "Small grid"
      ? 4
      : mode === "Medium grid"
        ? 3
        : mode === "Large grid" || masonry
          ? 2
          : 1;
  const useGrid = columns > 1 || mode === "Single preview";
  const rows = useMemo(() => {
    const result: { label?: string; items: Entry[] }[] = [];
    const formatter = groupByDate ? new Intl.DateTimeFormat("en-US", group === "Year"
      ? { year: "numeric" } : group === "Month" ? { month: "long", year: "numeric" }
        : { month: "long", day: "numeric", year: "numeric" }) : undefined;
    let previous = "",
      row: (typeof result)[number] | undefined;
    for (const f of listing) {
      const date = photoOrdering === "Accessed" ? f.accessed : f.capturedAt;
      const label = formatter
        ? date ? formatter.format(date) : "Date unavailable"
        : "";
      if (
        !row ||
        row.items.length === (masonry ? 8 : columns) ||
        previous !== label
      ) {
        row = { label: label !== previous ? label : undefined, items: [] };
        result.push(row);
        previous = label;
      }
      row.items.push(f);
    }
    return result;
  }, [listing, groupByDate, photoOrdering, group, masonry, columns]);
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
          paddingBottom: choosing || mini ? 0 : 12,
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
            <Action plain small title="Shared" icon={Share2}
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
            <View
              style={[
                layout.row,
                {
                  borderRadius: 12,
                  marginTop: choosing ? 0 : 4,
                  marginBottom: choosing ? 0 : -2,
                  minHeight: 44,
                  paddingHorizontal: 14,
                  backgroundColor: c.card,
                  borderWidth: 1,
                  borderColor: c.line,
                },
              ]}
            >
              <Search size={19} color={c.muted} />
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
                  fontFamily: fonts.body,
                  fontSize: 13,
                  minHeight: 42,
                  color: c.ink,
                }}
              />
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
          {!choosing ? (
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
              ) : (
                <>
                  {tab === "Files" && (
                    <Tool
                      title={count ? "Filter (" + count + ")" : "Filter"}
                      icon={ListFilter}
                      onPress={() => show("filters")}
                    />
                  )}
                  <Tool icon={ArrowDownWideNarrow} title={sort} onPress={() => show("sort")} />
                </>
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
          key={mode + group + tab + collection + album}
          data={rows}
          scrollEventThrottle={64}
          onScrollBeginDrag={event => { dragging.current = true; scrollY.current = event.nativeEvent.contentOffset.y; }}
          onMomentumScrollEnd={() => { dragging.current = false; }}
          onScroll={({ nativeEvent: e }) => {
            if (dragging.current && nearEnd(e.contentOffset.y, scrollY.current, e.layoutMeasurement.height, e.contentSize.height))
              page.more?.();
            scrollY.current = e.contentOffset.y;
          }}
          windowSize={5}
          maxToRenderPerBatch={6}
          initialNumToRender={8}
          refreshing={page.refreshing}
          onRefresh={page.offline ? undefined : page.refresh}
          ListFooterComponent={
            page.loadingMore ? <ActivityIndicator accessibilityLabel="Loading more" style={{ padding: 14 }} color={c.accent} />
              : tab === "Home" ? <PageNavigation page={{ error: homeLoadError || page.error, refresh: page.refresh }} />
              : tab === "Shared" || page.error ? <PageNavigation page={page} /> : undefined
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
            function cell(f: Entry) {
              const Icon = kindIcons[f.kind],
                selected = ids.includes(f.id),
                image = f.kind === "image";
              const aspect = image ? imageAspect(f) : undefined;
              const presentation = /\.pptx?$/i.test(f.name);
              const mark = (
                <View
                  style={{
                    width: 20,
                    height: 20,
                    borderRadius: 10,
                    borderWidth: 1.3,
                    borderColor: selected ? c.accent : c.muted,
                    backgroundColor: selected ? c.accent : c.card,
                    justifyContent: "center",
                    alignItems: "center",
                  }}
                >
                  {selected && (
                    <Check color={c.card} strokeWidth={2.6} size={14} />
                  )}
                </View>
              );
              if (mini) {

                return (
                  <ButtonSurface
                    key={f.id}
                    accessibilityLabel={f.name}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onLongPress={() => {
                      setSelecting(true);
                      toggle(f.id);
                    }}
                    onPress={() => open(f)}
                    style={{
                      width: 75,
                      height: 75,
                      backgroundColor: c.tint,
                      overflow: "hidden",
                    }}
                  >
                    {mediaAccount && <GalleryThumbnail square allowVideoGeneration={false} file={f} owner={mediaAccount} edge={128} icon={<Icon color={c.accent} size={28}/>}/>}
                    {selected && <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: `${c.accent}59` }]} />}
                    {(f.kind === "video" || selected) && (
                      <View
                        style={{
                          position: "absolute",
                          bottom: 0,
                          right: 0,
                          width: 12,
                          height: 12,
                          alignItems: "center",
                          justifyContent: "center",
                          borderRadius: 3,
                          backgroundColor: selected ? c.accent : "#1a2033",
                        }}
                      >
                        {selected ? (
                          <Check size={9} color="white" />
                        ) : (
                          <Play size={9} color="white" />
                        )}
                      </View>
                    )}
                    <View pointerEvents="none" style={[StyleSheet.absoluteFill, photoDivider]} />
                  </ButtonSurface>
                );
              }
              const visual =
                (image || f.kind==="video" || f.kind==="audio" || isPdf(f)) && mediaAccount ? (
                  <GalleryThumbnail file={f} owner={mediaAccount} allowVideoGeneration={false} edge={mode==="Small grid"?128:256} icon={<Icon color={c.accent} size={28}/>}/>
                ) : (
                  <Icon
                    strokeWidth={1.65}
                    size={useGrid ? 28 : 19}
                    color={
                      presentation && c.card === "#ffffff"
                        ? "#d45610"
                        : f.kind === "folder" && c.card === "#ffffff"
                          ? "#1768de"
                          : c.accent
                    }
                  />
                );
              return (
                <ButtonSurface
                  key={f.id}
                  accessibilityRole="button"
                  accessibilityLabel={f.name}
                  accessibilityState={{ selected }}
                  onLongPress={() => {
                    setSelecting(true);
                    toggle(f.id);
                  }}
                  onPress={() => open(f)}
                  style={{
                    flexGrow: useGrid && !masonry ? 1 : 0,
                    overflow: "hidden",
                    flexDirection: useGrid ? "column" : "row",
                    justifyContent: "center",
                    alignItems: "center",
                    backgroundColor: selected ? c.tint : c.card,
                    borderColor: c.line,
                    borderWidth: 1,
                    borderTopWidth: useGrid || index === 0 || row.label ? 1 : 0,
                    borderTopLeftRadius:
                      useGrid || index === 0 || row.label ? 14 : 0,
                    borderTopRightRadius:
                      useGrid || index === 0 || row.label ? 14 : 0,
                    borderBottomLeftRadius:
                      useGrid || index === rows.length - 1 ? 14 : 0,
                    borderBottomRightRadius:
                      useGrid || index === rows.length - 1 ? 14 : 0,
                    paddingHorizontal: useGrid ? 0 : 10,
                    minHeight: useGrid ? undefined : compact ? 48 : 63,
                    paddingVertical: useGrid ? 0 : 2,
                    gap: useGrid ? 0 : 10,
                  }}
                >
                  <View
                    style={{
                      alignItems: "center",
                      justifyContent: "center",
                      backgroundColor:
                        presentation && c.card === "#ffffff"
                          ? "#ffeadb"
                          : f.kind === "folder" && c.card === "#ffffff"
                            ? "#e1efff"
                            : c.tint,
                      width: useGrid ? "100%" : compact ? 32 : 40,
                      minHeight: useGrid ? 44 : undefined,
                      aspectRatio: useGrid ? aspect : 1,
                      borderRadius: useGrid ? 0 : 10,
                      overflow: "hidden",
                    }}
                  >
                    {visual}
                    {choosing && useGrid && (
                      <View
                        style={{
                          position: "absolute",
                          right: 6,
                          top: 6,
                        }}
                      >
                        {mark}
                      </View>
                    )}
                    {photo && useGrid && <View pointerEvents="none" style={[StyleSheet.absoluteFill, photoDivider]} />}
                  </View>
                  {!mini && (
                    <View
                      style={[
                        layout.row,
                        {
                          gap: 0,
                          width: useGrid ? "100%" : undefined,
                          flex: useGrid ? undefined : 1,
                          paddingHorizontal: useGrid
                            ? columns > 2
                              ? 6
                              : 10
                            : 0,
                          paddingVertical: useGrid ? (columns > 2 ? 6 : 9) : 0,
                        },
                      ]}
                    >
                      <View style={{ flex: 1, gap: 3 }}>
                        <Label
                          lines={1}
                          size={columns === 4 ? 11 : useGrid ? 13 : 14}
                          strong
                        >
                          {f.name}
                        </Label>
                        {f.sharingSummary && <Label size={11} muted lines={2}>{f.sharingSummary}</Label>}
                        {!compact && (
                          <Label lines={1} size={columns === 4 ? 10 : 11} muted>
                            {f.kind === "folder"
                              ? "Folder · " + (f.children ?? 0) + " items"
                              : (presentation
                                  ? "Presentation"
                                  : f.kind === "image"
                                    ? "Photo"
                                    : f.kind[0].toUpperCase() +
                                      f.kind.slice(1)) +
                                " · " +
                                formatSize(f.size)}
                            {!useGrid &&
                              " · " +
                                new Date(f.modified).toLocaleDateString(
                                  "en-US",
                                  {
                                    month: "short",
                                    day: "numeric",
                                  },
                                )}
                          </Label>
                        )}
                      </View>
                      {choosing && !useGrid && mark}
                      {!choosing && !useGrid && (
                        <Action plain iconOnly icon={Ellipsis} title={"Actions for " + f.name}
                          onPress={() => {
                            setIds([f.id]);
                            setSheet("actions");
                          }}
                        />
                      )}
                    </View>
                  )}
                </ButtonSurface>
              );
            }
            const gap = mini ? 0 : 8;
            return (
              <View>
                {!!row.label && (
                  <View
                    style={{
                      marginTop: mini ? 16 : 14,
                      marginBottom: mini ? 4 : 12,
                    }}
                  >
                    <Label strong size={mini ? 14 : 18}>
                      {row.label}
                    </Label>
                  </View>
                )}
                <View
                  style={{
                    flexDirection: "row",
                    gap,
                    marginBottom: useGrid ? gap : 0,
                  }}
                >
                  {Array.from({ length: columns }, (_, i) => (
                    <View
                      key={i}
                      style={mini ? { width: 75 } : { flex: 1, gap }}
                    >
                      {row.items.map((f, k) =>
                        (masonry
                          ? Math.floor(k / Math.ceil(row.items.length / 2))
                          : k % columns) === i
                          ? cell(f)
                          : null,
                      )}
                    </View>
                  ))}
                </View>
              </View>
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
              ? photo
                ? "Photo layout"
                : "File layout"
              : panel === "sort"
                ? photo ? "Sort photos and videos" : "Sort files"
                : "Group photos"
          }
          close={() => show(null)}
        >
          <Options
            items={panel === "view" ? modes : panel === "sort" ? photo
              ? collection === "Recent" ? ["Recently opened", ...photoSorts] : photoSorts
              : sorts : groups}
            selected={panel === "view" ? mode : panel === "sort" ? photo
              ? photoOrdering === "Accessed" ? "Recently opened" : photoOrdering
              : sort : group}
            photo={photo}
            choose={(v) => {
              if (panel === "sort") {
                if (photo) setPhotoSort(v === "Recently opened" ? undefined : v as (typeof photoSorts)[number]);
                else setSort(v as typeof sort);
              }
              else if (panel === "group") setGroup(v as typeof group);
              else
                workspace
                  .preferences(
                    photo ? { photoMode: v as Mode } : { fileMode: v as Mode },
                  )
                  .catch(report);
              show(null);
            }}
          />
          {panel === "view" && (
            <SizeSlider
              mode={mode}
              choose={(v) => {
                workspace
                  .preferences(photo ? { photoMode: v } : { fileMode: v })
                  .catch(report);
                show(null);
              }}
            />
          )}
        </Sheet>
      )}
    </SafeAreaView>
  );
}
