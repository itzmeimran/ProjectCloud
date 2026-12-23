import { ButtonSurface } from "../ui";
import React, { useEffect, useState, type ReactNode } from "react";
import { ActivityIndicator, StatusBar, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useIsFocused } from "@react-navigation/native";
import { useEvent } from "expo";
import { VideoView, type VideoPlayer } from "expo-video";
import { Ellipsis, Pause, Play, RotateCcw, RotateCw, X } from "lucide-react-native";

function roundButton(label: string, onPress: () => void, icon: ReactNode, large = false) {
  return (
    <ButtonSurface accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
      style={({ pressed }) => [styles.button, large && styles.large, pressed && { opacity: 0.6 }]}>
      {icon}
    </ButtonSurface>
  );
}

export function VideoHeader({ name, close, more }: { name: string; close: () => void; more?: () => void }) {
  return (
    <View style={styles.header}>
      {roundButton("Close video", close, <X color="white" size={22} />)}
      <Text numberOfLines={1} ellipsizeMode="middle" style={styles.title}>{name}</Text>
      {more ? roundButton("More actions", more, <Ellipsis color="white" size={22} />) : <View style={{ width: 46 }} />}
    </View>
  );
}

export function VideoMessage({ header, message, retry, loading = false }: {
  header: ReactNode; message: string; retry?: () => void; loading?: boolean;
}) {
  const [visible, setVisible] = useState(false);
  if (loading) return (
    <SafeAreaView style={styles.screen}>
      <StatusBar hidden />
      <ButtonSurface accessibilityLabel="Toggle video controls" style={StyleSheet.absoluteFill}
        onPress={() => setVisible(value => !value)}>
        <ActivityIndicator size="large" style={StyleSheet.absoluteFill} color="white" accessibilityLabel="Buffering" />
      </ButtonSurface>
      {visible && header}
    </SafeAreaView>
  );
  return (
    <SafeAreaView style={styles.screen}>
      <StatusBar hidden />
      {header}
      <View style={styles.center}>
        <Text style={styles.message}>{message}</Text>
        {retry && roundButton("Retry", retry, <RotateCcw color="white" />)}
      </View>
    </SafeAreaView>
  );
}

function clock(seconds: number) {
  const value = Math.floor(Math.max(0, seconds));
  return Math.floor(value / 60) + ":" + String(value % 60).padStart(2, "0");
}

export function VideoControls({ player, header, buffering }: {
  player: VideoPlayer;
  header: ReactNode;
  buffering: boolean;
}) {
  const focused = useIsFocused();
  const { isPlaying } = useEvent(player, "playingChange", { isPlaying: player.playing });
  const currentTime = useEvent(player, "timeUpdate")?.currentTime ?? player.currentTime;
  const [visible, setVisible] = useState(false);
  const [interaction, setInteraction] = useState(0);
  const duration = Number.isFinite(player.duration) ? player.duration : 0;
  useEffect(() => {
    if (!focused) player.pause();
  }, [focused, player]);
  useEffect(() => {
    if (!isPlaying || buffering || !visible) return;
    const timer = setTimeout(() => setVisible(false), 3500);
    return () => clearTimeout(timer);
  }, [isPlaying, buffering, visible, interaction]);

  function skip(seconds: number) {
    const Icon = seconds < 0 ? RotateCcw : RotateCw;
    return roundButton(seconds < 0 ? "Back 15 seconds" : "Forward 15 seconds", () => {
      const from = player.currentTime;
      player.seekBy(Math.max(0, Math.min(duration || Infinity, from + seconds)) - from);
      setInteraction(n => n + 1);
    }, <>
      <Icon size={30} strokeWidth={1.6} color="white" />
      <Text style={styles.seconds}>15</Text>
    </>);
  }

  return (
    <View style={styles.screen}>
      <StatusBar hidden />
      <VideoView player={player} style={StyleSheet.absoluteFill} nativeControls={false} contentFit="contain" />
      <ButtonSurface accessibilityRole="button" accessibilityLabel={visible ? "Hide controls" : "Show controls"}
        style={StyleSheet.absoluteFill} onPress={() => setVisible(value => !value)} />
      {visible && (
        <SafeAreaView pointerEvents="box-none" style={styles.overlay}>
          {header}
          <View pointerEvents="box-none" style={styles.center}>
            {skip(-15)}
            {buffering ? <View pointerEvents="none" style={styles.large} /> :
              roundButton(isPlaying ? "Pause" : "Play", () => {
                if (isPlaying) player.pause();
                else {
                  if (duration && player.currentTime >= duration - 0.1) player.replay();
                  else player.play();
                }
              }, isPlaying ? <Pause color="white" fill="white" size={30} /> : <Play color="white" fill="white" size={30} />, true)}
            {skip(15)}
          </View>
          <View style={styles.header} pointerEvents="none">
            <Text style={styles.time}>{clock(currentTime)}</Text>
            <View style={styles.track}>
              <View style={[styles.fill, { width: duration ? `${Math.min(100, 100 * currentTime / duration)}%` : "0%" }]} />
            </View>
            <Text style={styles.time}>{clock(duration)}</Text>
          </View>
        </SafeAreaView>
      )}
      {buffering && (
        <ActivityIndicator pointerEvents="none" style={StyleSheet.absoluteFill} size="large"
          color="white" accessibilityLabel="Buffering" />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#090B10" },
  overlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.18)" },
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: 18, height: 76, gap: 14 },
  title: { flex: 1, textAlign: "center", color: "white", fontWeight: "700", fontSize: 16, textShadowColor: "#000", textShadowRadius: 5 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 24, paddingHorizontal: 16 },
  message: { color: "white", flexShrink: 1 },
  button: { width: 46, height: 46, borderRadius: 23, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(33,39,51,0.86)" },
  large: { width: 68, height: 68, borderRadius: 34 },
  seconds: { position: "absolute", color: "white", fontSize: 11, fontWeight: "700" },
  time: { color: "white", fontSize: 13, fontVariant: ["tabular-nums"] },
  track: { flex: 1, height: 4, borderRadius: 2, backgroundColor: "#ffffff55" },
  fill: { height: 4, borderRadius: 2, backgroundColor: "white" },
});
