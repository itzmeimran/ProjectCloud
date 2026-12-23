import { useWorkspace } from "../services/workspace";
import {AlbumCover} from "./Organize";
import React, { useRef, useState } from "react";
import { ActivityIndicator, FlatList, Modal, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import {
  ArrowDownWideNarrow, Camera, Check, ChevronDown, ChevronLeft, ChevronRight,
  Clock, Columns2, Folder, Grid3X3, Images, LayoutGrid, SlidersHorizontal, Star, Video,
} from "lucide-react-native";
import { useLibraryPage } from "../services/library";
import { Action, ButtonSurface, Label, layout, Sheet, useColors } from "../ui";
import { Choice, groups, photoSorts } from "./Browse";
import type { MediaLayout } from "./browseLayouts";
import type { Entry } from "./model";
import { PageNavigation } from "./PageNavigation";
import { usePageScroll } from "./usePageScroll";

const collections = {
  "All photos": Images, Albums: Folder, Recent: Clock,
  WhatsApp:Images, Downloads:Folder, Camera, Screenshots: Camera, Videos: Video, Favorites: Star,
};
export type Collection = keyof typeof collections;
export type Album = Pick<Entry, "id" | "name">;
type PhotoSort = (typeof photoSorts)[number];
type Group = (typeof groups)[number];

function AlbumOptions({ current, choose, back }: {
  current?: Album;
  choose: (album?: Album) => void;
  back: () => void;
}) {
  const c = useColors();
  const guards = useWorkspace(s=>s.personal.guards);
  const albums = useLibraryPage({ scope: "all", category: "folder", ordering: "Name" }, true, true);
  const scroll = usePageScroll(albums.more);
  return (
    <>
      <ButtonSurface accessibilityLabel="Back to collections" onPress={back} style={[styles.item, { borderBottomWidth: 1, borderColor: c.line }]}>
        <ChevronLeft size={17} color={c.ink} />
        <Label strong size={14}>Albums</Label>
      </ButtonSurface>
      <FlatList
        data={[null, ...albums.entries]}
        keyExtractor={item => item?.id ?? "root"}
        {...scroll}
        renderItem={({ item }) => {
          const active = item?.id === current?.id;
          const locked = item && guards?.includes(item.id);
          return (
            <ButtonSurface accessibilityRole="radio" accessibilityState={{ checked: active }}
              style={[styles.item, { backgroundColor: active ? c.tint : c.card }]}
              onPress={() => choose(item ?? undefined)}>
              {locked ? <Folder size={16} color={c.muted}/> : <AlbumCover folder={item?.id??"root"} fallback={<Folder size={16} color={active ? c.accent : c.muted} />}/>}
              <View style={{ flex: 1 }}><Label size={14} lines={1} strong={active}>{locked ? "Private album · Unlock" : item?.name ?? "All files"}</Label></View>
              {active && <Check size={16} color={c.accent} />}
            </ButtonSurface>
          );
        }}
        ListFooterComponent={albums.busy || albums.loadingMore ? <ActivityIndicator color={c.accent} />
          : albums.error ? <PageNavigation page={albums} /> : undefined}
      />
    </>
  );
}

export function PhotoToolbar({
  collection, album, choose, mode, count, filter, view, sort, group, organize, review,
}: {
  review?: () => void;
  collection: Collection;
  album?: Album;
  choose: (value: Collection, album?: Album) => void;
  mode: MediaLayout;
  count: number;
  filter: () => void;
  view: () => void;
  sort?: PhotoSort;
  group: Group;
  organize: (sort: PhotoSort | undefined, group: Group) => void;
}) {
  const c = useColors();
  const anchor = useRef<React.ComponentRef<typeof View>>(null);
  const { width, height } = useWindowDimensions();
  const [menu, setMenu] = useState<{ left: number; top: number; albums: boolean }>();
  const [sorting, setSorting] = useState(false);
  const Current = collections[collection];
  const LayoutIcon = mode === "Waterfall" ? Columns2 : mode === "Tiles" ? LayoutGrid : Grid3X3;
  const title = collection === "Albums" ? album?.name ?? "All files" : collection;
  const box = { backgroundColor: c.card, borderWidth: 1, borderColor: c.line, borderRadius: 12 };
  const close = () => setMenu(undefined);
  const selectedSort = sort ?? (collection === "Recent" ? "Recently opened" : photoSorts[0]);

  return (
    <View style={styles.toolbar}>
      <View ref={anchor} collapsable={false} style={{ flex: 1 }}>
        <ButtonSurface accessibilityLabel={"Collection, " + title} accessibilityState={{ expanded: !!menu }}
          style={[styles.item, box, { borderColor: menu ? c.accent : c.line }]}
          onPress={() => anchor.current?.measureInWindow((left, y, _width, h) =>
            setMenu({ left, top: y + h + 6, albums: false }))}>
          <Current size={17} color={c.accent} />
          <View style={{ flex: 1 }}><Label size={14} strong lines={1}>{title}</Label></View>
          <ChevronDown size={15} color={c.muted} />
        </ButtonSurface>
      </View>
      <View>
        <Action small outline iconOnly title={count ? "Filter photos (" + count + ")" : "Filter photos"}
          icon={SlidersHorizontal} style={[box, count > 0 && { backgroundColor: c.tint, borderColor: c.accent }]} onPress={filter} />
        {count > 0 && <View pointerEvents="none" style={[styles.dot, { backgroundColor: c.accent }]} />}
      </View>
      <Action small outline iconOnly title={"Sort and group, " + selectedSort} icon={ArrowDownWideNarrow}
        style={[box, (sort || group !== "Month") && { backgroundColor: c.tint }]} onPress={() => setSorting(true)} />
      <Action small outline iconOnly title={"View, " + mode} icon={LayoutIcon} style={box} onPress={view} />

      {menu && (
        <Modal transparent statusBarTranslucent animationType="fade" onRequestClose={close}>
          <ButtonSurface accessibilityLabel="Close collections" style={StyleSheet.absoluteFill} onPress={close} />
          <View style={[styles.menu, box, {
            left: Math.max(8, Math.min(menu.left, width - 254)), width: Math.min(width - 16, 246),
            top: Math.max(8, Math.min(menu.top, height - 208)), maxHeight: Math.min(360, height - Math.min(menu.top, height - 208) - 22),
          }]}>
            {menu.albums ? <AlbumOptions current={album}
              choose={item => { close(); choose("Albums", item); }}
              back={() => setMenu({ ...menu, albums: false })} /> : (
              <ScrollView>
                {review && <Action small plain icon={Images} title="Photo review" onPress={()=>{close();review()}}/>}
                {(Object.keys(collections) as Collection[]).map(name => {
                  const Icon = collections[name];
                  const active = name === collection;
                  return (
                    <ButtonSurface key={name} accessibilityState={{ selected: active }}
                      style={[styles.item, { backgroundColor: active ? c.tint : c.card }]}
                      onPress={() => {
                        if (name === "Albums") setMenu({ ...menu, albums: true });
                        else { close(); choose(name); }
                      }}>
                      <Icon size={17} color={active ? c.accent : c.muted} />
                      <View style={{ flex: 1 }}><Label size={14} strong={active}>{name}</Label></View>
                      {name === "Albums" ? <ChevronRight size={16} color={c.muted} /> : active && <Check size={16} color={c.accent} />}
                    </ButtonSurface>
                  );
                })}
              </ScrollView>
            )}
          </View>
        </Modal>
      )}
      {sorting && <SortOptions recent={collection === "Recent"} sort={selectedSort} group={group}
        close={() => setSorting(false)} apply={organize} />}
    </View>
  );
}

function SortOptions({ recent, sort, group, close, apply }: {
  recent: boolean;
  sort: string;
  group: Group;
  close: () => void;
  apply: (sort: PhotoSort | undefined, group: Group) => void;
}) {
  const [order, setOrder] = useState(sort);
  const [period, setPeriod] = useState(group);
  const options = recent ? ["Recently opened", ...photoSorts] : photoSorts;
  return (
    <Sheet title="Sort and group" dense close={close}>
      <View style={{ gap: 14, paddingTop: 10 }}>
        <Choice title="Sort by" options={options.map(id => ({ id, label: id }))} value={order} change={setOrder} />
        {(order.startsWith("Date taken") || order === "Recently opened") && (
          <Choice title="Group by" options={groups.map(id => ({ id, label: id }))} value={period}
            change={value => setPeriod(value as Group)} />
        )}
        <Action primary icon={Check} title="Apply" onPress={() => {
          apply(order === "Recently opened" ? undefined : order as PhotoSort, period);
          close();
        }} />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  toolbar: { ...layout.row, gap: 8, marginTop: 6 },
  item: { ...layout.row, gap: 9, paddingHorizontal: 12, minHeight: 44, borderRadius: 9 },
  dot: { position: "absolute", top: 7, right: 7, width: 6, height: 6, borderRadius: 3 },
  menu: {
    position: "absolute", padding: 5, elevation: 10, shadowColor: "#101a39",
    shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.16, shadowRadius: 14,
  },
});
