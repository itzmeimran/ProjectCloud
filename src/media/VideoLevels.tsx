import React, { useContext, useEffect, useState } from "react";
import { Animated, AppState, Platform, StyleSheet, Text, View } from "react-native";
import { useIsFocused } from "@react-navigation/native";
import { requireOptionalNativeModule } from "expo";
import type { VideoPlayer } from "expo-video";
import { Sun, Volume1, Volume2, VolumeX } from "lucide-react-native";
import { useReducedMotion } from "../useMotionPreference";
import { RegisterLevels } from "./MediaPager";
import { videoLevel, type VideoLevel } from "./paging";

// Older development clients may not have the module yet. Dim the video locally there.
const screen = requireOptionalNativeModule<typeof import("expo-brightness")>("ExpoBrightness");

function setVolume(player: VideoPlayer, value: number) {
  player.volume = value;
  if (value > 0 && player.muted) player.muted = false;
}

export function VideoLevels({ player }: { player: VideoPlayer }) {
  const register = useContext(RegisterLevels);
  const focused = useIsFocused();
  const reduced = useReducedMotion();
  const [opacity] = useState(() => new Animated.Value(0));
  const [dimming] = useState(() => new Animated.Value(0));
  const [meter, show] = useState<{ control: VideoLevel; value: number }>();

  useEffect(() => {
    if (!focused) return;
    let initial: number | undefined;
    let hide: ReturnType<typeof setTimeout> | undefined;
    let brightness = 1;
    let original: number | undefined;
    let automatic = false;
    let changed = false;
    let generation = 0;
    const native = Platform.OS !== "web" && screen;
    const driver = Platform.OS !== "web";

    async function read() {
      if (!native) return;
      const request = ++generation;
      try {
        const [value, system] = await Promise.all([
          native.getBrightnessAsync(),
          Platform.OS === "android" ? native.isUsingSystemBrightnessAsync() : false,
        ]);
        if (generation !== request || changed) return;
        original = brightness = value;
        automatic = system;
      } catch {
        original = undefined;
      }
    }

    function restore() {
      generation++;
      initial = undefined;
      clearTimeout(hide);
      opacity.stopAnimation();
      opacity.setValue(0);
      dimming.setValue(0);
      if (native && changed && original !== undefined) {
        const reset = automatic ? native.restoreSystemBrightnessAsync() : native.setBrightnessAsync(original);
        void reset.catch(() => {});
      }
      changed = false;
      brightness = 1;
      original = undefined;
    }

    void read();
    const subscription = AppState.addEventListener("change", state => {
      if (state === "active") void read();
      else restore();
    });

    register({
      move(control, dy, height) {
        if (initial === undefined) {
          clearTimeout(hide);
          initial = control === "brightness" ? brightness : player.muted ? 0 : player.volume;
          Animated.timing(opacity, { toValue: 1, duration: reduced ? 0 : 105, useNativeDriver: driver }).start();
        }
        const value = videoLevel(control, initial, dy, height);
        if (control === "volume") {
          setVolume(player, value);
        } else {
          brightness = value;
          changed = true;
          if (native && original !== undefined) {
            const request = generation;
            void native.setBrightnessAsync(value).catch(() => {
              if (request === generation) dimming.setValue(1 - brightness);
            });
          } else dimming.setValue(1 - value);
        }
        show({ control, value });
      },
      end() {
        initial = undefined;
        clearTimeout(hide);
        hide = setTimeout(() => {
          Animated.timing(opacity, { toValue: 0, duration: reduced ? 0 : 180, useNativeDriver: driver }).start();
        }, 480);
      },
    });
    return () => {
      register();
      subscription.remove();
      restore();
    };
  }, [player, register, focused, opacity, dimming, reduced]);

  const left = meter?.control === "brightness";
  const Icon = left ? Sun : !meter?.value ? VolumeX : meter.value < 0.5 ? Volume1 : Volume2;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: "black", opacity: dimming }]} />
      {meter && (
        <Animated.View style={[styles.meter, left ? { left: 22 } : { right: 22 }, {
          opacity, transform: [{ translateX: opacity.interpolate({ inputRange: [0, 1], outputRange: [left ? -8 : 8, 0] }) }],
        }]}>
          <Icon size={19} color="white" />
          <View style={styles.track}>
            <View style={[styles.fill, { height: `${meter.value * 100}%` }]} />
          </View>
          <Text style={styles.text}>{Math.round(meter.value * 100)}%</Text>
        </Animated.View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  meter: { position: "absolute", top: "50%", marginTop: -80, height: 160, width: 48, borderRadius: 24,
    backgroundColor: "rgba(15,18,26,0.84)", alignItems: "center", justifyContent: "center", gap: 10 },
  track: { width: 5, height: 82, borderRadius: 3, backgroundColor: "#ffffff36", justifyContent: "flex-end" },
  fill: { backgroundColor: "#e0e4ff", borderRadius: 3 },
  text: { fontSize: 11, color: "white", fontWeight: "600", fontVariant: ["tabular-nums"] },
});
