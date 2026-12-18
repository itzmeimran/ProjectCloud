import { useRemoteOriginal } from "../media/useRemoteOriginal";
import { useLocalOriginal } from "../media/useLocalOriginal";
import { manage } from "../services/library";
import { Lightbox } from "./Lightbox";
import React, { useRef, useState } from "react";
import type { VideoView } from "expo-video";
import { SafeAreaView } from "react-native-safe-area-context";
import { LibraryTabs } from "./LibraryTabs";
import { View } from "react-native";
import { LocalPlayer } from "../media/LocalPlayer";
import { nativeMedia } from "../media/native";
import {
  ChevronLeft,
  ExternalLink,
  Download,
  Ellipsis,
  FileText,
  Heart,
  Maximize,
  Share2,
  Trash2,
} from "lucide-react-native";
import { Props } from "../routes";
import { Action, confirm, Label, layout, Page, report, useColors } from "../ui";
import { activeFiles, formatSize, isPdf } from "./model";
import { Controls } from "./Controls";
import { PdfPreview } from "./PdfPreview";
import { useWorkspace, workspace } from "../services/workspace";
export function Preview({ route, navigation }: Props<"Preview">) {
  const c = useColors(),
    files = useWorkspace((s) => s.files),
    live = activeFiles(files),
    neighbors = useWorkspace((s) => s.mediaNeighbors),
    preview = useWorkspace((s) => s.preview),
    selected =
      preview?.id === route.params.id
        ? preview
        : (neighbors?.find((x) => x.id === route.params.id) ??
          live.find((x) => x.id === route.params.id));
  const f = useRemoteOriginal(useLocalOriginal(selected));
  const [menu, setMenu] = useState<"actions" | "share" | null>(null);
  const video = useRef<VideoView>(null);
  if (!f)
    return (
      <Page>
        <Label>File unavailable.</Label>
        <Action
          icon={ChevronLeft}
          title="Back to library"
          onPress={() => navigation.goBack()}
        />
      </Page>
    );
  if (f.kind === "image")
    return (
      <Lightbox
        file={f}
        photos={neighbors?.some((x) => x.id === f.id) ? neighbors : [f]}
        navigation={navigation}
      />
    );
  const type = isPdf(f) ? "PDF" : f.kind === "video" ? "Video" : undefined;
  return (
    <SafeAreaView
      edges={["bottom"]}
      style={{ flex: 1, backgroundColor: c.card }}
    >
      <Page>
        {type && (
          <View style={[layout.row, { justifyContent: "space-between" }]}>
            <Label strong muted size={12}>
              {type.toUpperCase()} PREVIEW
            </Label>
            {type === "Video" && (
              <Action
                plain
                iconOnly
                icon={Maximize}
                title="Full-screen video"
                onPress={() => video.current?.enterFullscreen().catch(report)}
              />
            )}
          </View>
        )}
        <Label strong size={24}>
          {f.name}
        </Label>
        <Label muted>
          {type && type + " · "}
          {formatSize(f.size)} · {new Date(f.modified).toLocaleDateString()}
        </Label>
        {f.kind === "audio" || f.kind === "video" ? (
          <LocalPlayer key={f.id} file={f} videoRef={video} />
        ) : isPdf(f) && nativeMedia ? (
          <PdfPreview key={f.uri ?? f.id} uri={f.uri} />
        ) : (
          <View
            style={[layout.card, { backgroundColor: c.card, minHeight: 140 }]}
          >
            <FileText size={30} color={c.accent} />
            <Label>
              {f.excerpt ?? "Content preview unavailable for this file."}
            </Label>
          </View>
        )}
        {f.kind !== "video" &&
          f.kind !== "audio" &&
          nativeMedia &&
          f.uri &&
          (f.uri.startsWith("content://") ||
            (f.uri.startsWith("file://") && !!f.owner)) &&
          !f.uri.includes(".privateMedia/") && (
            <Action
              icon={ExternalLink}
              iconPosition="end"
              title="Open original with…"
              onPress={() =>
                nativeMedia
                  ?.openExternal(f.uri!, f.name.split(".").pop() ?? "")
                  .catch(report)
              }
            />
          )}
        <View style={[layout.row, { justifyContent: "space-between" }]}>
          <Action
            plain
            iconOnly
            title="Download"
            icon={Download}
            onPress={() =>
              workspace
                .transfer("Download", [f])
                .then(() =>
                  navigation.navigate("Utility", { page: "Transfers" }),
                )
                .catch(report)
            }
          />
          {f.shared !== "with" && (
            <Action
              plain
              iconOnly
              title="Share"
              icon={Share2}
              onPress={() => setMenu("share")}
            />
          )}
          <Action
            plain
            iconOnly
            selected={f.favorite}
            title={f.favorite ? "Unfavorite" : "Favorite"}
            icon={Heart}
            onPress={() =>
              manage({ type: "favorite", ids: [f.id] }, [f])
                .then(() =>
                  useWorkspace.setState({
                    preview: { ...(selected ?? f), favorite: !f.favorite },
                  }),
                )
                .catch(report)
            }
          />
          {f.shared !== "with" && (
            <Action
              plain
              iconOnly
              icon={Trash2}
              title="Move to Trash"
              onPress={() =>
                confirm(
                  "Move to trash?",
                  "You can restore this file from Trash.",
                  () =>
                    manage({ type: "trash", ids: [f.id] }, [f])
                      .then(() => navigation.goBack())
                      .catch(report),
                )
              }
            />
          )}
          <Action
            plain
            iconOnly
            title="More actions"
            icon={Ellipsis}
            onPress={() => setMenu("actions")}
          />
        </View>
        {menu && (
          <Controls
            items={[f]}
            initial={menu}
            ids={[f.id]}
            parent={f.parent}
            close={() => setMenu(null)}
            done={() => navigation.goBack()}
            transfers={() =>
              navigation.navigate("Utility", { page: "Transfers" })
            }
          />
        )}
      </Page>
      <LibraryTabs
        tab={f.shared === "with" ? "Shared" : "Files"}
        onSelect={(tab) =>
          navigation.reset({
            index: 0,
            routes: [{ name: "Workspace", params: { tab } }],
          })
        }
      />
    </SafeAreaView>
  );
}
