import { useLibraryPage, usePath } from "../services/library";
import { PageNavigation } from "./PageNavigation";
import { Avatar } from "../profile/Avatar";
import { AccountSettings } from "../profile/AccountDialog";
import { UploadQueue } from "./UploadQueue";
import { Backdrop } from "../Artwork";
import {
  groups,
  sorts,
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

import React, { useEffect, useMemo, useState } from "react";
import {
  BackHandler,
  StyleSheet,
  useWindowDimensions,
  FlatList,
  Image as NativeImage,
  Pressable,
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
  ChevronLeft,
  Bell,
  Check,
  Ellipsis,
  File,
  FileText,
  Folder,
  LayoutGrid,
  House,
  Users,
  Image as ImageIcon,
  Clock,
  Share2,
  Music,
  Plus,
  Play,
  Search,
  ListFilter,
  UserRound,
  Video,
  X,
} from "lucide-react-native";
import {
  Action,
  brand,
  fonts,
  Label,
  layout,
  report,
  Sheet,
  useColors,
} from "../ui";
import { Entry, formatSize } from "./model";
import { Home, AddMode } from "./Home";
import { imageAspect, sky, picture } from "./media";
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
const tabs = {
  Home: House,
  Files: Folder,
  Photos: ImageIcon,
  Shared: Users,
  Profile: UserRound,
};

export function Workspace({ route, navigation }: Props<"Workspace">) {
  const { tab, folder, queue, account } = route.params;
  const c = useColors(),
    photo = tab === "Photos",
    insets = useSafeAreaInsets(),
    mode = useWorkspace((s) =>
      photo
        ? (s.photoMode ?? "Compact list")
        : (s.fileMode ?? (s.grid ? "Medium grid" : "Detailed list")),
    );
  const [group, setGroup] = useState<(typeof groups)[number]>("Month");
  const [panel, show] = useState<"view" | "sort" | "filters" | "group" | null>(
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
  const avatar = useWorkspace((s) => s.avatar);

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
  const [history, setHistory] = useState<string[]>([]);
  const recent = useLibraryPage(
    { scope: "recent", ordering: "Accessed" },
    tab === "Home",
  );
  const favorites = useLibraryPage({ scope: "favorites" }, tab === "Home");
  const albums = useLibraryPage(
    { scope: "all", category: "folder", ordering: "Name" },
    photo && collection === "Albums",
  );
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
                      ? "photos"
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
      ordering: photo || tab === "Home" ? "Created" : sort,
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
    tab !== "Profile",
  );
  const path = usePath(folder);
  const listing =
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
        : page.entries;
  const utility = (page: Props<"Utility">["route"]["params"]["page"]) =>
    page === "Profile"
      ? navigation.push("Workspace", { tab: "Profile", account: true })
      : page === "Transfers"
        ? navigation.push("Workspace", { tab, queue: true })
        : navigation.navigate("Utility", { page });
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
      useWorkspace.setState({ preview: f });
      if (f.shared !== "with")
        workspace.tag(f.id, { accessed: Date.now() }).catch(report);
      navigation.navigate("Preview", { id: f.id });
    }
  }
  const compact = mode === "Compact list",
    mini = photo && compact,
    masonry = mode === "Masonry";
  const { width } = useWindowDimensions();
  const columns = mini
    ? Math.max(1, Math.floor((Math.min(width, 800) - 44) / 40))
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
    let previous = "",
      row: (typeof result)[number] | undefined;
    for (const f of listing) {
      const label = photo
        ? new Date(f.created ?? f.modified).toLocaleDateString(
            "en-US",
            group === "Year"
              ? { year: "numeric" }
              : group === "Month"
                ? { month: "long", year: "numeric" }
                : { month: "long", day: "numeric", year: "numeric" },
          )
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
  }, [listing, photo, group, masonry, columns]);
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
                  title="My files"
                  onPress={() => navigation.push("Workspace", { tab: "Files" })}
                />
                {path.slice(0, -1).map((p) => (
                  <Tool
                    key={p.id}
                    title={p.name}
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
          {tab === "Favorites" && (
            <Action
              title="Search files"
              icon={search ? X : Search}
              small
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
            <View style={layout.row}>
              {history.map((q) => (
                <Action key={q} title={q} onPress={() => setQuery(q)} />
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
                  active={collection === t}
                  title={t}
                  onPress={() => setCollection(t)}
                />
              ))}
            </ScrollView>
          )}
          {tab === "Photos" && collection === "Albums" && (
            <ScrollView horizontal contentContainerStyle={{ gap: 4 }}>
              {[null, ...albums.entries.map((f) => f.id)].map((id) => (
                <Action
                  key={id ?? "root"}
                  primary={id === album}
                  title={
                    albums.entries.find((f) => f.id === id)?.name ?? "All files"
                  }
                  onPress={() => setAlbum(id)}
                />
              ))}
              <PageNavigation page={albums} />
            </ScrollView>
          )}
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
                <Pressable
                  key={t}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: t === shareTab }}
                  style={{
                    flex: 1,
                    minHeight: 44,
                    justifyContent: "center",
                    borderRadius: 9,
                    backgroundColor: t === shareTab ? c.card : "transparent",
                  }}
                  onPress={() => setShareTab(t)}
                >
                  <Label center strong={t === shareTab} size={12}>
                    {t}
                  </Label>
                </Pressable>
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
                <Tool
                  title={group}
                  icon={Clock}
                  onPress={() => show("group")}
                />
              ) : (
                <>
                  {tab === "Files" && (
                    <Tool
                      title={count ? "Filter (" + count + ")" : "Filter"}
                      icon={ListFilter}
                      onPress={() => show("filters")}
                    />
                  )}
                  <Tool title={sort} onPress={() => show("sort")} />
                </>
              )}
              <View style={{ flex: 1 }} />
              <Tool title="Select" link onPress={() => setSelecting(true)} />
            </View>
          ) : null}
        </>
      </View>
    );
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }}>
      <Backdrop />
      {choosing ? (
        <View
          style={[
            layout.row,
            {
              gap: 0,
              marginHorizontal: 22,
              minHeight: 48,
              borderBottomWidth: 1,
              borderColor: c.line,
            },
          ]}
        >
          <Tool
            title="Select all"
            onPress={() =>
              page
                .selectAll()
                .then((items) => {
                  setBulk(items);
                  setIds(items.map((f) => f.id));
                })
                .catch(report)
            }
          />
          <Tool
            title="Select page"
            onPress={() => setIds(listing.map((f) => f.id))}
          />
          <Action plain title="Exit selection" small icon={X} onPress={clear} />
          <View style={{ flex: 1 }}>
            <Label strong size={15}>
              {ids.length ? ids.length + " selected" : "Select items"}
            </Label>
          </View>
          {!!ids.length && (
            <>
              {ids.length === 1 && (
                <Action
                  plain
                  small
                  title="Share"
                  icon={Share2}
                  onPress={() => setSheet("share")}
                />
              )}
              <Action
                plain
                small
                title="Move"
                icon={Folder}
                onPress={() => setSheet("move")}
              />
              <Action
                plain
                small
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
            { paddingHorizontal: 22, paddingBottom: 8, minHeight: 56, gap: 6 },
          ]}
        >
          {folder || queue || account ? (
            <Action
              small
              plain
              title="Back"
              icon={ChevronLeft}
              onPress={() => navigation.goBack()}
            />
          ) : (
            <BrandMark size={37} />
          )}
          <View style={{ flex: 1 }}>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              style={{
                fontFamily: fonts.heading,
                fontSize: queue || account ? 16 : 21,
                letterSpacing: -1.2,
                color: c.ink,
              }}
            >
              {brand}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Notifications"
            style={{
              width: 44,
              height: 44,
              alignItems: "center",
              justifyContent: "center",
            }}
            onPress={() => utility("Notifications")}
          >
            <Bell color={c.ink} size={19} strokeWidth={1.8} />
          </Pressable>
          {tab === "Home" && !queue && (
            <Pressable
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
              <Avatar name={name} uri={avatar} />
            </Pressable>
          )}
        </View>
      )}
      {account ? (
        <AccountSettings />
      ) : queue ? (
        <UploadQueue open={open} />
      ) : tab === "Profile" ? (
        <Account go={utility} />
      ) : (
        <FlatList
          key={mode + group}
          data={rows}
          refreshing={page.busy}
          onRefresh={page.refresh}
          ListFooterComponent={<PageNavigation page={page} />}
          keyExtractor={(r) => r.items[0].id}
          ListHeaderComponent={header}
          contentContainerStyle={{
            paddingHorizontal: 22,
            paddingTop: choosing ? 20 : 12,
            paddingBottom: 90,
            width: "100%",
            maxWidth: 800,
            alignSelf: "center",
          }}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={
            page.busy ? (
              <Label muted>Loading files…</Label>
            ) : page.error || tab === "Home" ? null : (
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
                const video = f.kind === "video";
                return (
                  <Pressable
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
                      width: 40,
                      height: 40,
                      backgroundColor: c.line,
                      overflow: "hidden",
                    }}
                  >
                    {f.owner && !f.uri ? (
                      <Icon color={c.accent} size={28} />
                    ) : (
                      (!video || !f.uri) && (
                        <NativeImage
                          source={video ? sky : picture(f)}
                          style={{ width: 40, height: 40 }}
                        />
                      )
                    )}
                    <View
                      pointerEvents="none"
                      style={{
                        position: "absolute",
                        left: 0,
                        right: 0,
                        top: 0,
                        bottom: 0,
                        borderRightWidth: StyleSheet.hairlineWidth,
                        borderBottomWidth: StyleSheet.hairlineWidth,
                        borderColor: "#fff",
                      }}
                    />
                    {(video || selected) && (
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
                  </Pressable>
                );
              }
              const visual =
                image && (!f.owner || f.uri) ? (
                  <NativeImage
                    source={picture(f)}
                    resizeMode={useGrid ? "cover" : "contain"}
                    style={{
                      width: "100%",
                      height: "100%",
                      backgroundColor: useGrid
                        ? c.tint
                        : selected
                          ? c.tint
                          : c.card,
                    }}
                  />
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
                <Pressable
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
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={"Actions for " + f.name}
                          onPress={() => {
                            setIds([f.id]);
                            setSheet("actions");
                          }}
                          style={{
                            width: columns > 2 ? 28 : 40,
                            marginRight: useGrid ? 0 : -8,
                            height: 44,
                            alignItems: "center",
                            justifyContent: "center",
                          }}
                        >
                          <Ellipsis color={c.ink} size={19} />
                        </Pressable>
                      )}
                    </View>
                  )}
                </Pressable>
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
                      style={mini ? { width: 40 } : { flex: 1, gap }}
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
            small
            title="Add files or folders"
            icon={Plus}
            onPress={() => setSheet("add")}
          />
        </View>
      )}
      <View
        style={{
          flexDirection: "row",
          borderTopWidth: 1,
          paddingHorizontal: 4,
          paddingTop: 5,
          paddingBottom: 1,
          borderColor: c.line,
          backgroundColor: c.card,
        }}
      >
        {(Object.keys(tabs) as (keyof typeof tabs)[]).map((t) => {
          const Icon = tabs[t];
          return (
            <Pressable
              key={t}
              accessibilityRole="tab"
              accessibilityState={{ selected: tab === t }}
              onPress={() => {
                clear();
                setQuery("");
                setSearch(false);
                update(empty);
                navigation.reset({
                  index: 0,
                  routes: [{ name: "Workspace", params: { tab: t } }],
                });
              }}
              style={{
                flex: 1,
                minHeight: 48,
                justifyContent: "center",
                borderRadius: 12,
                backgroundColor: tab === t ? c.tint : "transparent",
                gap: 3,
                alignItems: "center",
              }}
            >
              <Icon
                size={20}
                strokeWidth={tab === t ? 2.5 : 1.7}
                color={tab === t ? c.accent : c.muted}
              />
              <Text
                style={{
                  fontSize: 11,
                  color: tab === t ? c.accent : c.muted,
                  fontFamily: fonts.medium,
                }}
              >
                {t}
              </Text>
            </Pressable>
          );
        })}
      </View>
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
      {panel && panel !== "filters" && (
        <Sheet
          dense
          title={
            panel === "view"
              ? photo
                ? "Photo layout"
                : "File layout"
              : panel === "sort"
                ? "Sort files"
                : "Group photos"
          }
          close={() => show(null)}
        >
          <Options
            items={panel === "view" ? modes : panel === "sort" ? sorts : groups}
            selected={panel === "view" ? mode : panel === "sort" ? sort : group}
            photo={photo}
            choose={(v) => {
              if (panel === "sort") setSort(v as typeof sort);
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
