import React, { useState } from "react";
import { View } from "react-native";
import { GalleryHorizontal, Images, Play } from "lucide-react-native";
import { launchImageLibraryAsync } from "expo-image-picker";
import { makeEntry, type Entry } from "../library/model";
import { Action, Label, MenuItem, report, Sheet } from "../ui";

export function SwipePreview({ open }: { open: (files: Entry[]) => void }) {
  const [visible, show] = useState(false);
  function preview(files: Entry[]) {
    show(false);
    open(files.map(file => ({ ...file, previewOnly: true })));
  }
  async function choose() {
    const result = await launchImageLibraryAsync({
      mediaTypes: ["images", "videos"], allowsMultipleSelection: true, selectionLimit: 12, quality: 1,
    });
    if (result.canceled || !result.assets.length) return;
    preview(result.assets.map(asset => ({
      ...makeEntry(asset.fileName ?? "Device media", asset.type === "video" ? "video" : "image", null),
      uri: asset.uri, size: asset.fileSize ?? 0, mime: asset.mimeType,
    })));
  }
  return <>
    <Action small outline title="Swipe preview" icon={GalleryHorizontal} onPress={() => show(true)} />
    {visible && <Sheet dense title="Swipe preview" close={() => show(false)}>
      <View style={{ padding: 10 }}>
        <Label muted size={14}>Expo Go can preview local media. Choose at least two items to swipe between them. Nothing is uploaded.</Label>
      </View>
      <MenuItem icon={Play} title="Try sample photos and video" onPress={() => preview(
        ["alpine", "sky", "motion", "dunes", "coast"].map(sourceId => ({
          ...makeEntry(sourceId, sourceId === "motion" ? "video" : "image", null), sourceId,
        })),
      )} />
      <MenuItem icon={Images} title="Choose from device" onPress={() => choose().catch(report)} />
    </Sheet>}
  </>;
}
