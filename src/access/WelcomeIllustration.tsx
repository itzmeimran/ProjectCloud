import React from "react";
import { Animated, StyleSheet, View } from "react-native";
import { FileText, Image, Music } from "lucide-react-native";
import { BrandMark } from "../BrandMark";
import { useColors } from "../ui";
import { useIllustrationLoop } from "./useIllustrationLoop";

export function WelcomeIllustration() {
  const c = useColors();
  const track = useIllustrationLoop();
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={styles.stage}>
      <View style={[styles.halo, { backgroundColor: c.tint }]} />
      {[FileText, Image, Music].map((Icon, index) => {
        const side = index - 1;
        const start = 0.08 + index * 0.05;
        const times = [0, start, start + 0.26, 0.8, 0.98, 1];
        return (
          <Animated.View key={index} style={[styles.file, { backgroundColor: c.card, borderColor: c.line,
            opacity: track([start, start + 0.07, 0.9, 0.98], [0, 1, 1, 0]),
            transform: [
              { translateX: track(times, [0, 0, side * 59, side * 59, 0, 0]) },
              { translateY: track(times, [15, 15, side ? -28 : -54, side ? -28 : -54, 15, 15]) },
              { rotate: side * 14 + "deg" },
            ],
          }]}>
            <Icon size={22} color={["#605AE2", "#178477", "#CB5876"][index]} />
          </Animated.View>
        );
      })}
      <Animated.View style={{ transform: [{ translateY: track([0, 0.42, 0.8, 1], [0, 20, 20, 0]) }] }}>
        <BrandMark centered size={108} />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  stage: { alignSelf: "center", width: 196, height: 172, alignItems: "center", justifyContent: "center" },
  halo: { position: "absolute", width: 150, height: 150, borderRadius: 75 },
  file: { position: "absolute", width: 40, height: 46, borderRadius: 11, borderWidth: 1,
    alignItems: "center", justifyContent: "center" },
});
