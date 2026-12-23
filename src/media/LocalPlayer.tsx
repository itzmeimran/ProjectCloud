import { Play, RotateCcw, Gauge, Volume2 } from "lucide-react-native";
import { GalleryThumbnail } from "./GalleryThumbnail";
import { VideoControls, VideoMessage } from "./VideoControls";
import { supportsCloudPreview } from "./useRemoteOriginal";
import { useWorkspace, workspace } from "../services/workspace";
import { nativeMedia } from "./native";
import React, { useState, useEffect } from "react";
import { ActivityIndicator, View } from "react-native";
import { useEvent } from "expo";
import { VideoView, useVideoPlayer, type VideoPlayer } from "expo-video";
import type { Entry } from "../library/model";
import { playback } from "../library/media";
import { Action, Label, layout, report } from "../ui";

export function LocalPlayer({ file, header }: { file: Entry; header?: React.ReactNode }) {
  const account = useWorkspace((s) => s.mediaAccount);
  const wifiOnly = useWorkspace((s) => s.prefs["Wi-Fi only"]);
  const source = playback(file);
  const [attempt, retry] = useState(0);
  const [stalled, setStalled] = useState("");
  const session = JSON.stringify([file.uri, attempt]);
  if (file.kind === "video" && stalled === session)
    return <VideoMessage header={header} message="Video stopped loading." retry={() => retry(attempt + 1)} />;
  if (file.kind === "video" && !source) {
    const loading = supportsCloudPreview && account && file.owner && !file.uri;
    return <VideoMessage header={header} loading={!!loading} message="Download the original to play this video." />;
  }
  if (stalled === session)
    return (
      <>
        <Label>Video stopped loading. Check your connection and try again.</Label>
        <Action icon={RotateCcw} title="Retry" onPress={() => retry(attempt + 1)} />
      </>
    );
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
      key={session}
      onStall={() => setStalled(session)}
      file={file}
      header={header}
      source={source}
      retry={() => retry(attempt + 1)}
    />
  );
}
// Expo exposes playback settings as writable properties on the native player.
function setPlayerValue(player: VideoPlayer, key: "currentTime" | "playbackRate" | "volume", value: number) {
  player[key] = value;
}

export function Playback({
  renderVideo,
  file,
  source,
  retry,
  onStall,
  header,
}: {
  renderVideo?: (player: VideoPlayer, error: boolean) => React.ReactElement;
  file: Entry;
  source: NonNullable<ReturnType<typeof playback>>;
  retry: () => void;
  onStall: () => void;
  header?: React.ReactNode;
}) {
  const account = useWorkspace((s) => file.previewOnly ? undefined : s.mediaAccount);
  const identity = JSON.stringify([account, file.id, file.modified]);
  const remoteVideo = file.kind === "video" && !!file.uri?.includes(".privateMedia/");
  const player = useVideoPlayer(source, (p) => {
    p.timeUpdateEventInterval = file.kind === "video" ? 0.25 : 1;
    p.bufferOptions = {
      preferredForwardBufferDuration: file.kind === "audio" ? 30 : remoteVideo ? 20 : 12,
      minBufferForPlayback: remoteVideo ? 1 : 2,
      maxBufferBytes:
        file.kind === "audio" ? 4 * 1024 * 1024 : 24 * 1024 * 1024,
      prioritizeTimeOverSizeThreshold: false,
    };
    p.staysActiveInBackground = file.kind === "audio";
    p.showNowPlayingNotification = file.kind === "audio";
    if (file.kind === "video") p.play();
  });
  const { status } = useEvent(player, "statusChange", {
    status: player.status,
  });
  const buffering = status === "loading" || (file.kind === "video" && status === "idle");
  const stalled = React.useRef(onStall);
  useEffect(() => { stalled.current = onStall; }, [onStall]);
  useEffect(() => {
    if (!remoteVideo || !buffering) return;
    const timer = setTimeout(() => stalled.current(), 30000);
    return () => clearTimeout(timer);
  }, [remoteVideo, buffering]);
  useEffect(() => {
    const unplug = nativeMedia?.addListener("audioDisconnected", () =>
      player.pause(),
    );
    const restored = useWorkspace.getState().positions[identity];
    if (restored) setPlayerValue(player, "currentTime", restored);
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
  if (renderVideo) return renderVideo(player, status === "error");
  if (file.kind === "video")
    return status === "error"
      ? <VideoMessage header={header} message="Could not play this video." retry={retry} />
      : <VideoControls header={header} player={player} buffering={buffering} />;
  if (status === "error")
    return (
      <>
        <Label>Playback failed. Check the file and device codec support.</Label>
        <Action icon={RotateCcw} title="Retry" onPress={retry} />
      </>
    );
  return (
    <>
      {buffering && (
        <View style={layout.row}>
          <ActivityIndicator accessibilityLabel="Buffering" />
          <Label muted size={13}>Buffering…</Label>
        </View>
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
            setPlayerValue(player, "playbackRate", n);
            setSpeed(n);
          }}
        />
        <Action
          icon={Volume2}
          title={`Volume ${Math.round(volume * 100)}%`}
          onPress={() => {
            const n = volume >= 1 ? 0 : volume + 0.25;
            setPlayerValue(player, "volume", n);
            setVolume(n);
          }}
        />
      </View>
    </>
  );
}
