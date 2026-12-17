import { useRemoteOriginal } from "../media/useRemoteOriginal";
import { useLocalOriginal } from "../media/useLocalOriginal";
import { manage } from "../services/library";
import { Lightbox } from "./Lightbox";
import React, { useState } from "react";
import { View } from "react-native";
import { LocalPlayer } from "../media/LocalPlayer";
import { nativeMedia } from "../media/native";
import {
  ChevronLeft, ExternalLink, Download, Ellipsis, FileText, Star } from "lucide-react-native";
import { Props } from "../routes";
import { Action, Label, layout, Page, report, useColors } from "../ui";
import { activeFiles, formatSize, isPdf } from "./model";
import { Controls } from "./Controls";
import { localUri } from "./media";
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
        : neighbors?.find((x) => x.id === route.params.id) ?? live.find((x) => x.id === route.params.id);
  const f = useRemoteOriginal(useLocalOriginal(selected));
  const [menu, setMenu] = useState(false);
  if (!f)
    return (
      <Page>
        <Label>File unavailable.</Label>
        <Action icon={ChevronLeft} title="Back to library" onPress={() => navigation.goBack()} />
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
  return (
    <Page>
      <Label strong size={24}>
        {f.name}
      </Label>
      <Label muted>
        {formatSize(f.size)} · {new Date(f.modified).toLocaleDateString()}
      </Label>
      {f.kind === "audio" || f.kind === "video" ? (
        <LocalPlayer key={f.id} file={f} />
      ) : (
        <View
          style={[layout.card, { backgroundColor: c.card, minHeight: 140 }]}
        >
          {nativeMedia && localUri(f.uri) && isPdf(f) && (
            <Action
              icon={FileText}
              title="Open PDF"
              onPress={() => nativeMedia?.openDocument(f.uri!).catch(report)}
            />
          )}
          {nativeMedia &&
            f.uri &&
            (f.uri.startsWith("content://") ||
              (f.uri.startsWith("file://") && !!f.owner)) &&
            !f.uri.includes(".privateMedia/") && (
              <Action
                icon={ExternalLink} iconPosition="end"
                title="Open original with…"
                onPress={() =>
                  nativeMedia
                    ?.openExternal(f.uri!, f.name.split(".").pop() ?? "")
                    .catch(report)
                }
              />
            )}
          {!(nativeMedia && localUri(f.uri) && isPdf(f)) && (
            <>
              <FileText size={30} color={c.accent} />
              <Label>
                {f.excerpt ??
                  "Content preview unavailable for this file. Its details and library actions are available below."}
              </Label>
            </>
          )}
        </View>
      )}
      <View style={[layout.row, { flexWrap: "wrap" }]}>
        <Action
          title={f.favorite ? "Unfavorite" : "Favorite"}
          icon={Star}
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
        <Action
          title="Download"
          icon={Download}
          onPress={() =>
            workspace
              .transfer("Download", [f])
              .then(() => navigation.navigate("Utility", { page: "Transfers" }))
              .catch(report)
          }
        />
        <Action
          iconOnly
          title="More actions"
          icon={Ellipsis}
          onPress={() => setMenu(true)}
        />
      </View>
      {menu && (
        <Controls
          items={[f]}
          initial="actions"
          ids={[f.id]}
          parent={f.parent}
          close={() => setMenu(false)}
          done={() => navigation.goBack()}
          transfers={() =>
            navigation.navigate("Utility", { page: "Transfers" })
          }
        />
      )}
    </Page>
  );
}
