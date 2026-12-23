import { useConfirmation } from "../ConfirmationSheet";
import { useSharedPreview } from "../media/useSharedPreview";
import { useRemoteOriginal } from "../media/useRemoteOriginal";
import { useLocalOriginal } from "../media/useLocalOriginal";
import { manage } from "../services/library";
import { Lightbox } from "./Lightbox";
import React, { useLayoutEffect, useState } from "react";
import { VideoHeader, VideoMessage } from "../media/VideoControls";
import { SafeAreaView } from "react-native-safe-area-context";
import { FileIcon } from "./FileIcon";
import { LibraryTabs } from "./LibraryTabs";
import { ScrollView, StyleSheet, View } from "react-native";
import { LocalPlayer } from "../media/LocalPlayer";
import { nativeMedia } from "../media/native";
import {
  ChevronLeft,
  ExternalLink,
  Download,
  Ellipsis,
  Heart,
  RotateCcw,
  Share2,
  Trash2,
} from "lucide-react-native";
import { Props } from "../routes";
import { Action, Label, layout, Page, report, useColors } from "../ui";
import { activeFiles, formatSize, isPdf } from "./model";
import { Controls } from "./Controls";
import { PdfPreview } from "./PdfPreview";
import { useWorkspace, workspace } from "../services/workspace";
export function Preview({ route, navigation }: Props<"Preview">) {
  const { confirm, confirmation } = useConfirmation();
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

  if (!f && route.params.kind === "video")
    return (
      <VideoMessage
        header={<VideoHeader name={selected?.name ?? "Video"} close={navigation.goBack} />}
        loading={shared.pending}
        message="Video unavailable."
        retry={!shared.pending && selected?.shared === "with" ? retrySource : undefined}
      />
    );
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

  if (f.kind === "video") {
    const header = <VideoHeader name={f.name} close={navigation.goBack} more={() => setMenu("actions")} />;
    return (
      <View style={{ flex: 1, backgroundColor: "#090B10" }}>
        {sourceFailed ? (
          <VideoMessage header={header} message="Could not open the video stream." retry={retrySource} />
        ) : (
          <LocalPlayer key={f.id} file={f} header={header} />
        )}
        {actions}
      </View>
    );
  }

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
                <FileIcon file={f} size={68} />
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

  return (
    <SafeAreaView
      edges={["bottom"]}
      style={{ flex: 1, backgroundColor: c.card }}
    >
      <Page>
        <Label strong size={24}>
          {f.name}
        </Label>
        <Label muted>
          {formatSize(f.size)} · {new Date(f.modified).toLocaleDateString()}
        </Label>
        {f.kind === "audio" ? (
          <LocalPlayer key={f.id} file={f} />
        ) : (
          <View
            style={[layout.card, { backgroundColor: c.card, minHeight: 140 }]}
          >
            <FileIcon file={f} />
            <Label>
              {f.excerpt ?? "Content preview unavailable for this file."}
            </Label>
          </View>
        )}
        {f.kind !== "audio" &&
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
                confirm("trash",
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
      {confirmation}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  reader: { flex: 1 },
  documentContent: { flexGrow: 1, alignItems: "center", justifyContent: "center", gap: 8, padding: 24 },
  excerpt: { width: "100%", maxWidth: 680, borderWidth: 1, borderRadius: 12, padding: 18 },
});
