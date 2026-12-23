import React, { useEffect, useState } from "react";
import { fonts } from "../fonts";
import { Animated, Easing, Platform, StatusBar, StyleSheet, Text, View } from "react-native";
import { LinearGradient as ShineGradient } from "expo-linear-gradient";
import Svg, { Defs, LinearGradient, Path, Stop } from "react-native-svg";

const trackWidth = 106;
const shineWidth = 40;

export function StartupSplash({
  fontsLoaded,
  reduceMotion,
  progress,
  onComplete,
}: {
  fontsLoaded: boolean;
  reduceMotion: boolean;
  progress: number;
  onComplete: () => void;
}) {
  const complete = progress === 1;
  const [fill] = useState(() => new Animated.Value(progress));
  const [shineX] = useState(() => new Animated.Value(-shineWidth));

  useEffect(() => {
    if (reduceMotion) return;
    shineX.setValue(-shineWidth);
    const shine = Animated.loop(
      Animated.timing(shineX, {
        toValue: trackWidth,
        duration: 1100,
        easing: Easing.linear,
        isInteraction: false,
        useNativeDriver: Platform.OS !== "web",
      }),
    );
    shine.start();
    return () => shine.stop();
  }, [reduceMotion, shineX]);

  useEffect(() => {
    if (reduceMotion) {
      fill.setValue(progress);
      if (!complete) return;
      let frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(onComplete);
      });
      return () => cancelAnimationFrame(frame);
    }
    const advance = Animated.timing(fill, {
      toValue: progress,
      duration: 160,
      easing: Easing.out(Easing.cubic),
      isInteraction: false,
      useNativeDriver: false,
    });
    advance.start(({ finished }) => { if (finished && complete) onComplete(); });
    return () => advance.stop();
  }, [complete, fill, onComplete, progress, reduceMotion]);

  return (
    <View style={styles.screen}>
      <StatusBar barStyle="dark-content" />
      <View style={styles.content}>
        <Svg width={90} height={68} viewBox="0 0 90 68" accessible={false}>
          <Defs>
            <LinearGradient id="cloud-face" x1="23%" y1="12%" x2="82%" y2="95%">
              <Stop offset="0" stopColor="#E8EFFF" />
              <Stop offset="0.5" stopColor="#C6D2FF" />
              <Stop offset="1" stopColor="#8A9EF1" />
            </LinearGradient>
            <LinearGradient id="cloud-edge" x1="15%" y1="0%" x2="73%" y2="100%">
              <Stop offset="0" stopColor="#B6C5FC" />
              <Stop offset="1" stopColor="#556BE2" />
            </LinearGradient>
          </Defs>
          <Path
            fill="url(#cloud-edge)"
            d="M4 50c1 11 8 17 19 16l48-7c14-2 23-16 17-29l-3-5L4 50Z"
          />
          <Path
            fill="url(#cloud-face)"
            d="M20 60C8 62 1 54 2 44c0-8 5-14 13-18C17 13 26 3 39 1c12-2 21 4 24 15 10-5 18-1 22 8 6 13-3 26-16 29L20 60Z"
          />
          <Path
            d="M5 54c4 5 9 7 15 6l49-7c12-2 20-12 18-23"
            fill="none"
            stroke="#E3EBFF"
            strokeOpacity={0.75}
          />
        </Svg>
        <Text style={[styles.title, fontsLoaded && styles.brandFont]}>ProjectCloud</Text>
        <View
          accessibilityRole="progressbar"
          accessibilityLabel={complete ? "ProjectCloud ready" : "Loading ProjectCloud"}
          accessibilityState={{ busy: !complete }}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress * 100)}
          style={styles.track}
        >
          <Animated.View style={[styles.indicator, { width: Animated.multiply(fill, trackWidth) }]}>
            {!reduceMotion && (
              <Animated.View style={[styles.shine, { transform: [{ translateX: shineX }] }]}>
                <ShineGradient
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                  colors={["#FFFFFF00", "#FFFFFFCC", "#FFFFFF00"]}
                  style={StyleSheet.absoluteFill}
                />
              </Animated.View>
            )}
          </Animated.View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: "#F5F7F9",
    alignItems: "center",
    justifyContent: "center",
  },
  content: {
    alignItems: "center",
    marginTop: 32,
  },
  title: {
    marginTop: 12,
    color: "#0B1427",
    fontSize: 23,
    lineHeight: 30,
    letterSpacing: -0.8,
    fontWeight: "700",
  },
  brandFont: {
    fontFamily: fonts.bold,
    fontWeight: "normal",
  },
  track: {
    width: trackWidth,
    height: 3,
    borderRadius: 2,
    overflow: "hidden",
    marginTop: 27,
    backgroundColor: "#DFDDFF",
  },
  indicator: {
    overflow: "hidden",
    height: "100%",
    borderRadius: 2,
    backgroundColor: "#5040F9",
  },
  shine: {
    position: "absolute",
    left: 0,
    top: 0,
    bottom: 0,
    width: shineWidth,
  },
});
