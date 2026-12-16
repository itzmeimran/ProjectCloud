import {manage} from "../services/library";
import { Lightbox } from "./Lightbox";
import React, { useEffect, useState } from "react";
import { View } from "react-native";
import { VideoView, useVideoPlayer } from "expo-video";
import { Download, Ellipsis, FileText, Star } from "lucide-react-native";
import { Props } from "../routes";
import { Action, Label, layout, Page, report, useColors } from "../ui";
import { activeFiles, Entry, formatSize } from "./model";
import { Controls } from "./Controls";
import { playback } from "./media";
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
    preview=useWorkspace(s=>s.preview),
    f = preview?.id===route.params.id ? preview : live.find((x) => x.id === route.params.id);
  const [menu, setMenu] = useState(false);
  if (!f)
    return (
      <Page>
        <Label>File unavailable.</Label>
        <Action title="Back to library" onPress={() => navigation.goBack()} />
      </Page>
    );
  if (f.kind === "image" && !f.owner)
    return (
      <Lightbox
        file={f}
        photos={live.filter((x) => x.kind === "image")}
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
      {!f.owner && (f.kind === "audio" || f.kind === "video") ? (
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
            manage({ type: "favorite", ids: [f.id] },[f]).then(()=>useWorkspace.setState({preview:{...f,favorite:!f.favorite}})).catch(report)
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
