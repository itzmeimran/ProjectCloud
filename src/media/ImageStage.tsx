import { useImagePreview } from "./useImagePreview";
import React, { useEffect, useRef, useState } from "react";
import {
  Image,
  Modal,
  PanResponder,
  Pressable,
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
  const [open, setOpen] = useState(false),
    [error, setError] = useState(false),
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
  const small = useImagePreview(owner, file, version, uri, 256, true);
  const large = useImagePreview(
    owner,
    file,
    version,
    uri,
    1024,
    open && !original,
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
        title="Retry"
        onPress={() => {
          setError(false);
          retry(attempt + 1);
        }}
      />
    </>
  );
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`View ${name} full screen`}
        onPress={() => setOpen(true)}
      >
        {error ? (
          failure
        ) : (
          <Image
            key={attempt}
            source={small ?? source}
            resizeMethod="resize"
            resizeMode="contain"
            onError={() => setError(true)}
            style={{ width: "100%", height: 300 }}
          />
        )}
      </Pressable>
      <Modal
        visible={open}
        onRequestClose={() => setOpen(false)}
        supportedOrientations={["portrait", "landscape"]}
      >
        <View
          style={{ flex: 1, backgroundColor: "#101724", paddingVertical: 32 }}
        >
          <View
            style={{ flex: 1, overflow: "hidden" }}
            {...responder.panHandlers}
          >
            {error ? (
              failure
            ) : (
              <Image
                source={original ? source : (large ?? small ?? source)}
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
            <Action title="Previous" onPress={() => step(-1)} />
            <Action title="Next" onPress={() => step(1)} />
            <Action
              title="Rotate"
              onPress={() => {
                rotate((angle + 90) % 360);
                reset();
              }}
            />
            {!original && (
              <Action title="View original" onPress={() => setOriginal(true)} />
            )}
            <Action title="Close" onPress={() => setOpen(false)} />
          </View>
        </View>
      </Modal>
    </>
  );
}
