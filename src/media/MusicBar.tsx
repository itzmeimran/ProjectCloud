import {SleepTimer,useSleep} from "./SleepTimer";
import { FilePassword } from "../library/FilePassword";
import { useVideoSession } from "./videoState";
import React, { useEffect, useState } from "react";
import { ActivityIndicator, Animated, Easing, Platform, StyleSheet, Text, View } from "react-native";
import { useVideoPlayer, type VideoPlayer } from "expo-video";
import { Music2, Pause, Play, RotateCcw, Shuffle, SkipBack, SkipForward, X } from "lucide-react-native";
import { create } from "zustand";
import { playback } from "../library/media";
import type { Entry } from "../library/model";
import { useWorkspace, workspace } from "../services/workspace";
import { ButtonSurface, fonts, useColors } from "../ui";
import { useReducedMotion } from "../useMotionPreference";
import { nativeMedia } from "./native";
import { useLocalOriginal } from "./useLocalOriginal";
import { supportsCloudPreview, useRemoteOriginal } from "./useRemoteOriginal";
import { useSharedPreview } from "./useSharedPreview";
import { folderContents } from "../services/library";
import { useOffline } from "../services/connection";
import { extendPlaylist, folderPlaylist, stepPlaylist, toggleShuffle, type Playlist } from "./playlist";

type Track = { account: string; file: Entry; attempt: number; resume?: boolean };
type Music = {
  track?: Track;
  playlist?: Playlist;
  ended?: boolean;
  closing?: boolean;
  player?: VideoPlayer;
  playing: boolean;
  status: "loading" | "ready" | "error";
  time: number;
  duration: number;
};
const initial: Music = { playing: false, status: "loading", time: 0, duration: 0 };
const useMusic = create<Music>(() => initial);

let pendingFolder: AbortController | undefined;

function stopMusic() {
  pendingFolder?.abort();
  useMusic.setState(initial, true);
}

function moveSong(step: -1 | 0 | 1) {
  const { playlist, track, player, closing } = useMusic.getState();
  if (!track || !playlist || closing) return;
  const next = stepPlaylist(playlist, step);
  if (!next) return;
  const file = next.order[next.index];
  player?.pause();
  useMusic.setState({
    ...initial, playlist: next,
    track: { account: track.account, file, attempt: track.attempt + 1 },
  }, true);
}

export function openMusic(file: Entry, folder?: { entries: Entry[]; ordering: string; complete: boolean }) {
  const { mediaAccount, signedIn, locked } = useWorkspace.getState();
  if (!mediaAccount || !signedIn || locked) return;
  const { player, track, status } = useMusic.getState();
  if (file.kind !== "audio") {
    if (file.kind === "video") player?.pause();
    return;
  }
  useVideoSession.getState().player?.pause();
  if (file.shared !== "with" && track?.account === mediaAccount && track.file.id === file.id && player && status === "ready" && !useMusic.getState().closing) {
    if (useMusic.getState().ended) player.replay();
    else player.play();
    useMusic.setState({ ended: false });
    return;
  }
  pendingFolder?.abort();
  player?.pause();
  const playlist = folderPlaylist(file, folder?.entries ?? useWorkspace.getState().files);
  useMusic.setState({ ...initial, playlist,
    track: { file, account: mediaAccount, attempt: (track?.attempt ?? 0) + 1, resume: true } }, true);
  if (folder?.complete || !file.owner || useOffline.getState()) return;
  const request = new AbortController();
  pendingFolder = request;
  // Start immediately, then include songs beyond the currently loaded page.
  void folderContents(file.parent, file.shared === "with", folder?.ordering ?? "Name", "audio", request.signal)
    .then(items => {
      const state = useMusic.getState();
      if (request.signal.aborted || state.closing || state.track?.account !== mediaAccount ||
          !state.playlist || !items.some(item => item.id === state.track?.file.id)) return;
      const expanded = extendPlaylist(state.playlist, items);
      useMusic.setState({ playlist: expanded });
      if (state.ended) moveSong(1);
    }).catch(() => { /* Keep the already loaded songs when the folder is offline. */ });
}

// Keep the native media session independent of the current screen and tab.
export function MusicSession() {
  const track = useMusic(s => s.track);
  const account = useWorkspace(s => s.mediaAccount);
  const suspended = useWorkspace(s => s.cacheAccount);
  const allowed = track && (account === track.account || (!account && suspended === track.account &&
    track.file.shared !== "with" && !!track.file.uri && !track.file.uri.includes(".privateMedia/")));
  useEffect(() => {
    if (track && !allowed) stopMusic();
  }, [allowed, track]);
  return allowed ? <ResolveTrack key={track.account} track={track} /> : null;
}

