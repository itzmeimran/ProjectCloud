import { Play, RotateCcw, Gauge, Volume2 } from "lucide-react-native";
import { GalleryThumbnail } from "./GalleryThumbnail";
import { useWorkspace, workspace } from "../services/workspace";
import { nativeMedia } from "./native";
import React, { useState, useEffect } from "react";
import { ActivityIndicator, View } from "react-native";
import { useEvent } from "expo";
import { VideoView, useVideoPlayer } from "expo-video";
import type { Entry } from "../library/model";
import { playback } from "../library/media";
import { Action, Label, layout, report } from "../ui";

export function LocalPlayer({ file, videoRef }: { file: Entry; videoRef?: React.RefObject<VideoView | null> }) {
  const account = useWorkspace((s) => s.mediaAccount);
  const wifiOnly = useWorkspace((s) => s.prefs["Wi-Fi only"]);
  const source = playback(file);
  const [attempt, retry] = useState(0);
  if (!source && account && file.owner && nativeMedia)
    return (
      <Action
        icon={Play}
        title="Stream original"
        onPress={() =>
          nativeMedia?.openStream(account, file.id, !!wifiOnly).catch(report)
        }
      />
    );
  if (!source) return <Label>Download the original to play this file.</Label>;
  return (
    <Playback
      key={attempt}
      file={file}
      videoRef={videoRef}
      source={source}
      retry={() => retry(attempt + 1)}
    />
  );
}
function Playback({
  file,
  source,
  retry,
  videoRef,
}: {
  file: Entry;
  source: NonNullable<ReturnType<typeof playback>>;
  retry: () => void;
  videoRef?: React.RefObject<VideoView | null>;
}) {
  const account = useWorkspace((s) => s.mediaAccount);
  const identity = JSON.stringify([account, file.id, file.modified]);
  const player = useVideoPlayer(source, (p) => {
    p.timeUpdateEventInterval = 1;
    p.bufferOptions = {
      preferredForwardBufferDuration: file.kind === "audio" ? 30 : 12,
      maxBufferBytes:
        file.kind === "audio" ? 4 * 1024 * 1024 : 24 * 1024 * 1024,
      prioritizeTimeOverSizeThreshold: false,
    };
    p.staysActiveInBackground = file.kind === "audio";
    p.showNowPlayingNotification = file.kind === "audio";
  });
  const { status } = useEvent(player, "statusChange", {
    status: player.status,
  });
  useEffect(() => {
    const unplug = nativeMedia?.addListener("audioDisconnected", () =>
      player.pause(),
    );
    const restored = useWorkspace.getState().positions[identity];
    if (restored) player.currentTime = restored;
    let position = restored ?? 0;
    let savedAt = Date.now();
    function save() {
      if (account) void workspace.savePosition(account, identity, position).catch(() => {});
    }
    const time = player.addListener("timeUpdate", (e) => {
      position = e.currentTime;
      if (Date.now() - savedAt >= 10000) {
        save();
        savedAt = Date.now();
      }
    });
    const end = player.addListener("playToEnd", () => { position = 0; save(); });
    return () => {
      unplug?.remove();
      time.remove();
      end.remove();
      save();
    };
  }, [account, identity, player]);
  const [speed, setSpeed] = useState(1),
    [volume, setVolume] = useState(1);
  if (status === "error")
    return (
      <>
        <Label>Playback failed. Check the file and device codec support.</Label>
        <Action icon={RotateCcw} title="Retry" onPress={retry} />
      </>
    );
  return (
    <>
      {status === "loading" && (
        <ActivityIndicator accessibilityLabel="Buffering" />
      )}
      {file.kind === "audio" && account && (
        <View style={{ height: 160, width: 160, alignSelf: "center" }}>
          <GalleryThumbnail
            owner={account}
            file={{
              ...file,
              uri: file.uri?.includes(".privateMedia/") ? undefined : file.uri,
            }}
            edge={256}
            icon={<Label>Audio</Label>}
          />
        </View>
      )}
      <VideoView
        ref={videoRef}
        player={player}
        nativeControls
        fullscreenOptions={{ enable: true }}
        style={{
          height: file.kind === "audio" ? 106 : 240,
          backgroundColor: "#101724",
          borderRadius: 14,
        }}
      />
      <View style={layout.row}>
        <Action
          icon={Gauge}
          title={`Speed ${speed}×`}
          onPress={() => {
            const n = speed >= 2 ? 0.5 : speed + 0.5;
            player.playbackRate = n;
            setSpeed(n);
          }}
        />
        <Action
          icon={Volume2}
          title={`Volume ${Math.round(volume * 100)}%`}
          onPress={() => {
            const n = volume >= 1 ? 0 : volume + 0.25;
            player.volume = n;
            setVolume(n);
          }}
        />
      </View>
    </>
  );
}
