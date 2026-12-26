import { formatDate } from "../dates";
import {useReducedMotion} from "../useMotionPreference";
import { SwipeFileCard } from "./SwipeFileCard";
import React, { useState } from "react";
import { Animated,Platform,View } from "react-native";
import { Ellipsis, Heart, Square, SquareCheck, ChevronRight, Eye, Pencil, Layers } from "lucide-react-native";
import { toggleFavorites, useFavoriteState } from "./favoriteSelection";
import { Action, ButtonSurface, Label, layout, report, useColors } from "../ui";
import { FileCard } from "./FileCard";
import { FileViewers, type ViewStatus } from "./FileViewers";
import { FilePreview } from "./FilePreview";
import type { Entry } from "./model";

function SharingStatus({ file }: { file: Entry }) {
  const c = useColors();
  const access = file.shareAccess;
  if (!access) return <Label muted size={12} lines={1}>{file.sharingSummary || "Sharing details"}</Label>;
  const received = file.shared === "with";
  const count = access.recipients;
  const role = access.permission === "editor" ? "Editor" : access.permission === "mixed" ? "Mixed access" : "Viewer";
  const Icon = role === "Editor" ? Pencil : role === "Viewer" ? Eye : Layers;
  const expiry = access.expires && new Date(access.expires);
  const context = received ? (access.inherited ? "Via folder" : "Shared directly")
    : count + (count === 1 ? " person" : " people");
  return (
    <View style={{ gap: 4 }}>
      <View style={[layout.row, { gap: 5, flexWrap: "wrap" }]}>
        <View style={[layout.row, { gap: 4, borderRadius: 8, paddingHorizontal: 7, paddingVertical: 3, backgroundColor: c.tint }]}>
          <Icon size={12} color={c.accent} />
          <Label size={11} strong>{role}</Label>
        </View>
        <Label size={11} muted>{context}</Label>
      </View>
      {!!expiry && <Label size={11} muted>{(received ? "Expires " : "Last expiry ") + formatDate(expiry)}</Label>}
    </View>
  );
}

export function LibraryFileCard({ file, choosing = false, selected = false, open, select, actions, notify, sharing, quickAction, viewers, shareBadge }: {
  shareBadge?: string;
  viewers?: ViewStatus;
  file: Entry;
  choosing?: boolean;
  selected?: boolean;
  open: () => void;
  select?: () => void;
  actions: () => void;
  notify?: (message: string) => void;
  sharing?: () => void;
  quickAction?: React.ReactElement;
}) {
  const c = useColors();
  const [busy, setBusy] = useState(false);
  const starred = useFavoriteState(file);
  const [scale]=useState(()=>new Animated.Value(1));
  const reduce=useReducedMotion();
  const Check = selected ? SquareCheck : Square;

  function toggleFavorite() {
    if (busy) return;
    if(!reduce){
      scale.setValue(0.8);
      Animated.spring(scale,{toValue:1,speed:24,bounciness:16,useNativeDriver:Platform.OS!=="web"}).start();
    }
    setBusy(true);
    toggleFavorites([file])

      .catch(report)
      .finally(() => setBusy(false));
  }

  return (
    <SwipeFileCard actions={actions} select={select} disabled={choosing || busy}>
      <FileCard selected={choosing && selected} stacked>
        <View style={[layout.row, { gap: 0 }]}>
        <ButtonSurface accessibilityRole="button" accessibilityState={{ selected: choosing && selected }}
          onPress={open} onLongPress={select}
          style={[layout.row, { flex: 1, paddingVertical: 14, paddingLeft: 12, paddingRight: 6, gap: 10 }]}>
          <FilePreview file={file}>
            {!!shareBadge && <Label muted size={11} lines={2}>{shareBadge}</Label>}
            {sharing ? (choosing || quickAction) && <SharingStatus file={file} /> : !!file.sharingSummary && <Label muted size={11} lines={1}>{file.sharingSummary}</Label>}
          </FilePreview>
          {viewers && !choosing && <FileViewers status={viewers} />}
          {choosing && <Check size={21} color={selected ? c.accent : c.muted} />}
        </ButtonSurface>
        {!choosing && <>
          {quickAction ?? (!sharing &&
          <ButtonSurface accessibilityRole="button"
            accessibilityLabel={starred ? "Remove " + file.name + " from favorites" : "Add " + file.name + " to favorites"}
            accessibilityState={{ selected: starred, disabled: busy }}
            disabled={busy} onPress={toggleFavorite} style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
            <Animated.View style={{transform:[{scale}]}}><Heart size={19} color={starred ? c.danger : c.muted} fill={starred ? c.danger : "none"} /></Animated.View>
          </ButtonSurface>)}
          <Action plain iconOnly icon={Ellipsis} title={"Actions for " + file.name} onPress={actions} />
        </>}
        </View>
        {sharing && !choosing && !quickAction && (
          <ButtonSurface accessibilityRole="button" onPress={sharing}
            accessibilityLabel={(file.shared === "with" ? "Sharing details for " : "Manage access to ") + file.name}
            style={[layout.row, { marginLeft: 14, marginRight: 8, borderTopWidth: 1, borderColor: c.line,
              minHeight: 44, paddingVertical: 8, gap: 6 }]}>
            <View style={{ flex: 1 }}><SharingStatus file={file} /></View>
            <Label strong size={12}>{file.shared === "with" ? "Details" : "Manage access"}</Label>
            <ChevronRight size={15} color={c.muted} />
          </ButtonSurface>
        )}
      </FileCard>
    </SwipeFileCard>
  );
}