function ResolveTrack({ track }: { track: Track }) {
  const player = useVideoPlayer(null, p => {
    p.timeUpdateEventInterval = 0.5;
    p.staysActiveInBackground = true;
    p.showNowPlayingNotification = true;
    p.audioMixingMode = "doNotMix";
  });
  const shared = useSharedPreview(track.file, track.attempt);
  const local = useLocalOriginal(shared.file);
  // Keep a verified device URI when app lock suspends the workspace and clears its job list.
  useEffect(() => {
    if (local?.uri && !track.file.uri && track.file.shared !== "with" && useMusic.getState().track === track) {
      useMusic.setState({ track: { ...track, file: local } });
    }
  }, [local, track]);
  const remote = useRemoteOriginal(local, track.attempt);
  useEffect(()=>{if(remote.timedOut)stopMusic();},[remote.timedOut]);
  const source = remote.file && playback(remote.file);
  const failed = remote.failed || (!shared.pending && !source && (!shared.file || !supportsCloudPreview || !shared.file.owner));
  useEffect(() => {
    if (failed) useMusic.setState({ status: "error" });
  }, [failed]);
  if (remote.unlock) return <FilePassword key={remote.unlock.sourceId} {...remote.unlock} close={stopMusic} />;
  return source ? <AudioSession key={track.attempt} player={player} track={track}
    source={typeof source === "number" ? source : source.uri} /> : null;
}

function AudioSession({ track, source, player }: { track: Track; source: string | number; player: VideoPlayer }) {
  const { account, file } = track;
  const identity = JSON.stringify([account, file.id, file.modified]);
  useEffect(() => {
    let active = true;
    let started = false;
    let position = track.resume ? useWorkspace.getState().positions[identity] ?? 0 : 0;
    let savedAt = Date.now();
    const save = () => {
      if (started && useWorkspace.getState().mediaAccount === account)
        void workspace.savePosition(account, identity, position).catch(() => {});
    };
    const update = () => {
      if (!started || useMusic.getState().track !== track) return;
      useMusic.setState({
        player, playing: player.playing, time: position, duration: player.duration || 0,
        status: player.status === "error" ? "error" : player.status === "readyToPlay" ? "ready" : "loading",
      });
    };
    const subscriptions = [
      player.addListener("statusChange", update),
      player.addListener("playingChange", update),
      player.addListener("timeUpdate", event => {
        if (!started || useMusic.getState().ended) return;
        position = event.currentTime;
        update();
        if (Date.now() - savedAt > 10000) { save(); savedAt = Date.now(); }
      }),
      player.addListener("playToEnd", () => {
        if (!started || useMusic.getState().track !== track) return;
        position = 0;
        save();
        useMusic.setState({ ended: true, playing: false });
        moveSong(1);
      }),
      nativeMedia?.addListener("audioDisconnected", () => player.pause()),
    ];
    void player.replaceAsync({
      ...(typeof source === "number" ? { assetId: source } : { uri: source }),
      metadata: { title: file.name.replace(/\.[^.]+$/, "") },
    }).then(() => {
      if (!active || useMusic.getState().track !== track || useMusic.getState().closing) return;
      started = true;
      if (position) player.seekBy(position);
      player.play();
      update();
    }).catch(() => {
      if (active) useMusic.setState({ status: "error" });
    });
    return () => {
      active = false;
      if (useMusic.getState().track === track) player.pause();
      subscriptions.forEach(listener => listener?.remove());
      save();
      if (useMusic.getState().player === player) useMusic.setState({ player: undefined, playing: false });
    };
  }, [account, identity, player, track, source, file.name]);
  return null;
}

function clock(value: number) {
  const seconds = Math.max(0, Math.floor(value));
  return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
}

export function MusicBar() {
  const track = useMusic(s => s.track);
  return track ? <Bar track={track} /> : null;
}

