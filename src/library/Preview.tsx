import { useSharedPreview } from "../media/useSharedPreview";
import { useRemoteOriginal } from "../media/useRemoteOriginal";
import { useLocalOriginal } from "../media/useLocalOriginal";
import { manage } from "../services/library";
import { Lightbox } from "./Lightbox";
import React, { useLayoutEffect, useRef, useState } from "react";
import type { VideoView } from "expo-video";
import { SafeAreaView } from "react-native-safe-area-context";
import { LibraryTabs } from "./LibraryTabs";
import { ScrollView, StyleSheet, View } from "react-native";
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
  RotateCcw,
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
  const [reload, setReload] = useState({ id: route.params.id, attempt: 0 });
  const attempt = reload.id === route.params.id ? reload.attempt : 0;
  const shared = useSharedPreview(selected, attempt);
  const { file: f, failed: sourceFailed, discard } = useRemoteOriginal(
    useLocalOriginal(shared.file),
    attempt,
  );
  const retrySource = () => {
    discard();
    setReload({ id: route.params.id, attempt: attempt + 1 });
  };
  const [menu, setMenu] = useState<"actions" | "share" | null>(null);
  const video = useRef<VideoView>(null);
  const document = !!f && (f.kind === "document" || isPdf(f));
  const pdf = !!f && isPdf(f);
  const inAppPdf = pdf && !!nativeMedia?.pdfPage;
  const originalUri = f?.uri;
  const canOpenOriginal = !!nativeMedia && !!originalUri &&
    (originalUri.startsWith("content://") || (originalUri.startsWith("file://") && !!f?.owner)) &&
    !originalUri.includes(".privateMedia/");
  const filename = f?.name;

  useLayoutEffect(() => {
    if (!document) return;
    navigation.setOptions({
      title: filename,
      headerShadowVisible: false,
      headerRight: () => (
        <Action plain iconOnly icon={Ellipsis} title="More actions" onPress={() => setMenu("actions")} />
      ),
    });
  }, [document, filename, navigation]);

  if (!f)
    return (
      <Page>
        <Label>{shared.pending ? "Checking access…" : "File unavailable."}</Label>
        {selected?.shared === "with" && !shared.pending && <Action icon={RotateCcw} title="Retry" onPress={retrySource} />}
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
        sourceFailed={sourceFailed}
        retrySource={retrySource}
      />
    );

  const download = () => workspace.transfer("Download", [f])
    .then(() => navigation.navigate("Utility", { page: "Transfers" }))
    .catch(report);
  const openOriginal = () => {
    if (originalUri) nativeMedia?.openExternal(originalUri, f.name.split(".").pop() ?? "").catch(report);
  };
  const actions = menu && (
    <Controls
      items={[f]}
      initial={menu}
      ids={[f.id]}
      parent={f.parent}
      close={() => setMenu(null)}
      done={() => navigation.goBack()}
      transfers={() => navigation.navigate("Utility", { page: "Transfers" })}
    />
  );

  if (document) {
    return (
      <SafeAreaView edges={["bottom", "left", "right"]} style={[styles.reader, { backgroundColor: c.card }]}>
        {inAppPdf ? (
          <PdfPreview key={f.id} uri={f.uri} onDownload={download} />
        ) : (
          <ScrollView style={{ backgroundColor: c.bg }} contentContainerStyle={styles.documentContent}>
            {f.excerpt ? (
              <View style={[styles.excerpt, { backgroundColor: c.card, borderColor: c.line }]}>
                <Label>{f.excerpt}</Label>
              </View>
            ) : (
              <>
                <View style={[styles.documentIcon, { backgroundColor: c.tint }]}>
                  <FileText size={26} color={c.accent} strokeWidth={1.7} />
                </View>
                <Label strong center>Preview unavailable</Label>
                <Label size={13} muted center>{formatSize(f.size)}</Label>
              </>
            )}
            <Action
              plain
              icon={canOpenOriginal ? ExternalLink : Download}
              title={canOpenOriginal ? "Open in another app" : "Download file"}
              onPress={canOpenOriginal ? openOriginal : download}
            />
          </ScrollView>
        )}
        {actions}
      </SafeAreaView>
    );
  }

  const type = f.kind === "video" ? "Video" : undefined;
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
            <Action
              plain
              iconOnly
              icon={Maximize}
              title="Full-screen video"
              onPress={() => video.current?.enterFullscreen().catch(report)}
            />
          </View>
        )}
        <Label strong size={24}>
          {f.name}
        </Label>
        <Label muted>
          {type && type + " · "}
          {formatSize(f.size)} · {new Date(f.modified).toLocaleDateString()}
        </Label>
        {f.kind === "video" && sourceFailed ? (
          <>
            <Label>Could not open the video stream.</Label>
            <Action icon={RotateCcw} title="Retry" onPress={retrySource} />
          </>
        ) : f.kind === "audio" || f.kind === "video" ? (
          <LocalPlayer key={f.id} file={f} videoRef={video} />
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
          canOpenOriginal && (
            <Action
              icon={ExternalLink}
              iconPosition="end"
              title="Open original with…"
              onPress={openOriginal}
            />
          )}
        <View style={[layout.row, { justifyContent: "space-between" }]}>
          <Action
            plain
            iconOnly
            title="Download"
            icon={Download}
            onPress={download}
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
                  "You can restore this file from Trash for 30 days before it is permanently deleted.",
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
        {actions}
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

const styles = StyleSheet.create({
  reader: { flex: 1 },
  documentContent: { flexGrow: 1, alignItems: "center", justifyContent: "center", gap: 8, padding: 24 },
  documentIcon: { width: 54, height: 54, borderRadius: 14, alignItems: "center", justifyContent: "center", marginBottom: 4 },
  excerpt: { width: "100%", maxWidth: 680, borderWidth: 1, borderRadius: 12, padding: 18 },
});
