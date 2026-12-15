import React from "react";
import Svg, { Path } from "react-native-svg";
export function BrandMark({ size = 32 }: { size?: number }) {
  return (
    <Svg width={size} height={(size * 35) / 40} viewBox="0 0 40 35">
      <Path
        fill="#8586fa"
        d="M4 19a9 9 0 0 1 8-8A11 11 0 0 1 33 13a8 8 0 0 1-1 16H12a9 9 0 0 1-8-10Z"
      />
      <Path fill="#4f46e5" d="m3 22 12-2 9-12q7 2 8 8l-9 13H11q-6 0-8-7Z" />
      <Path fill="#b9d9ff" d="m20 29 12-16q7 1 7 8t-9 8Z" />
    </Svg>
  );
}
