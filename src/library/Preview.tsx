import { localWorkspace } from "../media/GalleryThumbnail";
import React, { useState } from "react";
import { View } from "react-native";
import { Download, Ellipsis, FileText, Star } from "lucide-react-native";
import { Props } from "../routes";
import { Action, Label, layout, Page, report, useColors } from "../ui";
import { activeFiles, Entry, formatSize } from "./model";
import { Controls } from "./Controls";
import { localUri, picture } from "./media";
import { useWorkspace, workspace } from "../services/workspace";
import { ImageStage } from "../media/ImageStage";
import { LocalPlayer } from "../media/LocalPlayer";
import { nativeMedia } from "../media/native";
export function Preview({ route, navigation }: Props<"Preview">) {
  const c = useColors(),
    files = useWorkspace((s) => s.files),
    live = activeFiles(files),
    f = live.find((x) => x.id === route.params.id);
  const [menu, setMenu] = useState(false);
  if (!f)
    return (
      <Page>
        <Label>File unavailable.</Label>
        <Action title="Back to library" onPress={() => navigation.goBack()} />
      </Page>
    );
  const photos = live.filter((x) => x.kind === "image");
  function step(n: number) {
    const next =
      photos[
        (photos.findIndex((x) => x.id === route.params.id) +
          n +
          photos.length) %
          photos.length
      ];
    navigation.setParams({ id: next.id });
    workspace.tag(next.id, { accessed: Date.now() }).catch(report);
  }
  return (
    <Page>
      <Label strong size={24}>
        {f.name}
      </Label>
      <Label muted>
        {formatSize(f.size)} · {new Date(f.modified).toLocaleDateString()}
      </Label>
      {f.kind === "image" ? (
        <>
          {picture(f) ? (
            <ImageStage
              owner={localWorkspace}
              file={f.id}
              version={String(f.modified)}
              source={picture(f)!}
              name={f.name}
              step={step}
            />
          ) : (
            <Label>Download the original to view this image.</Label>
          )}
          <View style={[layout.row, { flexWrap: "wrap" }]}>
            <Action title="Previous" onPress={() => step(-1)} />
            <Action title="Next" onPress={() => step(1)} />
          </View>
        </>
      ) : f.kind === "audio" || f.kind === "video" ? (
        <LocalPlayer key={f.id} file={f} />
      ) : (
        <View
          style={[layout.card, { backgroundColor: c.card, minHeight: 140 }]}
        >
          {nativeMedia && localUri(f.uri) && /\.pdf$/i.test(f.name) && (
            <Action
              title="Open PDF"
              onPress={() => nativeMedia?.openDocument(f.uri!).catch(report)}
            />
          )}
          {nativeMedia && f.uri?.startsWith("content://") && (
            <Action
              title="Open original with…"
              onPress={() => nativeMedia?.openExternal(f.uri!).catch(report)}
            />
          )}
          <FileText size={30} color={c.accent} />
          <Label>
            {f.excerpt ??
              "Content preview unavailable for this file. Its details and library actions are available below."}
          </Label>
        </View>
      )}
      <View style={[layout.row, { flexWrap: "wrap" }]}>
        <Action
          title={f.favorite ? "Unfavorite" : "Favorite"}
          icon={Star}
          onPress={() =>
            workspace.change({ type: "favorite", ids: [f.id] }).catch(report)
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
          small
          title="More actions"
          icon={Ellipsis}
          onPress={() => setMenu(true)}
        />
      </View>
      {menu && (
        <Controls
          initial="actions"
          ids={[f.id]}
          parent={f.parent}
          close={() => setMenu(false)}
          done={() => setMenu(false)}
          transfers={() =>
            navigation.navigate("Utility", { page: "Transfers" })
          }
        />
      )}
    </Page>
  );
}
