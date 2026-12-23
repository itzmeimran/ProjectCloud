import {folderIcons} from "./FileTools";
import {useWorkspace} from "../services/workspace";
import React from "react";
import { StyleSheet, Text, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { Archive, File, FileText, Film, Image, Music2, Presentation, Sheet } from "lucide-react-native";
import { fonts, useColors } from "../ui";
import { fileType, formatBadge } from "./fileFormat";
import type { Entry } from "./model";

export const fileTypeStyles = {
  PDF: [FileText, "#d7444c"],
  Video: [Film, "#6454d9"],
  Audio: [Music2, "#6454d9"],
  Presentation: [Presentation, "#bc681f"],
  Spreadsheet: [Sheet, "#18815a"],
  Document: [FileText, "#3074ce"],
  Photo: [Image, "#147cac"],
  Archive: [Archive, "#866040"],
  Other: [File, "#5b708c"],
} as const;

export function FileIcon({ file, size = 56 }: {
  file: {id?:string} & Pick<Entry, "name" | "kind" | "mime">;
  size?: number;
}) {
  const c = useColors();
  const style=useWorkspace(s=>file.kind==="folder" && file.id ? s.personal.styles?.[file.id]:undefined);
  if (file.kind === "folder") {
    if(style){
      const Icon=folderIcons[style.icon]??folderIcons[0];
      return <Icon size={size} color={style.color} fill={style.color+"33"}/>;
    }
    return (
      <Svg width={size} height={size * 42 / 54} viewBox="0 0 54 42">
        <Path fill="#3879db" d="M3 9Q3 3 9 3H20Q23 3 25 6L28 9H44Q50 9 50 15V32H3Z" />
        <Path fill="#d1e6ff" d="M6 17Q6 12 10 12H44Q48 12 48 17V26H6Z" />
        <Path fill="#72abf8" d="M1 21Q0 15 6 15H48Q54 15 53 21L50 34Q49 39 44 39H10Q5 39 4 34Z" />
      </Svg>
    );
  }

  const [Glyph, color] = fileTypeStyles[fileType(file)];
  const badge = formatBadge(file);
  const dark = c.card !== "#ffffff";
  const compact = size < 44;
  const glyphSize = size * 0.34;
  const badgeHeight = Math.round(size * (compact ? 0.38 : 0.31));
  const badgeWidth = Math.min(size * 0.92, Math.max(compact ? 0.72 : 0.55,
    0.17 + badge.length * (compact ? 0.16 : 0.12)) * size);
  const fontSize = Math.min(Math.round(badgeHeight * 0.61), Math.floor((badgeWidth - 2) / (badge.length * 0.8)));
  return (
    <View pointerEvents="none" style={{ height: size, width: size * 0.92 }}>
      <Svg width="100%" height="100%" viewBox="0 0 60 66">
        <Path d="M7 1H31L48 18V59Q48 65 42 65H7Q1 65 1 59V7Q1 1 7 1Z"
          fill={color} fillOpacity={dark ? 0.23 : 0.11} stroke={color} strokeOpacity={0.38} strokeWidth={1.4} />
        <Path d="M31 1V13Q31 18 36 18H48Z" fill={color} fillOpacity={0.4} />
      </Svg>
      <View style={{ position: "absolute", left: size * 0.20, top: size * 0.24 }}>
        <Glyph size={glyphSize} color={dark ? c.ink : color} strokeWidth={1.8} />
      </View>
      <View style={[styles.badge, {
        backgroundColor: color, height: badgeHeight, borderRadius: size * 0.08,
        width: badgeWidth,
      }]}>
        <Text numberOfLines={1} adjustsFontSizeToFit allowFontScaling={false}
          style={[styles.extension, { fontSize, lineHeight: badgeHeight }]}>
          {badge}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: { position: "absolute", bottom: "5%", right: 0, justifyContent: "center" },
  extension: { fontFamily: fonts.heading, color: "white", textAlign: "center", includeFontPadding: false },
});
