import React, { useEffect, useState } from "react";
import { Image, View } from "react-native";
import { VideoView, useVideoPlayer } from "expo-video";
import { Download, Ellipsis, FileText, Star } from "lucide-react-native";
import { Props } from "../routes";
import { Action, Label, layout, Page, report, useColors } from "../ui";
import { activeFiles, Entry, formatSize } from "./model";
import { Controls } from "./Controls";
import { playback, picture } from "./media";
import { useWorkspace, workspace } from "../services/workspace";
function Player({ file }: { file: Entry }) {
  const player = useVideoPlayer(playback(file)),
    [error, setError] = useState(false);
  useEffect(() => {
    const sub = player.addListener("statusChange", (e) =>
      setError(e.status === "error"),
    );
    return () => sub.remove();
  }, [player]);
  return error ? (
    <Label>Media unavailable. Choose the original device file again.</Label>
  ) : (
    <VideoView
      player={player}
      nativeControls
      style={{ height: 240, backgroundColor: "#101724", borderRadius: 14 }}
    />
  );
}
export function Preview({ route, navigation }: Props<"Preview">) {
  const c = useColors(),
    files = useWorkspace((s) => s.files),
    live = activeFiles(files),
    f = live.find((x) => x.id === route.params.id);
  const [menu, setMenu] = useState(false),
    [failed, setFailed] = useState(false),
    [zoom, setZoom] = useState(false);
  useEffect(() => {
    setFailed(false);
    setZoom(false);
  }, [route.params.id]);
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
          {failed ? (
            <Label>Image unavailable. Re-select the original file.</Label>
          ) : (
            <Image
              source={picture(f)}
              onError={() => setFailed(true)}
              accessibilityLabel={f.name}
              resizeMode={zoom ? "cover" : "contain"}
              style={{
                width: "100%",
                height: zoom ? 480 : 300,
                backgroundColor: "#101724",
              }}
            />
          )}
          <View style={[layout.row, { flexWrap: "wrap" }]}>
            <Action title="Previous" onPress={() => step(-1)} />
            <Action
              title={zoom ? "Fit" : "Zoom"}
              onPress={() => setZoom(!zoom)}
            />
            <Action title="Next" onPress={() => step(1)} />
          </View>
        </>
      ) : f.kind === "audio" || f.kind === "video" ? (
        <Player key={f.id} file={f} />
      ) : (
        <View
          style={[layout.card, { backgroundColor: c.card, minHeight: 140 }]}
        >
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
