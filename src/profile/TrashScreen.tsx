import React, { useState } from "react";
import { ActivityIndicator, FlatList, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { ArchiveRestore, ChevronRight, ListChecks, Square, SquareCheck, Trash2, X } from "lucide-react-native";
import { browseRows, mediaColumns } from "../library/browseLayouts";
import { MediaRow } from "../library/MediaRow";
import { usePageScroll } from "../library/usePageScroll";
import { PageNavigation } from "../library/PageNavigation";
import type { Entry } from "../library/model";
import type { Props } from "../routes";
import { emptyTrash, manage, useLibraryPage } from "../services/library";
import { Action, ButtonSurface, confirm, fonts, Label, layout, MenuItem, report, Sheet, useColors } from "../ui";
import { ProfilePageFrame } from "./ProfilePage";

function trashDetail(item: Entry) {
  if (item.deletionPending) return "Deletion queued";
  if (item.trashedAt !== undefined && Number.isFinite(item.trashedAt))
    return "Deletes " + new Date(item.trashedAt + 30 * 86400000).toLocaleDateString();
}

export function TrashScreen({ navigation }: Pick<Props<"Utility">, "navigation">) {
  const c = useColors();
  const library = useLibraryPage({ scope: "trash", ordering: "Created" }, true, true);
  const scrollProps = usePageScroll(library.more);
  const columns = mediaColumns(useWindowDimensions().width);
  const rows = browseRows(library.entries, columns);
  const [actionItem, setActionItem] = useState<Entry | null>(null);
  const [selected, setSelected] = useState<Entry[]>([]);
  const selecting = selected.length > 0;

  const toggle = (item: Entry) => {
    setSelected((items) => items.some(({ id }) => id === item.id)
      ? items.filter(({ id }) => id !== item.id)
      : [...items, item]);
  };

  const change = (type: "restore" | "purge", items: Entry[]) => {
    manage({ type, ids: items.map(({ id }) => id) }, items)
      .then(() => setSelected([]))
      .catch(report);
  };

  const purge = (items: Entry[]) => {
    confirm("Remove from Trash?", "Only an administrator can recover these items after removal. The original 30-day deadline stays the same.", () => {
      setActionItem(null);
      change("purge", items);
    });
  };

  return (
    <ProfilePageFrame navigation={navigation} compact>
      <FlatList
        style={styles.list}
        contentContainerStyle={styles.content}
        data={rows}
        keyExtractor={row => row.items[0].id}
        {...scrollProps}
        refreshing={library.refreshing || library.busy}
        onRefresh={library.refresh}
        ListHeaderComponent={
          <View>
            <Label size={28} strong>Trash</Label>
            <View style={styles.intro}>
              <Label size={14} muted>Items are permanently deleted 30 days after moving to Trash. They count toward your storage until then.</Label>
            </View>
            {selecting ? (
              <View style={styles.selection}>
                <Label size={13} strong>{selected.length} selected</Label>
                <View style={styles.selectionActions}>
                  <Action small plain icon={ListChecks} title="Select all" onPress={() =>
                    library.selectAll().then((items) => setSelected(items.filter((item) => !item.deletionPending))).catch(report)
                  } />
                  <Action small plain icon={ListChecks} title={library.entries.length > 500 ? "Select first 500" : "Select loaded"} disabled={!library.entries.some((item) => !item.deletionPending)}
                    onPress={() => setSelected(library.entries.filter((item) => !item.deletionPending).slice(0, 500))} />
                  <Action small plain icon={ArchiveRestore} title="Restore selected" onPress={() => change("restore", selected)} />
                  <Action small plain danger icon={Trash2} title="Delete selected" onPress={() => purge(selected)} />
                  <Action small plain icon={X} title="Clear selection" onPress={() => setSelected([])} />
                </View>
              </View>
            ) : library.entries.length > 0 && (
              <ButtonSurface style={styles.emptyLink} hitSlop={{ top: 10, bottom: 2 }} onPress={() => confirm(
                "Empty trash?",
                "All items will disappear from Trash. Only an administrator can recover them before their original deletion dates.",
                () => emptyTrash().catch(report),
              )}>
                <Text style={[styles.linkText, { color: c.accent }]}>Empty trash</Text>
              </ButtonSurface>
            )}
          </View>
        }
        ListEmptyComponent={!library.busy && !library.error ? (
          <View style={[styles.empty, { backgroundColor: c.card, borderColor: c.line }]}>
            <Trash2 size={26} color={c.accent} />
            <Label strong>Trash is empty</Label>
            <Label size={13} muted center>Deleted items will appear here.</Label>
          </View>
        ) : undefined}
        ListFooterComponent={library.loadingMore ? <ActivityIndicator color={c.accent} /> : <PageNavigation page={library} />}
        renderItem={({ item: row, index }) => {
          if (row.media) return (
            <View style={{ paddingVertical: 5 }}>
              <MediaRow items={row.items} columns={columns} longPress={toggle}
                selected={file => selected.some(item => item.id === file.id)}
                open={file => selecting ? toggle(file) : setActionItem(file)}
                caption={file => (
                  <View>
                    <Label size={12} strong lines={1}>{file.name}</Label>
                    <Label size={11} muted>{trashDetail(file)}</Label>
                  </View>
                )} />
            </View>
          );
          const item = row.items[0];
          const first = index === 0 || rows[index - 1].media;
          const last = index === rows.length - 1 || rows[index + 1].media;
          const checked = selected.some(({ id }) => id === item.id);
          const TrailingIcon = selecting ? (checked ? SquareCheck : Square) : ChevronRight;
          const detail = trashDetail(item);

          return (
            <ButtonSurface
              accessibilityState={{ disabled: item.deletionPending, selected: selecting ? checked : undefined }}
              disabled={item.deletionPending}
              onPress={() => selecting ? toggle(item) : setActionItem(item)}
              onLongPress={() => toggle(item)}
              style={[
                styles.row,
                first && styles.firstRow,
                last && styles.lastRow,
                { backgroundColor: checked ? c.tint : c.card, borderColor: c.line },
              ]}
            >
              <View style={[styles.tile, { backgroundColor: c.tint }]}>
                <Trash2 size={16} color={c.accent} strokeWidth={1.8} />
              </View>
              <View style={styles.rowText}>
                <Label size={13} strong lines={1}>{item.name}</Label>
                {detail && <Label size={11} muted>{detail}</Label>}
              </View>
              {!item.deletionPending && <TrailingIcon size={17} color={selecting ? c.accent : c.ink} strokeWidth={1.7} />}
            </ButtonSurface>
          );
        }}
      />
      {actionItem && (
        <Sheet dense title={actionItem.name} close={() => setActionItem(null)}>
          <MenuItem icon={ArchiveRestore} title="Restore" onPress={() => {
            setActionItem(null);
            change("restore", [actionItem]);
          }} />
          <MenuItem icon={SquareCheck} title="Select for bulk action" onPress={() => {
            setActionItem(null);
            toggle(actionItem);
          }} />
          <MenuItem icon={Trash2} title="Remove from Trash" danger onPress={() => purge([actionItem])} />
        </Sheet>
      )}
    </ProfilePageFrame>
  );
}

const styles = StyleSheet.create({
  list: { flex: 1 },
  content: { width: "100%", maxWidth: 800, alignSelf: "center", paddingHorizontal: 18, paddingTop: 12, paddingBottom: 12 },
  intro: { marginTop: 10, marginBottom: 12 },
  emptyLink: { alignSelf: "flex-start", minHeight: 34, justifyContent: "center" },
  linkText: { fontFamily: fonts.bold, fontSize: 11, includeFontPadding: false },
  selection: { gap: 4, marginBottom: 8 },
  selectionActions: { ...layout.row, flexWrap: "wrap", gap: 4 },
  empty: { alignItems: "center", gap: 8, padding: 24, borderWidth: 1, borderRadius: 14 },
  row: { ...layout.row, gap: 8, paddingHorizontal: 9, paddingVertical: 7, borderWidth: 1, borderBottomWidth: 0 },
  firstRow: { borderTopLeftRadius: 12, borderTopRightRadius: 12 },
  lastRow: { borderBottomLeftRadius: 12, borderBottomRightRadius: 12, borderBottomWidth: 1 },
  tile: { width: 49, height: 49, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  rowText: { flex: 1, minWidth: 0, gap: 2 },
});
