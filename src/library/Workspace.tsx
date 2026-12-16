import { GalleryThumbnail, localWorkspace } from "../media/GalleryThumbnail";
import React, { useEffect, useMemo, useState } from "react";
import {
  BackHandler,
  FlatList,
  Pressable,
  ScrollView,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  ArrowLeft,
  Bell,
  Check,
  Ellipsis,
  File,
  FileText,
  Folder,
  Grid2X2,
  House,
  Users,
  Image as ImageIcon,
  List,
  Music,
  Plus,
  Search,
  SlidersHorizontal,
  UserRound,
  Video,
  X,
} from "lucide-react-native";
import {
  Action,
  brand,
  Field,
  Label,
  layout,
  report,
  Row,
  Sheet,
  useColors,
} from "../ui";
import { activeFiles, Entry, formatSize, Kind } from "./model";
import { Home, AddMode } from "./Home";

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
const sorts = ["Name", "Newest", "Largest"] as const;
export function Workspace({ route, navigation }: Props<"Workspace">) {
  const { tab, folder } = route.params;
  const c = useColors(),
    files = useWorkspace((s) => s.files),
    grid = useWorkspace((s) => s.grid);
  const live = useMemo(() => activeFiles(files), [files]);
  const [query, setQuery] = useState(""),
    [search, setSearch] = useState(!!route.params.search),
    [sort, setSort] = useState<(typeof sorts)[number]>("Name"),
    [filter, setFilter] = useState<Kind | "All">(
      route.params.category ?? "All",
    ),
    [ids, setIds] = useState<string[]>([]),
    [sheet, setSheet] = useState<AddMode | "actions" | "filters" | null>(null);
  const [collection, setCollection] = useState("All photos"),
    [shareTab, setShareTab] = useState("With me"),
    [album, setAlbum] = useState<string | null>(null),
    [thumbEdge, setThumbEdge] = useState<128 | 256 | 512>(256),
    [range, setRange] = useState(0),
    [selecting, setSelecting] = useState(false);
  function clear() {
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
  const listing = useMemo(() => {
    const filtered = live
      .filter((f) =>
        tab === "Home"
          ? false
          : tab === "Photos"
            ? ["image", "video"].includes(f.kind) &&
              (collection !== "Favorites" || f.favorite) &&
              (collection !== "All photos" || f.kind === "image") &&
              (collection !== "Recent" || !!f.accessed) &&
              (collection !== "Videos" || f.kind === "video") &&
              (collection !== "Screenshots" || /screenshot/i.test(f.name)) &&
              (collection !== "Albums" || f.parent === album)
            : tab === "Shared"
              ? f.shared === (shareTab === "With me" ? "with" : "by")
              : tab === "Favorites"
                ? f.favorite
                : route.params.search || route.params.category
                  ? true
                  : f.parent === (folder ?? null),
      )
      .filter(
        (f) =>
          f.name.toLowerCase().includes(query.trim().toLowerCase()) &&
          (filter === "All" || f.kind === filter) &&
          (!range || Date.now() - f.modified <= range * 86400000),
      );
    filtered.sort((a, b) =>
      tab === "Photos" && collection === "Recent"
        ? (b.accessed ?? 0) - (a.accessed ?? 0)
        : tab === "Home" ||
            (tab === "Photos" && collection === "Recent") ||
            sort === "Newest"
          ? b.modified - a.modified
          : sort === "Largest"
            ? b.size - a.size
            : Number(b.kind === "folder") - Number(a.kind === "folder") ||
              a.name.localeCompare(b.name),
    );
    return tab === "Home" ? filtered.slice(0, 5) : filtered;
  }, [
    live,
    tab,
    folder,
    query,
    sort,
    filter,
    route.params.category,
    route.params.search,
    range,
    collection,
    shareTab,
    album,
  ]);
  const utility = (page: Props<"Utility">["route"]["params"]["page"]) =>
    navigation.navigate("Utility", { page });
  function toggle(id: string) {
    setIds((current) =>
      current.includes(id) ? current.filter((x) => x !== id) : [...current, id],
    );
  }
  function open(f: Entry) {
    if (ids.length || selecting) toggle(f.id);
    else if (f.kind === "folder")
      navigation.push("Workspace", { tab: "Files", folder: f.id });
    else {
      workspace.tag(f.id, { accessed: Date.now() }).catch(report);
      navigation.navigate("Preview", { id: f.id });
    }
  }
  const useGrid = tab !== "Home" && grid;
  const columns = useGrid
    ? tab === "Photos"
      ? thumbEdge === 128
        ? 3
        : thumbEdge === 256
          ? 2
          : 1
      : 2
    : 1;
  const title =
    tab === "Home"
      ? "Your workspace"
      : tab === "Files"
        ? (live.find((f) => f.id === folder)?.name ??
          (route.params.search ? "Search" : "All files"))
        : tab;
  const header =
    tab === "Home" ? (
      <Home
        files={live}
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
      <View style={{ gap: 12, paddingBottom: 12 }}>
        <View style={layout.row}>
          <View style={{ flex: 1 }}>
            <Label size={28} strong>
              {title}
            </Label>
          </View>
          <Action
            title="Search files"
            icon={search ? X : Search}
            small
            onPress={() => {
              setSearch(!search);
              setQuery("");
            }}
          />
        </View>
        <>
          {(tab === "Files" || search) && (
            <Field
              hint={
                route.params.search
                  ? "Search files and folders"
                  : "Search this folder"
              }
              value={query}
              onChangeText={setQuery}
            />
          )}
          {route.params.search && !query && (
            <View style={layout.row}>
              {["Alpine", "Brand", "Studio"].map((q) => (
                <Action key={q} title={q} onPress={() => setQuery(q)} />
              ))}
            </View>
          )}
          {tab === "Photos" && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 6 }}
            >
              {[
                "All photos",
                "Albums",
                "Recent",
                "Screenshots",
                "Videos",
                "Favorites",
              ].map((t) => (
                <Action
                  key={t}
                  primary={collection === t}
                  title={t}
                  onPress={() => setCollection(t)}
                />
              ))}
            </ScrollView>
          )}
          {tab === "Photos" && collection === "Albums" && (
            <ScrollView horizontal contentContainerStyle={{ gap: 6 }}>
              {[
                null,
                ...new Set(
                  live
                    .filter((f) => f.kind === "image" || f.kind === "video")
                    .map((f) => f.parent)
                    .filter((v): v is string => !!v),
                ),
              ].map((id) => (
                <Action
                  key={id ?? "root"}
                  primary={id === album}
                  title={live.find((f) => f.id === id)?.name ?? "All files"}
                  onPress={() => setAlbum(id)}
                />
              ))}
            </ScrollView>
          )}
          {tab === "Shared" && (
            <View style={layout.row}>
              {["With me", "By me"].map((t) => (
                <Action
                  key={t}
                  title={t}
                  primary={shareTab === t}
                  onPress={() => setShareTab(t)}
                />
              ))}
            </View>
          )}
          <View style={[layout.row, { flexWrap: "wrap" }]}>
            <Action
              title={selecting ? "Done" : "Select"}
              onPress={() => {
                setSelecting(!selecting);
                setIds([]);
              }}
            />
            <Action
              title={sort + (filter === "All" ? "" : " · " + filter)}
              icon={SlidersHorizontal}
              onPress={() => setSheet("filters")}
            />
            <Action
              small
              title={grid ? "List view" : "Grid view"}
              icon={grid ? List : Grid2X2}
              onPress={() =>
                workspace.preferences({ grid: !grid }).catch(report)
              }
            />
          </View>
        </>
        {!!ids.length && (
          <View style={layout.row}>
            <Action title="Cancel selection" small icon={X} onPress={clear} />
            <Label strong>{ids.length} selected</Label>
            <Action title="Actions" onPress={() => setSheet("actions")} />
          </View>
        )}
      </View>
    );
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={[layout.row, { paddingHorizontal: 20, paddingVertical: 8 }]}>
        {folder ? (
          <Action
            small
            title="Back"
            icon={ArrowLeft}
            onPress={() => navigation.goBack()}
          />
        ) : (
          <BrandMark />
        )}
        <View style={{ flex: 1 }}>
          <Label strong>{brand}</Label>
        </View>
        <Action
          small
          icon={Bell}
          title="Notifications"
          onPress={() => utility("Notifications")}
        />
        {tab === "Home" && (
          <Action
            small
            title="Open profile"
            icon={UserRound}
            onPress={() => navigation.navigate("Workspace", { tab: "Profile" })}
          />
        )}
      </View>
      {tab === "Profile" ? (
        <Account go={utility} />
      ) : (
        <FlatList
          key={String(useGrid) + columns}
          numColumns={columns}
          data={listing}
          windowSize={5}
          initialNumToRender={12}
          maxToRenderPerBatch={8}
          keyExtractor={(f) => f.id}
          ListHeaderComponent={header}
          contentContainerStyle={{
            padding: 18,
            paddingBottom: 74,
            width: "100%",
            maxWidth: 800,
            alignSelf: "center",
          }}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={
            tab === "Home" ? null : (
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
          renderItem={({ item: f }) => {
            const Icon = kindIcons[f.kind],
              selected = ids.includes(f.id);
            return (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onLongPress={() => toggle(f.id)}
                onPress={() => open(f)}
                style={{
                  flex: 1 / columns,
                  flexDirection: useGrid ? "column" : "row",
                  alignItems: useGrid ? "flex-start" : "center",
                  gap: 10,
                  padding: 12,
                  margin: 3,
                  minHeight: 74,
                  borderRadius: 16,
                  borderWidth: 1,
                  borderColor: selected ? c.accent : c.line,
                  backgroundColor: selected ? c.tint : c.card,
                }}
              >
                {useGrid && f.kind !== "folder" ? (
                  <GalleryThumbnail
                    edge={tab === "Photos" ? thumbEdge : 256}
                    owner={localWorkspace}
                    file={f}
                    icon={<Icon color={c.accent} size={26} />}
                  />
                ) : (
                  <View
                    style={{
                      width: 40,
                      height: 42,
                      borderRadius: 12,
                      alignItems: "center",
                      justifyContent: "center",
                      backgroundColor: c.tint,
                    }}
                  >
                    {selected ? (
                      <Check color={c.accent} />
                    ) : (
                      <Icon size={21} color={c.accent} />
                    )}
                  </View>
                )}
                <View
                  style={{
                    flex: 1,
                    alignSelf: useGrid ? "stretch" : undefined,
                  }}
                >
                  <Label lines={2} strong>
                    {f.name}
                  </Label>
                  <Label lines={1} size={12} muted>
                    {f.kind === "folder" ? "Folder" : formatSize(f.size)} ·{" "}
                    {new Date(f.modified).toLocaleDateString()}
                  </Label>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={"Actions for " + f.name}
                  onPress={() => {
                    setIds([f.id]);
                    setSheet("actions");
                  }}
                  style={{
                    width: 44,
                    height: 44,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Ellipsis color={c.muted} size={19} />
                </Pressable>
              </Pressable>
            );
          }}
        />
      )}
      {tab !== "Profile" && (
        <View style={{ position: "absolute", bottom: 85, right: 20 }}>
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
                setFilter("All");
                navigation.reset({
                  index: 0,
                  routes: [{ name: "Workspace", params: { tab: t } }],
                });
              }}
              style={{
                flex: 1,
                paddingVertical: 9,
                gap: 4,
                alignItems: "center",
              }}
            >
              <Icon size={21} color={tab === t ? c.accent : c.muted} />
              <Text
                style={{
                  fontSize: 12,
                  color: tab === t ? c.accent : c.muted,
                  fontWeight: tab === t ? "700" : "400",
                }}
              >
                {t}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {sheet && sheet !== "filters" && (
        <Controls
          initial={sheet}
          ids={ids}
          parent={folder ?? null}
          close={clear}
          done={clear}
          transfers={() => utility("Transfers")}
        />
      )}
      {sheet === "filters" && (
        <Sheet title="Sort and filter" close={clear}>
          {tab === "Photos" && (
            <>
              <Label strong>Thumbnail size</Label>
              <View style={layout.row}>
                {([128, 256, 512] as const).map((edge, i) => (
                  <Action
                    key={edge}
                    primary={edge === thumbEdge}
                    title={["Small", "Medium", "Large"][i]}
                    onPress={() => {
                      setThumbEdge(edge);
                      clear();
                    }}
                  />
                ))}
              </View>
            </>
          )}
          <Label strong>Sort by</Label>
          {sorts.map((s) => (
            <Row
              title={s}
              key={s}
              icon={s === sort ? Check : SlidersHorizontal}
              onPress={() => {
                setSort(s);
                clear();
              }}
            />
          ))}
          <Label strong>Modified</Label>
          {[0, 7, 30].map((days) => (
            <Row
              key={days}
              title={days ? "Last " + days + " days" : "Any time"}
              icon={range === days ? Check : SlidersHorizontal}
              onPress={() => {
                setRange(days);
                clear();
              }}
            />
          ))}
          <Label strong>File type</Label>
          {(["All", ...Object.keys(kindIcons)] as (Kind | "All")[]).map((k) => (
            <Row
              title={k}
              key={k}
              icon={filter === k ? Check : File}
              onPress={() => {
                setFilter(k);
                clear();
              }}
            />
          ))}
        </Sheet>
      )}
    </SafeAreaView>
  );
}
