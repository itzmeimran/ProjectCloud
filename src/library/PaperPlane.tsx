import React from "react";
import Svg, { Defs, Ellipse, G, LinearGradient, Path, RadialGradient, Stop } from "react-native-svg";

export function PaperPlane({ dark }: { dark: boolean }) {
  const id = React.useId().replace(/[^a-z0-9]/gi, "");
  const edge = dark ? "#bdf3ff" : "#a2baff";
  return (
    <Svg width="100%" height="100%" viewBox="0 0 172 76" fill="none">
      <Defs>
        <LinearGradient id={id + "trail"} x2="100%" y2="0%">
          <Stop offset="0" stopColor="#8589ff" stopOpacity={0} />
          <Stop offset="0.4" stopColor={dark ? "#88acff" : "#8589ff"} stopOpacity={0.7} />
          <Stop offset="1" stopColor={dark ? "#9be8ff" : "#808aff"} />
        </LinearGradient>
        <RadialGradient id={id + "glow"} cx="50%" cy="50%" r="50%">
          <Stop offset="0" stopColor={dark ? "#78bdff" : "#6168f8"} stopOpacity={0.42} />
          <Stop offset="1" stopColor="#6885ff" stopOpacity={0} />
        </RadialGradient>
        <LinearGradient id={id + "wing"} x1="10%" y1="80%" x2="95%" y2="15%">
          <Stop offset="0" stopColor="#d7dfff" />
          <Stop offset="0.48" stopColor="#979eff" />
          <Stop offset="1" stopColor="#647dff" />
        </LinearGradient>
        <LinearGradient id={id + "fold"} x1="0%" y1="100%" x2="100%" y2="0%">
          <Stop offset="0" stopColor="#8786ff" />
          <Stop offset="0.48" stopColor="#3940ce" />
          <Stop offset="1" stopColor="#425fd6" />
        </LinearGradient>
        <LinearGradient id={id + "front"} x1="5%" y1="80%" x2="100%" y2="20%">
          <Stop offset="0" stopColor="#ecedff" />
          <Stop offset="0.48" stopColor="#b1baff" />
          <Stop offset="1" stopColor="#698fff" />
        </LinearGradient>
      </Defs>
      <Ellipse cx="127" cy={dark ? 31 : 44} rx="44" ry="30" fill={`url(#${id}glow)`} />
      <Path d="M1 62 C25 44 42 58 58 41 C72 24 55 20 49 34 C40 56 81 62 108 44"
        stroke={`url(#${id}trail)`} strokeWidth={1} strokeDasharray={[3, 2.6]} strokeLinecap="round" />
      <G strokeLinejoin="round" strokeWidth={0.55}>
        <Path d="M108 44 L109 27 L164 4 Z" fill={`url(#${id}fold)`} stroke={edge} />
        <Path d="M108 44 L115 34 L123 39 Z" fill="#4b51c9" stroke="#939fff" />
        <Path d="M92 21 L164 4 L109 28 Z" fill={`url(#${id}wing)`} stroke={edge} />
        <Path d="M115 34 L164 4 L131 48 Z" fill={`url(#${id}front)`} stroke={edge} />
        <Path d="M92 21 L109 28 L164 4 L115 34 L131 48" stroke="#f4faff" strokeOpacity={0.85} />
        <Path d="M131 48 L164 4" stroke="#92eaff" strokeOpacity={0.8} strokeWidth={1} />
      </G>
    </Svg>
  );
}
