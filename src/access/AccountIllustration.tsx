import React from "react";
import { Animated, StyleSheet, View } from "react-native";
import { Plus } from "lucide-react-native";
import Svg, { Path } from "react-native-svg";
import { useColors } from "../ui";
import { useIllustrationLoop } from "./useIllustrationLoop";

export function AccountIllustration({ register }: { register: boolean }) {
  const c = useColors();
  const track = useIllustrationLoop();
  return (
    <View style={[styles.stage, { backgroundColor: c.tint }]} pointerEvents="none"
      accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {register ? (
        <>
          <Animated.View style={[styles.profile, { backgroundColor: c.card, borderColor: c.line,
            transform: [{ translateY: track([0, 0.3, 0.8, 1], [3, -2, -2, 3]) }],
          }]}>
            <View style={styles.head} />
            <View style={styles.shoulders} />
          </Animated.View>
          <Animated.View style={[styles.add, { borderColor: c.card,
            transform: [
              { scale: track([0, 0.2, 0.4, 0.48, 0.82, 1], [0.7, 0.7, 1.12, 1, 1, 0.7]) },
              { rotate: track([0, 0.2, 0.44, 0.82, 1], [0, 0, 1, 1, 0])
                .interpolate({ inputRange: [0, 1], outputRange: ["-90deg", "0deg"] }) },
            ],
          }]}>
            <Plus size={18} color="white" strokeWidth={3} />
          </Animated.View>
        </>
      ) : (
        <>
          <Animated.View style={{ position: "absolute", top: 19, transform: [
            { translateY: track([0, 0.18, 0.32, 0.8, 0.96, 1], [0, 0, -10, -10, 0, 0]) },
          ] }}>
            <Svg width={44} height={42} viewBox="0 0 44 42">
              <Path d="M6 38V20a16 16 0 0 1 32 0v5" stroke="#8989F7" strokeWidth={7}
                strokeLinecap="round" fill="none" />
            </Svg>
          </Animated.View>
          <View style={styles.lock}>
            <Animated.View style={{ alignItems: "center", transform: [
              { rotate: track([0, 0.07, 0.2, 0.8, 0.98, 1], [0, 0, 1, 1, 0, 0])
                .interpolate({ inputRange: [0, 1], outputRange: ["0deg", "90deg"] }) },
            ] }}>
              <View style={styles.keyhole} />
              <View style={styles.stem} />
            </Animated.View>
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  stage: { alignSelf: "center", width: 92, height: 92, borderRadius: 46, alignItems: "center", justifyContent: "center" },
  profile: { width: 60, height: 60, borderRadius: 30, borderWidth: 2, alignItems: "center", overflow: "hidden" },
  head: { marginTop: 9, width: 22, height: 22, borderRadius: 11, backgroundColor: "#8989F7" },
  shoulders: { marginTop: 4, width: 48, height: 40, borderRadius: 22, backgroundColor: "#605AE2" },
  add: { position: "absolute", right: 7, bottom: 9, width: 30, height: 30, borderRadius: 15,
    backgroundColor: "#4844B9", borderWidth: 2, alignItems: "center", justifyContent: "center" },
  lock: { position: "absolute", top: 40, width: 54, height: 38, borderRadius: 11,
    backgroundColor: "#605AE2", alignItems: "center", justifyContent: "center" },
  keyhole: { width: 11, height: 11, borderRadius: 6, backgroundColor: "white" },
  stem: { width: 5, height: 10, marginTop: -3, borderRadius: 3, backgroundColor: "white" },
});