function Bar({ track }: { track: Track }) {
  const c = useColors();
  const reduced = useReducedMotion();
  const { player, playing, time, duration, status, playlist, closing, ended } = useMusic();
  const multiple = !!playlist && playlist.order.length > 1;
  const [progress] = useState(() => new Animated.Value(reduced ? 1 : 0));
  useEffect(() => {
    const animation = Animated.timing(progress, {
      toValue: closing ? 0 : 1, duration: reduced ? 0 : closing ? 190 : 310,
      easing: closing ? Easing.in(Easing.quad) : Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== "web",
    });
    animation.start(({ finished }) => {
      if (finished && closing && useMusic.getState().closing) stopMusic();
    });
    return () => animation.stop();
  }, [closing, progress, reduced]);
  const error = status === "error";
  useSleep(player);
  const Icon = error ? RotateCcw : playing ? Pause : Play;
  return (
    <Animated.View pointerEvents={closing ? "none" : "auto"} style={[styles.bar, {
      backgroundColor: c.card, borderColor: c.line, opacity: progress,
      transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [26, 0] }) },
        { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1] }) }],
    }]}>
      {multiple ? (
        <ButtonSurface accessibilityRole="button" accessibilityLabel="Shuffle" accessibilityState={{ selected: playlist.shuffled }}
          style={[styles.art, { backgroundColor: playlist.shuffled ? c.accent : c.tint }]}
          onPress={() => useMusic.setState({ playlist: toggleShuffle(playlist) })}>
          <Shuffle size={19} color={playlist.shuffled ? c.card : c.accent} />
        </ButtonSurface>
      ) : <View style={[styles.art, { backgroundColor: c.tint }]}><Music2 size={22} color={c.accent} /></View>}
      <View style={styles.info}>
        <Text numberOfLines={1} ellipsizeMode="middle" style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 14 }}>
          {track.file.name}
        </Text>
        <Text numberOfLines={1} style={[styles.time, { color: c.muted }]}>
          {error ? "Couldn’t play audio" : clock(time) + " / " + clock(duration)}
        </Text>
      </View>
      {multiple && (
        <ButtonSurface accessibilityRole="button" accessibilityLabel="Previous song" style={styles.control}
          disabled={playlist.index === 0} onPress={() => moveSong(-1)}>
          <SkipBack size={18} color={c.ink} fill={c.ink} opacity={playlist.index === 0 ? 0.3 : 1} />
        </ButtonSurface>
      )}
      <ButtonSurface accessibilityRole="button" accessibilityLabel={error ? "Retry audio" : playing ? "Pause" : "Play"}
        style={[styles.control, { backgroundColor: c.accent }]} onPress={() => {
          if (error) moveSong(0);
          else if (playing) player?.pause();
          else if (ended) {
            useVideoSession.getState().player?.pause();
            useMusic.setState({ ended: false });
            player?.replay();
          }
          else { useVideoSession.getState().player?.pause(); player?.play(); }
        }}>
        {status === "loading" ? <ActivityIndicator color={c.card} /> :
          <Icon size={20} color={c.card} fill={error ? "none" : c.card} />}
      </ButtonSurface>
      {multiple && (
        <ButtonSurface accessibilityRole="button" accessibilityLabel="Next song" style={styles.control}
          disabled={playlist.index === playlist.order.length - 1} onPress={() => moveSong(1)}>
          <SkipForward size={18} color={c.ink} fill={c.ink} opacity={playlist.index === playlist.order.length - 1 ? 0.3 : 1} />
        </ButtonSurface>
      )}
      {player && <SleepTimer compact player={player}/>}
      <ButtonSurface accessibilityRole="button" accessibilityLabel="Close music player" style={styles.control}
        onPress={() => { useMusic.setState({ closing: true }); player?.pause(); }}>
        <X color={c.muted} size={20} />
      </ButtonSurface>
      <View style={[styles.track, { backgroundColor: c.line }]}>
        <View style={{ height: 3, backgroundColor: c.accent, width: duration ? `${Math.min(100, 100 * time / duration)}%` : "0%" }} />
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  bar: { marginHorizontal: 14, marginVertical: 7, paddingLeft: 12, paddingRight: 4, paddingTop: 9, paddingBottom: 13,
    flexDirection: "row", alignItems: "center", borderRadius: 20, borderWidth: 1, elevation: 5,
    shadowColor: "#101724", shadowOpacity: 0.14, shadowOffset: { width: 0, height: 3 }, shadowRadius: 10 },
  art: { height: 42, width: 42, borderRadius: 13, alignItems: "center", justifyContent: "center" },
  info: { flex: 1, gap: 3, marginHorizontal: 10 },
  time: { fontSize: 11, fontVariant: ["tabular-nums"] },
  control: { width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center" },
  track: { position: "absolute", bottom: 5, left: 18, right: 18, borderRadius: 2, overflow: "hidden" },
});
