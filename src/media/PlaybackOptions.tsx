import AsyncStorage from "@react-native-async-storage/async-storage";
import { useIsFocused } from "@react-navigation/native";
import * as Orientation from "expo-screen-orientation";
import type { VideoPlayer } from "expo-video";
import { Check, Gauge, RotateCw, Smartphone, Tablet } from "lucide-react-native";
import React, { useEffect, useRef, useState } from "react";
import { Platform, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Action, ButtonSurface, Label, layout, report, Sheet } from "../ui";

function speed(player: VideoPlayer, value: number) {
  player.playbackRate = value;
}

export function PlaybackOptions({ player }: { player: VideoPlayer }) {
  const [open, show] = useState(false);
  const [rate, setRate] = useState(player.playbackRate);
  const [lock, setLock] = useState(Orientation.OrientationLock.DEFAULT);
  const original = useRef<Orientation.OrientationLock | undefined>(undefined);
  const focused = useIsFocused();
  useEffect(() => {
    if (!focused || Platform.OS === "web") return;
    let active = true;
    void Orientation.getOrientationLockAsync().then(value => {
      if (active) { original.current = value; setLock(value); }
    }).catch(() => {});
    return () => {
      active = false;
      if (original.current !== undefined) void Orientation.lockAsync(original.current).catch(() => {});
    };
  }, [focused]);

  const rotations = [
    { title: "Auto", value: Orientation.OrientationLock.DEFAULT, icon: RotateCw },
    { title: "Portrait", value: Orientation.OrientationLock.PORTRAIT_UP, icon: Smartphone },
    { title: "Landscape", value: Orientation.OrientationLock.LANDSCAPE, icon: Tablet },
  ];
  return <>
    <ButtonSurface style={styles.button} accessibilityLabel="Playback settings" onPress={() => {
      setRate(player.playbackRate);
      show(true);
    }}>
      <Gauge size={21} color="white" />
    </ButtonSurface>
    {open && <Sheet dense title="Playback settings" close={() => show(false)}>
      <Label strong>Playback speed</Label>
      <View style={[layout.row, styles.options]}>
        {[0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].map(value =>
          <Action small key={value} title={value + "\u00d7"} primary={value === rate} outline={value !== rate}
            icon={value === rate ? Check : Gauge} onPress={() => { speed(player, value); setRate(value); }} />)}
      </View>
      {Platform.OS !== "web" && <>
        <Label strong>Screen orientation</Label>
        <View style={[layout.row, styles.options]}>
          {rotations.map(({ title, value, icon }) =>
            <Action key={title} small title={title} icon={icon} primary={lock === value} outline={lock !== value}
              onPress={() => Orientation.lockAsync(value).then(() => setLock(value)).catch(report)} />)}
        </View>
      </>}
      <Label muted size={13}>Swipe vertically on the left for brightness or the right for volume. Double-tap either side to skip 10 seconds. Hold for double speed.</Label>
    </Sheet>}
  </>;
}

const hintKey = "projectcloud.video.gestures.1";
export function VideoHint() {
  const [visible, show] = useState(false);
  const { top } = useSafeAreaInsets();
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    void AsyncStorage.getItem(hintKey).then(seen => {
      if (!alive || seen) return;
      show(true);
      timer = setTimeout(() => {
        show(false);
        void AsyncStorage.setItem(hintKey, "seen").catch(() => {});
      }, 3200);
    }).catch(() => {});
    return () => { alive = false; clearTimeout(timer); };
  }, []);
  return visible ? <View pointerEvents="none" style={[styles.hint, { top: top + 84 }]}>
    <Text style={styles.text}>Swipe left side for brightness, right for volume</Text>
    <Text style={styles.text}>Double-tap to skip 10s or hold for 2\u00d7</Text>
  </View> : null;
}

const styles = StyleSheet.create({
  button: { width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center", backgroundColor: "#212733da" },
  options: { flexWrap: "wrap", gap: 8, paddingVertical: 8 },
  hint: { position: "absolute", alignSelf: "center", backgroundColor: "#11151dcc", padding: 12, borderRadius: 16, gap: 4, maxWidth: "94%" },
  text: { fontSize: 12, color: "white", textAlign: "center" },
});
