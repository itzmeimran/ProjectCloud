import { nativeMedia } from "./native";
import { useWorkspace } from "../services/workspace";
import React, { useEffect, useState } from "react";
import { Platform, Text, View } from "react-native";
import { VideoAirPlayButton, type VideoPlayer } from "expo-video";
import { getDocumentAsync } from "expo-document-picker";
import { File } from "expo-file-system";
import {
  Cast,
  Captions,
  Check,
  Languages,
  ListPlus,
  X,
} from "lucide-react-native";
import { useIsFocused } from "@react-navigation/native";
import { Action, Label, layout, report } from "../ui";
import type { Entry } from "../library/model";
import { captionAt, parseCaptions, type Cue } from "./cues";

function setAudio(player: VideoPlayer, track: VideoPlayer["audioTrack"]) {
  player.audioTrack = track;
}
function setSubtitle(player: VideoPlayer, track: VideoPlayer["subtitleTrack"]) {
  player.subtitleTrack = track;
}

export function VideoExtras({
  player,
  files,
  index,
  queue,
  setQueue,
  captions,
  setCaptions,
  close,
}: {
  player: VideoPlayer;
  files: Entry[];
  index: number;
  queue: string[];
  setQueue: (ids: string[]) => void;
  captions: Cue[];
  setCaptions: (value: Cue[]) => void;
  close: () => void;
}) {
  const file = files[index];
  const account = useWorkspace((s) => s.mediaAccount);
  const download = useWorkspace((s) =>
    s.jobs.find(
      (j) =>
        j.direction === "Download" &&
        j.status === "Complete" &&
        j.file.id === file.id,
    ),
  );
  const [audio, select] = useState(player.audioTrack);
  const [subtitle, show] = useState(player.subtitleTrack);
  const videos = files.filter(
    (f, i) =>
      i !== index &&
      f.kind === "video" &&
      !f.trashed &&
      !f.deletionPending &&
      !f.shared &&
      !f.previewOnly,
  );
  async function load() {
    try {
      const result = await getDocumentAsync({ copyToCacheDirectory: true });
      if (result.canceled) return;
      const asset = result.assets[0];
      if (!/\.(srt|vtt)$/i.test(asset.name))
        throw Error("Choose an SRT or WebVTT file.");
      const file = new File(asset.uri);
      if (file.size > 1048576)
        throw Error("Choose a subtitle file under 1 MB.");
      const cues = parseCaptions(await file.text());
      if (account !== useWorkspace.getState().mediaAccount) return;
      setSubtitle(player, null);
      show(null);
      setCaptions(cues);
      close();
    } catch (e) {
      report(e);
    }
  }
  return (
    <>
      {Platform.OS === "android" &&
        nativeMedia &&
        download &&
        account &&
        file.owner === account &&
        !file.shared && (
          <Action
            small
            outline
            icon={Cast}
            title="Open download in a casting app"
            onPress={async () => {
              try {
                const uri = await nativeMedia!.completedDownload(
                  account,
                  download.id,
                  file.id,
                );
                if (!uri || account !== useWorkspace.getState().mediaAccount)
                  throw Error("Download this video first.");
                player.pause();
                await nativeMedia!.openExternal(
                  uri,
                  file.name.split(".").pop() ?? "mp4",
                );
                close();
              } catch (e) {
                report(e);
              }
            }}
          />
        )}
      {Platform.OS === "ios" && (
        <View style={layout.row}>
          <Label>AirPlay</Label>
          <VideoAirPlayButton style={{ width: 44, height: 44 }} />
        </View>
      )}
      {player.availableAudioTracks?.length > 1 && (
        <>
          <Label strong>Audio track</Label>
          {player.availableAudioTracks.map((track, i) => (
            <Action
              key={i}
              small
              outline
              icon={
                audio?.id === track.id && audio?.label === track.label
                  ? Check
                  : Languages
              }
              title={track.label || track.language || "Audio " + (i + 1)}
              onPress={() => {
                setAudio(player, track);
                select(track);
              }}
            />
          ))}
        </>
      )}
      <Label strong>Subtitles</Label>
      {player.availableSubtitleTracks?.map((track, i) => (
        <Action
          key={i}
          small
          outline
          icon={
            subtitle?.id === track.id && subtitle?.label === track.label
              ? Check
              : Captions
          }
          title={track.label || track.language || "Track " + (i + 1)}
          onPress={() => {
            setSubtitle(player, track);
            show(track);
            setCaptions([]);
          }}
        />
      ))}
      <View style={[layout.row, { flexWrap: "wrap", gap: 8 }]}>
        <Action
          small
          outline
          icon={Captions}
          title="Open SRT or VTT"
          onPress={load}
        />
        {(!!subtitle || !!captions.length) && (
          <Action
            small
            plain
            icon={X}
            title="Off"
            onPress={() => {
              setSubtitle(player, null);
              show(null);
              setCaptions([]);
            }}
          />
        )}
      </View>
      {!!videos.length && (
        <>
          <Label strong>Up next · {queue.length}</Label>
          <Action
            small
            outline
            icon={ListPlus}
            title={queue.length ? "Clear playlist" : "Queue all videos"}
            onPress={() =>
              setQueue(queue.length ? [] : videos.map((v) => v.id))
            }
          />
          {videos.slice(0, 30).map((file) => {
            const n = queue.indexOf(file.id);
            return (
              <Action
                key={file.id}
                small
                plain
                icon={n < 0 ? ListPlus : Check}
                title={(n < 0 ? "" : n + 1 + ". ") + file.name}
                onPress={() =>
                  setQueue(
                    n < 0
                      ? [...queue, file.id]
                      : queue.filter((id) => id !== file.id),
                  )
                }
              />
            );
          })}
        </>
      )}
    </>
  );
}

export function VideoEvents({
  player,
  cues,
  next,
}: {
  player: VideoPlayer;
  cues: Cue[];
  next?: () => void;
}) {
  const [text, set] = useState("");
  const focused = useIsFocused();
  useEffect(() => {
    if (!focused || !next) return;
    const listener = player.addListener("playToEnd", next);
    return () => listener.remove();
  }, [player, next, focused]);
  useEffect(() => {
    if (!cues.length || !focused) return;
    const update = () => set(captionAt(cues, player.currentTime));
    update();
    const timer = setInterval(update, 150);
    return () => clearInterval(timer);
  }, [cues, player, focused]);
  return cues.length && text ? (
    <View
      pointerEvents="none"
      style={{
        position: "absolute",
        bottom: "26%",
        alignSelf: "center",
        maxWidth: "90%",
      }}
    >
      <Text
        style={{
          backgroundColor: "#000b",
          color: "white",
          fontSize: 17,
          padding: 6,
          textAlign: "center",
        }}
      >
        {text}
      </Text>
    </View>
  ) : null;
}
