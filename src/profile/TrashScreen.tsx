import { PullReveal } from "../PullReveal";
import { workspace } from "../services/workspace";
import { formatDate } from "../dates";
import { useConfirmation } from "../ConfirmationSheet";
import React, { useState } from "react";
import { ActivityIndicator, TextInput, FlatList, StyleSheet, AppState, View } from "react-native";
import { ArchiveRestore, ListChecks, SquareCheck, Trash2, X } from "lucide-react-native";
import { AnimatedEmptyState } from "../AnimatedEmptyState";
import { TrashFileCard, TrashActions } from "./TrashFileCard";
import { trashRetention } from "./trashRetention";
import { usePageScroll } from "../library/usePageScroll";
import { PageNavigation } from "../library/PageNavigation";
import type { Entry } from "../library/model";
import type { Props } from "../routes";
import { emptyTrash, manage, useLibraryPage } from "../services/library";
import { Action, Label, layout, MenuItem, report, Sheet, useColors } from "../ui";
import { ProfilePageFrame } from "./ProfilePage";

function trashDetail(item: Entry) {
  const { deadline, label } = trashRetention(item, Date.now());
  return deadline === undefined ? label : "Deletion date: " + formatDate(deadline);
}

export function TrashScreen({ navigation }: Pick<Props<"Utility">, "navigation">) {
  const { confirm, confirmation } = useConfirmation();
  const c = useColors();
  const [query,search]=useState("");
  const library = useLibraryPage({ scope: "trash", term:query.trim(), ordering: "Created" }, true, true);
  const scrollProps = usePageScroll(library.more);
  const [now, setNow] = useState(Date.now);
  React.useEffect(() => {
    const update = () => setNow(Date.now());
    const timer = setInterval(update, 60000);
    const listener = AppState.addEventListener("change", update);
    return () => {
      clearInterval(timer);
      listener.remove();
    };
  }, []);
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
      .then(() => { setSelected([]); if (type === "purge") void workspace.load(); })
      .catch(report);
  };

  const purge = (items: Entry[]) => {
    confirm("purge", "Remove from Trash?", "This frees your storage now. Only an administrator can recover these items from central Trash before the original deadline.", () => {
      setActionItem(null);
      change("purge", items);
    });
  };

  return (
    <ProfilePageFrame navigation={navigation}>
      {!selecting&&<TextInput placeholder="Search Trash" accessibilityLabel="Search Trash" placeholderTextColor={c.muted} style={{color:c.ink,padding:12,marginHorizontal:20,backgroundColor:c.card,borderRadius:14}} value={query} onChangeText={search}/>}
      <PullReveal><FlatList
        style={styles.list}
        contentContainerStyle={styles.content}
        data={library.entries}
        keyExtractor={item => item.id}
        {...scrollProps}
        refreshing={library.refreshing || library.busy}
        onRefresh={library.refresh}
        ListHeaderComponent={
          <View>
            <View style={styles.heading}>
              <Label size={28} strong>Trash</Label>
              {!selecting && !query && library.entries.length > 0 && (
                <Action small plain danger icon={Trash2} title="Empty trash" onPress={() => confirm("empty",
                  "Empty trash?",
                  "This frees your storage now. Only an administrator can recover these items from central Trash before their original deletion dates.",
                  () => emptyTrash().then(() => workspace.load()).catch(report),
                )} />
              )}
            </View>
            <Label size={14} muted>Items use storage while in Trash. Clear them to free space now, or wait 30 days for automatic removal.</Label>
            {selecting && (
              <View style={[styles.selection, { backgroundColor: c.tint }]}>
                <View style={styles.heading}>
                  <Label size={13} strong>{selected.length} selected</Label>
                  <TrashActions name="selected items" restore={() => change("restore", selected)} remove={() => purge(selected)} />
                  <Action plain iconOnly icon={X} title="Clear selection" onPress={() => setSelected([])} />
                </View>
                <View style={styles.selectionActions}>
                  <Action small plain icon={ListChecks} title="Select all" onPress={() =>
                    library.selectAll().then((items) => setSelected(items.filter((item) => !item.deletionPending))).catch(report)
                  } />
                  <Action small plain icon={ListChecks} title={library.entries.length > 500 ? "Select first 500" : "Select loaded"} disabled={!library.entries.some((item) => !item.deletionPending)}
                    onPress={() => setSelected(library.entries.filter((item) => !item.deletionPending).slice(0, 500))} />
                </View>
              </View>
            )}
          </View>
        }
        ListHeaderComponentStyle={{ marginBottom: 18 }}
        ListEmptyComponent={library.offline ? <Label muted>Connect to view Trash.</Label> : !library.busy && !library.error ? (
          <AnimatedEmptyState icon={Trash2} title={query?"No matches":"Trash is empty"} detail="Files and folders you delete will appear here." />
        ) : undefined}
        ListFooterComponent={library.loadingMore ? <ActivityIndicator color={c.accent} /> : <PageNavigation page={library} />}
        renderItem={({ item }) => (
          <TrashFileCard
            file={item}
            now={now}
            selecting={selecting}
            checked={selected.some(file => file.id === item.id)}
            toggle={() => toggle(item)}
            open={() => setActionItem(item)}
            restore={() => change("restore", [item])}
            remove={() => purge([item])}
          />
        )}
      /></PullReveal>
      {actionItem && (
        <Sheet dense title={actionItem.name} close={() => setActionItem(null)}>
          <Label muted size={13}>{trashDetail(actionItem)}</Label>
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
      {confirmation}
    </ProfilePageFrame>
  );
}

const styles = StyleSheet.create({
  list: { flex: 1 },
  content: { width: "100%", maxWidth: 800, alignSelf: "center", paddingHorizontal: 18, paddingTop: 12, paddingBottom: 12 },
  heading: { ...layout.row, justifyContent: "space-between", flexWrap: "wrap", gap: 4, minHeight: 44, marginBottom: 4 },
  selection: { marginTop: 14, borderRadius: 16, paddingHorizontal: 12 },
  selectionActions: { ...layout.row, flexWrap: "wrap", gap: 4 },
});
