import React from "react";
import { Animated, StyleSheet, View } from "react-native";
import { Check } from "lucide-react-native";
import Svg, { Circle, Path, Rect } from "react-native-svg";
import { BrandMark } from "../BrandMark";
import { useColors } from "../ui";
import { useIllustrationLoop } from "./useIllustrationLoop";

const photos = [
  { x: -54, tilt: -10, sky: "#FFE1D2", ridge: "#F5A28F", hills: "#B85473" },
  { x: 0, tilt: 0, sky: "#CDE6FF", ridge: "#94AEF6", hills: "#5463CF" },
  { x: 54, tilt: 10, sky: "#CAEFE8", ridge: "#71C7BA", hills: "#247F89" },
];

export function BackupIllustration() {
  const c = useColors();
  const track = useIllustrationLoop();

  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={{ width: 196, height: 172, alignItems: "center", justifyContent: "center" }}>
      <View style={{ width: 150, height: 150, borderRadius: 75, backgroundColor: c.tint }} />
      {photos.map(({ x, tilt, sky, ridge, hills }, index) => {
        const start = 0.1 + index * 0.15;
        const flight = [start, start + 0.06, start + 0.17, start + 0.24];
        const photo = (
          <View style={[styles.frame, { backgroundColor: c.card, borderColor: c.line }]}>
            <Svg width={42} height={37} viewBox="0 0 42 37">
              <Rect width={42} height={37} fill={sky} />
              <Circle cx={index === 1 ? 30 : 11} cy={10} r={5} fill="#FFF5CE" />
              <Path d="M0 25L13 13L24 24L34 12L42 22V37H0Z" fill={ridge} />
              <Path d="M0 25Q11 20 22 27T42 24V37H0Z" fill={hills} />
            </Svg>
          </View>
        );
        const y = x === 0 ? 39 : 47;
        return (
          <React.Fragment key={sky}>
            <View style={{ position: "absolute", transform: [
              { translateX: x }, { translateY: y }, { rotate: tilt + "deg" },
            ] }}>{photo}</View>
            {/* Only a copy travels up. The original stays in the library. */}
            <Animated.View style={{ position: "absolute",
              opacity: track(flight, [0, 1, 1, 0]),
              transform: [
                { translateX: track(flight, [x, x * 0.94, x * 0.35, 0]) },
                { translateY: track(flight, [y, y - 21, -24, -46]) },
                { scale: track(flight, [1, 0.78, 0.46, 0.18]) },
              ],
            }}>{photo}</Animated.View>
          </React.Fragment>
        );
      })}
      <Animated.View style={{ position: "absolute", top: 0, transform: [
        { scale: track([0.3, 0.34, 0.4, 0.49, 0.55, 0.64, 0.72], [1, 1.05, 1, 1.05, 1, 1.09, 1]) },
      ] }}>
        <BrandMark centered size={92} />
        <Animated.View style={[styles.check, { borderColor: c.card,
          opacity: track([0.63, 0.68, 0.92, 0.99], [0, 1, 1, 0]),
          transform: [{ scale: track([0.63, 0.7, 0.75, 0.92, 0.99], [0.5, 1.12, 1, 1, 0.7]) }],
        }]}>
          <Check size={16} strokeWidth={3} color="white" />
        </Animated.View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { padding: 4, borderRadius: 10, borderWidth: 1, shadowColor: "#18215B",
    shadowOpacity: 0.12, shadowRadius: 6, shadowOffset: { width: 0, height: 4 } },
  check: { position: "absolute", bottom: 3, right: 1, width: 28, height: 28, borderRadius: 14,
    alignItems: "center", justifyContent: "center", borderWidth: 2, backgroundColor: "#138565" },
});
