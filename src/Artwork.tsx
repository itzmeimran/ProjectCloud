import React from "react";
import { View, StyleSheet } from "react-native";
import Svg, {
  Path,
  G,
  Defs,
  Stop,
  RadialGradient,
  Rect,
  LinearGradient,
} from "react-native-svg";
import { useColors } from "./ui";

export function Backdrop() {
  const c = useColors();
  const uid = React.useId().replace(/[^a-z0-9]/gi, "");
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Svg width="100%" height="100%">
        <Defs>
          <RadialGradient id={"sky" + uid} cx="12%" cy="9%" rx="76%" ry="36%">
            <Stop stopColor="#84c4e8" stopOpacity={0.21} />
            <Stop offset="1" stopColor="#84c4e8" stopOpacity={0} />
          </RadialGradient>
          <RadialGradient id={"haze" + uid} cx="94%" cy="72%" rx="86%" ry="48%">
            <Stop stopColor={c.accent} stopOpacity={0.075} />
            <Stop offset="1" stopColor={c.accent} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect width="100%" height="100%" fill={"url(#sky" + uid + ")"} />
        <Rect width="100%" height="100%" fill={"url(#haze" + uid + ")"} />
      </Svg>
    </View>
  );
}
export function ServerStack() {
  return (
    <Svg width={108} height={88} viewBox="0 0 108 88">
      <Defs>
        <LinearGradient id="lid" x2="100%" y2="85%">
          <Stop stopColor="#f4faff" />
          <Stop offset="1" stopColor="#afc8ff" />
        </LinearGradient>
      </Defs>
      {[32, 16, 0].map((y) => (
        <G key={y} transform={"translate(0 " + y + ")"}>
          <Path
            d="M2 22L54 1L106 22L54 44Z"
            fill="url(#lid)"
            stroke="#e3eeff"
          />
          <Path d="M2 22L54 44V54L2 33Z" fill="#273469" stroke="#8394cc" />
          <Path d="M54 44L106 22V33L54 54Z" fill="#849ee0" stroke="#aac0fc" />
          <Path
            d="M8 29L32 39"
            stroke="#0c1737"
            strokeWidth={2.5}
            strokeLinecap="round"
          />
          <Path d="M40 42l2 1" stroke="#6fe3ce" strokeWidth={2} />
          <Path d="M45 44l2 1" stroke="#dae7ff" strokeWidth={2} />
          <Path d="M84 35l12-5M84 37l12-5" stroke="#53699f" strokeWidth={0.8} />
        </G>
      ))}
      <Path
        d="M15 22L54 6L93 22L54 38Z M35 20l30 12M40 18l30 12M45 16l27 11M50 14l23 9M35 24l23-10M38 27l25-12M43 29l26-12M48 31l25-12"
        fill="none"
        stroke="#809bd8"
        strokeWidth={0.75}
      />
      <Path d="M39 22L54 16L69 22L54 29Z" fill="#97b3ed" stroke="#829bd4" />
    </Svg>
  );
}
