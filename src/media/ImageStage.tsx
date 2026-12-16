import { RotateCcw, RotateCw, Expand } from "lucide-react-native";
import { useImagePreview } from "./useImagePreview";
import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  PanResponder,
  View,
  useWindowDimensions,
} from "react-native";
import type { ImageSourcePropType, GestureResponderEvent } from "react-native";
import { Action, Label, layout } from "../ui";

function distance(e: GestureResponderEvent) {
  const [a, b] = e.nativeEvent.touches;
  return b ? Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY) : 0;
}
export function ImageStage({
  source,
  owner,
  file,
  version,
  name,
  step,
}: {
  source: ImageSourcePropType;
  owner: string;
  file: string;
  version: string;
  name: string;
  step: (n: number) => void;
}) {
  const { width, height } = useWindowDimensions();
  const [error, setError] = useState(false),
    [attempt, retry] = useState(0);
  const [scale, zoom] = useState(1),
    [angle, rotate] = useState(0),
    [offset, pan] = useState({ x: 0, y: 0 });
  const start = useRef({ distance: 0, scale: 1, x: 0, y: 0, pinched: false }),
    tap = useRef(0);
  function reset() {
    zoom(1);
    pan({ x: 0, y: 0 });
  }
  const [original, setOriginal] = useState(false);
  const uri =
    typeof source === "object" && "uri" in source ? source.uri : undefined;
  const small = useImagePreview(
    owner,
    file,
    version,
    uri,
    256,
    !original,
    attempt,
  );
  const large = useImagePreview(
    owner,
    file,
    version,
    uri,
    1024,
    !original,
    attempt,
  );
  const sourceKey = JSON.stringify(source);
  useEffect(() => {
    reset();
    rotate(0);
    setOriginal(false);
    setError(false);
  }, [name, sourceKey]);
  const responder = PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onPanResponderGrant: (e) => {
      start.current = {
        distance: distance(e),
        scale,
        x: offset.x,
        y: offset.y,
        pinched: false,
      };
    },
    onPanResponderMove: (e, g) => {
      const current = distance(e),
        s = start.current;
      if (current) {
        s.pinched = true;
        if (!s.distance) s.distance = current;
        zoom(Math.min(5, Math.max(1, (s.scale * current) / s.distance)));
      } else if (scale > 1 && !s.pinched) {
        const clamp = (v: number, limit: number) =>
          Math.max(-limit, Math.min(v, limit));
        pan({
          x: clamp(s.x + g.dx, (width * (scale - 1)) / 2),
          y: clamp(s.y + g.dy, (height * (scale - 1)) / 2),
        });
      }
    },
    onPanResponderRelease: (_, g) => {
      if (start.current.pinched) return;
      if (
        scale === 1 &&
        Math.abs(g.dx) > 60 &&
        Math.abs(g.dx) > Math.abs(g.dy)
      ) {
        step(g.dx < 0 ? 1 : -1);
        return;
      }
      if (Math.abs(g.dx) + Math.abs(g.dy) < 12) {
        if (Date.now() - tap.current < 320) {
          if (scale > 1) reset();
          else zoom(2);
        }
        tap.current = Date.now();
      }
    },
  });
  const failure = (
    <>
      <Label>Image unavailable.</Label>
      <Action
        icon={RotateCcw} title="Retry"
        onPress={() => {
          setError(false);
          retry(attempt + 1);
        }}
      />
    </>
  );
  return (
    <View style={{ flex: 1 }}>
      <View
        style={{ flex: 1, overflow: "hidden" }}
        {...(error ? {} : responder.panHandlers)}
      >
        {large.pending && !small.image ? (
          <ActivityIndicator style={{ flex: 1 }} />
        ) : error ? (
          failure
        ) : (
          <Image
            key={attempt}
            accessibilityLabel={name}
            source={original ? source : (large.image ?? small.image ?? source)}
            resizeMethod="resize"
            resizeMode="contain"
            onError={() => setError(true)}
            style={{
              width: "100%",
              height: "100%",
              transform: [
                { translateX: offset.x },
                { translateY: offset.y },
                { rotate: `${angle}deg` },
                { scale },
              ],
            }}
          />
        )}
      </View>
      <View style={[layout.row, { flexWrap: "wrap" }]}>
        <Action
          icon={RotateCw} title="Rotate"
          onPress={() => {
            rotate((angle + 90) % 360);
            reset();
          }}
        />
        {!original && (
          <Action icon={Expand} title="View original" onPress={() => setOriginal(true)} />
        )}
      </View>
    </View>
  );
}
