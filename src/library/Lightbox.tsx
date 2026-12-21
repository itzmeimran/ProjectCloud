import { supportsCloudPreview } from "../media/useRemoteOriginal";
import { GalleryThumbnail } from "../media/GalleryThumbnail";
import { ImageStage } from "../media/ImageStage";
import { manage } from "../services/library";
import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, View, Text, ScrollView, StatusBar } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  X,
  Ellipsis,
  ChevronLeft,
  ChevronRight,
  RotateCw,
  RotateCcw,
  Download,
  Share2,
  Trash2,
  Heart,
} from "lucide-react-native";
import { type Entry } from "./model";
import { picture } from "./media";
import { workspace, useWorkspace } from "../services/workspace";
import { ButtonSurface, Action, fonts, confirm, report, layout } from "../ui";
import { useReducedMotion } from "./StorageRain";
import { Controls } from "./Controls";
import type { Props } from "../routes";
const surface = "#222733";
export function Lightbox({
  file,
  photos,
  navigation,
  sourceFailed,
  retrySource,
}: {
  file: Entry;
  photos: Entry[];
  navigation: Props<"Preview">["navigation"];
  sourceFailed: boolean;
  retrySource: () => void;
}) {
  const account = useWorkspace((s) => s.mediaAccount);
  const [visible, setVisible] = useState(false);
  const [rotation, setRotation] = useState({ id: file.id, turns: 0 });
  const turns = rotation.id === file.id ? rotation.turns : 0;
  const toggle = () => setVisible((v) => !v);
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  const source = picture(file);
  const cloudPhoto = !!file.owner && !file.trashed && !file.deletionPending;
  const index = photos.findIndex((p) => p.id === file.id);
  const [menu, open] = useState<"actions" | "share" | null>(null),
    [toast, notify] = useState(""),
    [width, measure] = useState(0);
  const strip = useRef<React.ComponentRef<typeof ScrollView>>(null);
  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => notify(""), 1800);
      return () => clearTimeout(timer);
    }
  }, [toast]);
  useEffect(() => {
    if (!width || !visible) return;
    strip.current?.scrollTo({
      x: Math.max(0, index * 50 + 22 - width / 2),
      animated: !reduceMotion,
    });
  }, [index, width, visible, reduceMotion]);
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
    <View style={{ flex: 1, backgroundColor: "#090a0c" }}>
      <StatusBar hidden />
      {source ? (
        <ImageStage
          key={file.id}
          source={source}
          turns={turns}
          placeholder={account && file.owner && (
            <GalleryThumbnail owner={account} file={photos[index] ?? file} edge={512} square contain icon={null} />
          )}
          name={file.name}
          step={(n) => go(index + n)}
          toggle={toggle}
          reduceMotion={reduceMotion}
          retrySource={file.uri?.includes(".privateMedia/") ? retrySource : undefined}
        />
      ) : (
        <ButtonSurface
          style={{ flex: 1, justifyContent: "center" }}
          onPress={toggle}
          accessibilityLabel="Toggle photo controls"
        >
          {cloudPhoto && supportsCloudPreview && account && !sourceFailed ? (
            <ActivityIndicator accessibilityLabel="Loading photo" size="large" color="white" />
          ) : (
            <View style={{ alignItems: "center", gap: 12, paddingHorizontal: 20 }}>
              <Text style={{ color: "white", textAlign: "center" }}>
                {cloudPhoto && !supportsCloudPreview
                  ? "Open this photo in the CloudSpace Android development build or APK."
                  : "Could not load this image."}
              </Text>
              {sourceFailed && <Action overlay icon={RotateCcw} title="Retry" onPress={retrySource} />}
            </View>
          )}
        </ButtonSurface>
      )}
      {visible && (
        <>
          <View
            style={[
              layout.row,
              {
                position: "absolute",
                top: 0,
                left: 0,
                right: 0,
                justifyContent: "space-between",
                paddingHorizontal: 12,
                paddingTop: insets.top,
                backgroundColor: "rgba(10,12,16,0.78)",
              },
            ]}
          >
            <Action overlay iconOnly title="Rotate photo" icon={RotateCw}
              onPress={() => setRotation({ id: file.id, turns: (turns + 1) % 4 })} />
            <Action
              overlay
              iconOnly
              title="Close photo"
              icon={X}
              onPress={() => navigation.goBack()}
            />
            <Action
              overlay
              iconOnly
              title="More actions"
              icon={Ellipsis}
              onPress={() => open("actions")}
            />
          </View>
          <View
            style={{
              position: "absolute",
              bottom: 0,
              left: 0,
              right: 0,
              paddingBottom: insets.bottom,
              paddingTop: 6,
              backgroundColor: "rgba(10,12,16,0.78)",
            }}
          >
            {photos.length > 1 && (
              <View
                style={[
                  layout.row,
                  { gap: 8, paddingHorizontal: 12, height: 52 },
                ]}
              >
                <Action
                  overlay
                  iconOnly
                  title="Previous image"
                  icon={ChevronLeft}
                  onPress={() => go(index - 1)}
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
                    <ButtonSurface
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
                        borderWidth: 2,
                        borderColor: i === index ? "#c8ceff" : "transparent",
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
                    </ButtonSurface>
                  ))}
                </ScrollView>
                <Action
                  overlay
                  iconOnly
                  title="Next image"
                  icon={ChevronRight}
                  onPress={() => go(index + 1)}
                />
              </View>
            )}
            <View
              style={[
                layout.row,
                { justifyContent: "space-around", paddingBottom: 4 },
              ]}
            >
              <Action
                overlay
                plain
                iconOnly
                title="Download"
                icon={Download}
                onPress={() =>
                  workspace
                    .transfer("Download", [file])
                    .then(queue)
                    .catch(report)
                }
              />
              <Action
                overlay
                plain
                iconOnly
                title="Share"
                icon={Share2}
                onPress={() => open("share")}
              />
              <Action
                overlay
                plain
                iconOnly
                title={file.favorite ? "Remove favorite" : "Add to favorites"}
                selected={file.favorite}
                icon={Heart}
                onPress={() =>
                  manage({ type: "favorite", ids }, [file])
                    .then(() => {
                      useWorkspace.setState({
                        preview: {
                          ...(useWorkspace.getState().preview ?? file),
                          favorite: !file.favorite,
                        },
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
              <Action
                overlay
                plain
                iconOnly
                title="Move to Trash"
                icon={Trash2}
                onPress={() =>
                  confirm(
                    "Move to Trash?",
                    "You can restore this photo from Trash for 30 days before it is permanently deleted.",
                    () =>
                      manage({ type: "trash", ids }, [file])
                        .then(() => navigation.goBack())
                        .catch(report),
                  )
                }
              />
            </View>
          </View>
        </>
      )}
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
    </View>
  );
}
