import {SleepTimer} from "./SleepTimer";
import {nativeMedia} from "./native";
import {useVideoSession} from "./videoState";
import {useWorkspace} from "../services/workspace";
import {notify} from "../feedback";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useIsFocused } from "@react-navigation/native";
import * as Orientation from "expo-screen-orientation";
import type { VideoPlayer } from "expo-video";
import { Camera,Lock,PictureInPicture2, Check, Gauge, RotateCw, Smartphone, Tablet } from "lucide-react-native";
import React, { useEffect, useRef, useState } from "react";
import { Platform, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Action, ButtonSurface, Label, layout, report, Sheet } from "../ui";

function speed(player: VideoPlayer, value: number) {
  player.playbackRate = value;
}

export function PlaybackOptions({ player,extras,lockTouches }: { player: VideoPlayer;extras?:(close:()=>void)=>React.ReactNode;lockTouches:()=>void }) {
  const hdr=useVideoSession(s=>s.hdrSurface);
  const system=useVideoSession(s=>s.systemPip);
  const shared=useVideoSession(s=>s.request?.file.shared==="with");
  const lockEnabled=useWorkspace(s=>s.lockMinutes>=0);
  const tag=useVideoSession(s=>s.surfaceTag);
  const [tracks,setTracks]=useState<number[]>([]);
  const [quality,selectQuality]=useState(0);
  const [saving,setSaving]=useState(false);
  async function save(){
    if(!nativeMedia?.saveFrame || saving)return;
    setSaving(true);
    try {
      const [frame]=await player.generateThumbnailsAsync([player.currentTime],{maxWidth:3840,maxHeight:2160});
      if(!frame)throw Error("Could not capture this frame.");
      try{await nativeMedia.saveFrame(frame)}finally{frame.release()}
      show(false);notify("Frame saved to Pictures/ProjectCloud");
    }catch(e){show(false);report(e)}finally{setSaving(false)}
  }
  const [open, show] = useState(false);
  const [rate, setRate] = useState(player.playbackRate);
  const [lock, setLock] = useState(Orientation.OrientationLock.DEFAULT);
  const original = useRef<Orientation.OrientationLock | undefined>(undefined);
  const focused = useIsFocused();
  useEffect(() => {
    if (!focused || Platform.OS === "web") return;
    let active = true;
    void Orientation.getOrientationLockAsync().then(value => {
      if (active) { original.current = value; setLock(value); }
    }).catch(() => {});
    return () => {
      active = false;
      if (original.current !== undefined) void Orientation.lockAsync(original.current).catch(() => {});
    };
  }, [focused]);

  const rotations = [
    { title: "Auto", value: Orientation.OrientationLock.DEFAULT, icon: RotateCw },
    { title: "Portrait", value: Orientation.OrientationLock.PORTRAIT_UP, icon: Smartphone },
    { title: "Landscape", value: Orientation.OrientationLock.LANDSCAPE, icon: Tablet },
  ];
  return <>
    <ButtonSurface style={styles.button} accessibilityLabel="Playback settings" onPress={() => {
      setRate(player.playbackRate);
      if(tag)void nativeMedia?.videoQuality?.(tag,-1).then(setTracks).catch(()=>setTracks([]));
      show(true);
    }}>
      <Gauge size={21} color="white" />
    </ButtonSurface>
    {open && <Sheet dense title="Playback settings" close={() => show(false)}>
      <Label strong>Playback speed</Label>
      <View style={[layout.row, styles.options]}>
        {[0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].map(value =>
          <Action small key={value} title={value + "\u00d7"} primary={value === rate} outline={value !== rate}
            icon={value === rate ? Check : Gauge} onPress={() => { speed(player, value); setRate(value); }} />)}
      </View>
      {Platform.OS !== "web" && <>
        <Label strong>Screen orientation</Label>
        <View style={[layout.row, styles.options]}>
          {rotations.map(({ title, value, icon }) =>
            <Action key={title} small title={title} icon={icon} primary={lock === value} outline={lock !== value}
              onPress={() => Orientation.lockAsync(value).then(() => setLock(value)).catch(report)} />)}
        </View>
      </>}
      {tracks.length>1 && tag ? <><Label strong>Maximum playback resolution</Label>
        <View style={[layout.row,styles.options]}>{[0,...tracks].map(h=>
          <Action key={h} small icon={quality===h?Check:Gauge} title={h?h+"p":"Auto"} primary={quality===h}
            onPress={()=>nativeMedia?.videoQuality?.(tag,h).then(()=>selectQuality(h)).catch(report)}/>)}</View></>:
          <Label muted size={13}>Original quality {tracks.length?tracks[0]+"p":""}</Label>}
      {open && !shared && extras?.(()=>show(false))}
      {Platform.OS==="android"&&<Action small outline icon={Tablet} title={hdr?"HDR surface on":"Use HDR surface"} onPress={()=>{show(false);useVideoSession.setState({hdrSurface:!hdr})}}/>}
      <SleepTimer player={player}/>
      <View style={[layout.row,styles.options]}>
        <Action small outline title="Lock controls" icon={Lock} onPress={()=>{show(false);lockTouches()}}/>
        {!shared && Platform.OS==="android" && Number(Platform.Version)>=29 && !!nativeMedia?.saveFrame &&
          <Action small outline title="Save frame" disabled={saving} icon={Camera} onPress={save}/>}
        {!shared && !lockEnabled && Platform.OS==="android" && Number(Platform.Version)>=26 && !!nativeMedia?.saveFrame &&
          <Action small outline title={system?"Auto PiP on":"Auto PiP off"} primary={!!system} icon={PictureInPicture2}
          onPress={()=>useVideoSession.setState({systemPip:!system})}/>}
      </View>
      <Label muted size={13}>Swipe vertically on the left for brightness or the right for volume. Double-tap either side to skip 10 seconds. Hold for double speed.</Label>
    </Sheet>}
  </>;
}

const hintKey = "projectcloud.video.gestures.1";
export function VideoHint() {
  const [visible, show] = useState(false);
  const { top } = useSafeAreaInsets();
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    void AsyncStorage.getItem(hintKey).then(seen => {
      if (!alive || seen) return;
      show(true);
      timer = setTimeout(() => {
        show(false);
        void AsyncStorage.setItem(hintKey, "seen").catch(() => {});
      }, 3200);
    }).catch(() => {});
    return () => { alive = false; clearTimeout(timer); };
  }, []);
  return visible ? <View pointerEvents="none" style={[styles.hint, { top: top + 84 }]}>
    <Text style={styles.text}>Swipe left side for brightness, right for volume</Text>
    <Text style={styles.text}>Double-tap to skip 10s or hold for 2\u00d7</Text>
  </View> : null;
}

const styles = StyleSheet.create({
  button: { width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center", backgroundColor: "#212733da" },
  options: { flexWrap: "wrap", gap: 8, paddingVertical: 8 },
  hint: { position: "absolute", alignSelf: "center", backgroundColor: "#11151dcc", padding: 12, borderRadius: 16, gap: 4, maxWidth: "94%" },
  text: { fontSize: 12, color: "white", textAlign: "center" },
});
