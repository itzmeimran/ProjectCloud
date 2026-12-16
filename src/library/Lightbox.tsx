import { GalleryThumbnail } from "../media/GalleryThumbnail";
import { ImageStage } from "../media/ImageStage";
import { manage } from "../services/library";
import React, { useEffect, useRef, useState } from "react";
import { View, Pressable, Text, ScrollView, StatusBar } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  X,
  Ellipsis,
  ChevronLeft,
  ChevronRight,
  Download,
  Share2,
  Trash2,
  Heart,
  type LucideIcon,
} from "lucide-react-native";
import { type Entry, formatSize } from "./model";
import { picture } from "./media";
import { workspace, useWorkspace } from "../services/workspace";
import { fonts, confirm, report, layout } from "../ui";
import { Controls } from "./Controls";
import type { Props } from "../routes";
const surface = "#222733";
function Button({
  title,
  icon: Icon,
  press,
  round,
  active,
}: {
  title: string;
  icon: LucideIcon;
  press: () => void;
  round?: boolean;
  active?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      onPress={press}
      style={{
        width: 44,
        height: 44,
        borderRadius: 22,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: round ? surface : "transparent",
      }}
    >
      <Icon
        size={20}
        strokeWidth={1.6}
        color={active ? "#f75265" : "white"}
        fill={active ? "#f75265" : "none"}
      />
    </Pressable>
  );
}
export function Lightbox({
  file,
  photos,
  navigation,
}: {
  file: Entry;
  photos: Entry[];
  navigation: Props<"Preview">["navigation"];
}) {
  const account = useWorkspace((s) => s.mediaAccount);
  const index = photos.findIndex((p) => p.id === file.id);
  const [menu, open] = useState<"actions" | "share" | null>(null),
    [toast, notify] = useState(""),
    [width, measure] = useState(0);
  const strip = useRef<ScrollView>(null);
  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => notify(""), 1800);
      return () => clearTimeout(timer);
    }
  }, [toast]);
  useEffect(() => {
    if (!width) return;
    strip.current?.scrollTo({
      x: Math.max(0, index * 50 + 22 - width / 2),
      animated: true,
    });
  }, [index, width]);
  function go(i: number) {
    const next = photos[(i + photos.length) % photos.length];
    if (next.id !== file.id) useWorkspace.setState({ preview: next });
    if (next.id === file.id) return;
    navigation.setParams({ id: next.id });
    if (next.shared !== "with")
      workspace.tag(next.id, { accessed: Date.now() }).catch(report);
  }
  function queue() {
    navigation.navigate("Utility", { page: "Transfers" });
  }
  const ids = [file.id];
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: "#0b0e13" }}>
      <StatusBar barStyle="light-content" />
      <View style={[layout.row, { paddingHorizontal: 10, height: 56 }]}>
        <Button
          round
          title="Close photo"
          icon={X}
          press={() => navigation.goBack()}
        />
        <View style={{ flex: 1, alignItems: "center" }}>
          <Text
            numberOfLines={1}
            style={{ color: "white", fontFamily: fonts.heading, fontSize: 14 }}
          >
            {file.name}
          </Text>
          <Text
            style={{ color: "#c4cad4", fontFamily: fonts.medium, fontSize: 12 }}
          >
            {index + 1} of {photos.length} · {formatSize(file.size)}
          </Text>
        </View>
        <Button
          round
          title="More actions"
          icon={Ellipsis}
          press={() => open("actions")}
        />
      </View>
      {account && picture(file) && (
        <ImageStage
          source={picture(file)!}
          owner={account}
          file={file.id}
          version={String(file.modified)}
          name={file.name}
          step={(n) => go(index + n)}
        />
      )}

      <View style={[layout.row, { gap: 8, paddingHorizontal: 12, height: 52 }]}>
        <Button
          round
          title="Previous image"
          icon={ChevronLeft}
          press={() => go(index - 1)}
        />
        <ScrollView
          ref={strip}
          horizontal
          onLayout={(e) => measure(e.nativeEvent.layout.width)}
          showsHorizontalScrollIndicator={false}
          style={{ flex: 1 }}
          contentContainerStyle={{ gap: 6 }}
        >
          {photos.map((p, i) => (
            <Pressable
              key={p.id}
              accessibilityRole="button"
              accessibilityState={{ selected: index === i }}
              accessibilityLabel={"Preview " + p.name}
              onPress={() => go(i)}
              style={{
                height: 44,
                width: 44,
                backgroundColor: surface,
                overflow: "hidden",
                borderRadius: 6,
                borderWidth: i === index ? 1.5 : 0,
                borderColor: "#c8ceff",
              }}
            >
              {account && (
                <GalleryThumbnail
                  owner={account}
                  file={p}
                  edge={128}
                  icon={null}
                />
              )}
            </Pressable>
          ))}
        </ScrollView>
        <Button
          round
          title="Next image"
          icon={ChevronRight}
          press={() => go(index + 1)}
        />
      </View>
      <View
        style={[
          layout.row,
          { justifyContent: "space-around", paddingBottom: 4 },
        ]}
      >
        <Button
          title="Download"
          icon={Download}
          press={() =>
            workspace.transfer("Download", [file]).then(queue).catch(report)
          }
        />
        <Button title="Share" icon={Share2} press={() => open("share")} />
        <Button
          title={file.favorite ? "Remove favorite" : "Add to favorites"}
          active={file.favorite}
          icon={Heart}
          press={() =>
            manage({ type: "favorite", ids }, [file])
              .then(() => {
                useWorkspace.setState({
                  preview: { ...(useWorkspace.getState().preview ?? file), favorite: !file.favorite },
                });
                notify(
                  file.favorite
                    ? "Removed from favorites"
                    : "Added to favorites",
                );
              })
              .catch(report)
          }
        />
        <Button
          title="Move to Trash"
          icon={Trash2}
          press={() =>
            confirm(
              "Move to Trash?",
              "You can restore this photo from Trash.",
              () =>
                manage({ type: "trash", ids }, [file])
                  .then(() => navigation.goBack())
                  .catch(report),
            )
          }
        />
      </View>
      {!!toast && (
        <View
          pointerEvents="none"
          style={{
            position: "absolute",
            left: 18,
            right: 18,
            bottom: 72,
            backgroundColor: "#20293b",
            padding: 13,
            borderRadius: 12,
          }}
        >
          <Text
            accessibilityLiveRegion="polite"
            style={{
              textAlign: "center",
              fontFamily: fonts.bold,
              fontSize: 13,
              color: "white",
            }}
          >
            {toast}
          </Text>
        </View>
      )}
      {menu && (
        <Controls
          items={[file]}
          initial={menu}
          ids={ids}
          parent={file.parent}
          close={() => open(null)}
          done={() => {
            open(null);
            if (
              useWorkspace.getState().files.find((f) => f.id === file.id)
                ?.trashed
            )
              navigation.goBack();
          }}
          transfers={queue}
          notify={notify}
          select={(id) => {
            open(null);
            navigation.replace("Workspace", { tab: "Photos", selectedId: id });
          }}
        />
      )}
    </SafeAreaView>
  );
}
