import React, { useEffect, useState } from "react";
import { AppState, StyleSheet, View } from "react-native";
import { useIsFocused } from "@react-navigation/native";
import { Check, GalleryHorizontal, Pause, Play, Timer } from "lucide-react-native";
import type { Entry } from "../library/model";
import { Action, ButtonSurface, Label, layout, Sheet } from "../ui";
import { nextPhoto } from "./paging";

export function Slideshow({ files, index, go, blocked, playing, play }: {
  files: Entry[]; index: number; go: (index: number, duration: number) => void; blocked: boolean;
  playing: boolean; play: (value: boolean) => void;
}) {
  const [open, show] = useState(false);
  const [seconds, interval] = useState(5);
  const [duration, transition] = useState(480);
  const focused = useIsFocused();
  const next = nextPhoto(files, index);
  useEffect(() => {
    if (!playing || !focused || blocked || open || next < 0) return;
    const timer = setTimeout(() => go(next, duration), seconds * 1000);
    return () => clearTimeout(timer);
  }, [playing, focused, blocked, open, next, index, seconds, go, duration]);
  useEffect(() => {
    const sub = AppState.addEventListener("change", state => { if (state !== "active") play(false); });
    return () => sub.remove();
  }, [play]);
  if (next < 0) return null;
  const Icon = playing ? Pause : GalleryHorizontal;
  return <>
    <ButtonSurface style={styles.button} accessibilityLabel={playing ? "Pause slideshow" : "Slideshow"}
      onPress={() => playing ? play(false) : show(true)}>
      <Icon color="white" size={21} />
    </ButtonSurface>
    {open && <Sheet title="Slideshow" dense close={() => show(false)}>
      <Label muted size={13}>Loop through the photos in this gallery. Videos are skipped.</Label>
      <View style={[layout.row, { gap: 8, flexWrap: "wrap", paddingVertical: 8 }]}>
        {[3, 5, 10].map(n => <Action key={n} small primary={seconds === n} outline={seconds !== n}
          icon={seconds === n ? Check : Timer} title={n + " sec"} onPress={() => interval(n)} />)}
      </View>
      <Label muted size={13}>Transition</Label>
      <View style={[layout.row, { gap: 8, flexWrap: "wrap", paddingVertical: 8 }]}>
        {([["Instant", 0], ["Quick", 220], ["Gentle", 480]] as const).map(([title, ms]) =>
          <Action key={ms} small primary={duration === ms} outline={duration !== ms}
            icon={duration === ms ? Check : GalleryHorizontal} title={title} onPress={() => transition(ms)} />)}
      </View>
      <Action primary title="Start slideshow" icon={Play} iconPosition="end" onPress={() => { show(false); play(true); }} />
    </Sheet>}
  </>;
}

const styles = StyleSheet.create({
  button: { width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center", backgroundColor: "#212733da" },
});
