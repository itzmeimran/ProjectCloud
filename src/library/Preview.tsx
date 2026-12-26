import { formatDate } from "../dates";
import { recipientCode } from "../services/recipientCode";
import { restrictExport } from "../services/shareTools";
import { FilePassword } from "./FilePassword";
import {VideoEvents,VideoExtras} from "../media/VideoExtras";
import type {Cue} from "../media/cues";
import { Slideshow } from "../media/Slideshow";
import { PlaybackOptions } from "../media/PlaybackOptions";
import { minimizeVideo, retryVideo } from "../media/videoState";
import { useFullscreenVideo } from "../media/videoSession";
import { FullVideo } from "../media/FloatingVideo";
import { MediaMetadataProvider } from "../media/MediaMetadata";
import { MediaFilmstrip } from "../media/MediaFilmstrip";
import { useConfirmation } from "../ConfirmationSheet";
import { useSharedPreview } from "../media/useSharedPreview";
import { useRemoteOriginal } from "../media/useRemoteOriginal";
import { useLocalOriginal } from "../media/useLocalOriginal";
import { manage } from "../services/library";
import { Lightbox } from "./Lightbox";
import { MediaPager } from "../media/MediaPager";
import React, { useLayoutEffect, useState } from "react";
import { toggleFavorites } from "./favoriteSelection";
import { MediaChrome, MediaOverlay } from "../media/MediaChrome";
import { MediaHeader, VideoMessage } from "../media/VideoControls";
import { SafeAreaView } from "react-native-safe-area-context";
import { FileIcon } from "./FileIcon";
import { LibraryTabs } from "./LibraryTabs";
import { ScrollView, StatusBar, StyleSheet, Text, View } from "react-native";
import { LocalPlayer } from "../media/LocalPlayer";
import { nativeMedia } from "../media/native";
import {
  LockOpen, ChevronLeft,
  ExternalLink,
  Download,
  Ellipsis,
  Heart,
  RotateCcw,
  Share2,
  Trash2,
} from "lucide-react-native";
import { Props } from "../routes";
import { Action, Label, layout, Page, report, useColors } from "../ui";
import { activeFiles, formatSize, isPdf } from "./model";
import { Controls } from "./Controls";
import { PdfPreview } from "./PdfPreview";
import { useWorkspace, workspace } from "../services/workspace";
function Countdown({until}:{until?:number}) {
  const [now, tick] = useState(Date.now);
  React.useEffect(() => {
    if (!until) return;
    const timer = setInterval(() => tick(Date.now()), 250);
    return () => clearInterval(timer);
  }, [until]);
  if (!until) return null;
  const left = Math.max(0, Math.ceil((until - now) / 1000));
  return <View pointerEvents="none" style={{position:"absolute",right:16,top:"16%",backgroundColor:"#101318df",borderRadius:16,paddingVertical:6,paddingHorizontal:12}}>
    <Text style={{color:"white",fontVariant:["tabular-nums"],fontWeight:"600"}}>{Math.floor(left/60)}:{String(left%60).padStart(2,"0")} left</Text>
  </View>;
}

function Watermark({account}:{account?:string}) {
  if(!account)return null;
  return <View pointerEvents="none" style={[StyleSheet.absoluteFill,{alignItems:"center",justifyContent:"space-evenly",zIndex:5}]}>
    {[0,1,2].map(i=><Text key={i} style={{transform:[{rotate:"-24deg"}],fontSize:17,fontWeight:"600",color:"#ffffff99",
      textShadowColor:"#000000aa",textShadowRadius:3,textShadowOffset:{width:1,height:1}}}>{recipientCode(account)}</Text>)}
  </View>;
}
export function Preview({ route, navigation }: Props<"Preview">) {
  const { confirm, confirmation } = useConfirmation();
  const c = useColors(),
    files = useWorkspace((s) => s.files),
    live = React.useMemo(()=>activeFiles(files),[files]),
    neighbors = useWorkspace((s) => s.mediaNeighbors),
    preview = useWorkspace((s) => s.preview),
    selected =
      preview?.id === route.params.id
        ? preview
        : (neighbors?.find((x) => x.id === route.params.id) ??
          live.find((x) => x.id === route.params.id));
  const [reload, setReload] = useState({ id: route.params.id, attempt: 0 });
  const [touchLock,setTouchLock]=useState<string>();
  const [queue,setQueue]=useState<string[]>([]);
  const [subs,setSubs]=useState<{id:string;cues:Cue[]}>();
  const [slideshow, setSlideshow] = useState(false);
  const attempt = reload.id === route.params.id ? reload.attempt : 0;
  const video = useFullscreenVideo(selected);
  const shared = useSharedPreview(selected?.kind === "video" ? undefined : selected, attempt);
  const { file: resolved, pending: sourcePending, failed: sourceFailed, discard, unlock, timedOut, expiresAt } = useRemoteOriginal(
    useLocalOriginal(shared.file),
    attempt,
  );
  // Keep the pager mounted across access checks. Only the resolved photo can
  // supply pixels or actions, including while a password source is starting.
  const waitingForPhoto = selected?.kind === "image" && !resolved && (shared.pending || sourcePending);
  const f = selected?.kind === "video" || waitingForPhoto ? selected : resolved;
  const account = useWorkspace(s=>s.mediaAccount);
  const mark = video.watermark ?? (resolved?.shareOptions?.watermark ? account : undefined);
  React.useEffect(()=>{
    if(timedOut || video.timedOut)navigation.goBack();
  },[timedOut,video.timedOut,navigation]);
  const retrySource = () => {
    discard();
    setReload({ id: route.params.id, attempt: attempt + 1 });
  };
  const [menu, setMenu] = useState<"actions" | "share" | "info" | null>(null);
  const document = !!f && (f.kind === "document" || isPdf(f));
  const pdf = !!f && isPdf(f);
  const inAppPdf = pdf && !!nativeMedia?.pdfPage;
  const originalUri = f?.uri;
  const canOpenOriginal = !!nativeMedia && !!originalUri &&
    (originalUri.startsWith("content://") || (originalUri.startsWith("file://") && !!f?.owner)) &&
    !originalUri.includes(".privateMedia/");
  const filename = f?.name;

  useLayoutEffect(() => {
    if (!document) return;
    navigation.setOptions({
      title: filename,
      headerShadowVisible: false,
      headerRight: () => (
        <Action plain iconOnly icon={Ellipsis} title="More actions" onPress={() => setMenu("actions")} />
      ),
    });
  }, [document, filename, navigation]);

  if (unlock) return <FilePassword key={unlock.sourceId} {...unlock} close={navigation.goBack} />;
  if (!f && route.params.kind === "video")
    return (
      <VideoMessage
        header={<MediaHeader name={selected?.name ?? "Video"} close={navigation.goBack} />}
        loading={shared.pending}
        message="Video unavailable."
        retry={!shared.pending && selected?.shared === "with" ? retrySource : undefined}
      />
    );
  if (!f)
    return (
      <Page>
        <Label>{shared.pending ? "Checking access…" : "File unavailable."}</Label>
        {selected?.shared === "with" && !shared.pending && <Action icon={RotateCcw} title="Retry" onPress={retrySource} />}
        <Action
          icon={ChevronLeft}
          title="Back to library"
          onPress={() => navigation.goBack()}
        />
      </Page>
    );
  const download = () => workspace.transfer("Download", [f])
    .then(() => navigation.navigate("Utility", { page: "Transfers" }))
    .catch(report);
  const openOriginal = () => {
    if (originalUri) nativeMedia?.openExternal(originalUri, f.name.split(".").pop() ?? "").catch(report);
  };
  const actions = menu && (
    <Controls
      items={[f]}
      initial={menu}
      ids={[f.id]}
      parent={f.parent}
      close={() => setMenu(null)}
      done={() => navigation.goBack()}
      transfers={() => navigation.navigate("Utility", { page: "Transfers" })}
    />
  );

  if (f.kind === "video" || f.kind === "image") {
    const items = neighbors?.some(item => item.id === f.id) ? neighbors : [f];
    const cues=subs?.id===f.id?subs.cues:[];
    const available=new Set(items.filter(item=>item.id!==f.id&&item.kind==="video"&&!item.shared&&!item.trashed&&!item.deletionPending&&!item.previewOnly).map(item=>item.id));
    const pending=queue.filter(id=>available.has(id));
    const index = items.findIndex(item => item.id === f.id);
    return (
      <MediaChrome>
        <StatusBar hidden />
        <MediaMetadataProvider id={f.id}>
          <MediaPager details={() => { if (!waitingForPhoto) setMenu("info"); }} dismiss={navigation.goBack} items={items} index={index} select={next => {
            setSubs(undefined);
            setQueue(ids=>ids.filter(id=>id!==next.id));
            useWorkspace.setState({ preview: next });
            navigation.setParams({ id: next.id, kind: next.kind });
            if (!next.previewOnly && next.shared !== "with")
              workspace.tag(next.id, { accessed: Date.now() }).catch(report);
          }}>
            {pager => (
              <>
                {f.kind === "image" ? (
                  <View style={{ flex: 1 }} onTouchStart={slideshow ? () => setSlideshow(false) : undefined}>
                    <Lightbox file={f} photos={items} navigation={navigation} sourceFailed={sourceFailed} waiting={waitingForPhoto}
                      retrySource={retrySource} dismiss={pager.requestClose} menu={menu} open={setMenu} />
                  </View>
                ) : (
                  <View style={{ flex: 1, backgroundColor: "#090B10" }}>
                    {video.failed ? <VideoMessage header={null} message="Could not open this video." retry={retryVideo} />
                      : video.floating ? null : video.player ? <FullVideo player={video.player} />
                      : <VideoMessage header={null} loading message="Opening video" />}
                    {video.player && !video.failed && !video.floating && !f.shared && <VideoEvents key={f.id} player={video.player} cues={cues}
                      next={pending.length && !menu ? ()=>pager.go(items.findIndex(item=>item.id===pending[0])) : undefined}/>}
                    {actions}
                  </View>
                )}
                {items.length > 1 && (
                  <MediaOverlay>
                    <MediaFilmstrip items={items} index={pager.highlight ?? index}
                      pager={slideshow ? { ...pager, go: i => { setSlideshow(false); pager.go(i); } } : pager} />
                  </MediaOverlay>
                )}
                <MediaOverlay>
                  <SafeAreaView edges={["top", "left", "right"]} style={styles.mediaHeader}>
                    <MediaHeader name={f.name} close={pager.requestClose}
                      options={waitingForPhoto ? undefined : f.kind === "image"
                        ? <Slideshow files={items} index={index} go={pager.go} playing={slideshow}
                            play={setSlideshow} blocked={!!menu || sourceFailed} />
                        : video.player && !video.failed ? <PlaybackOptions key={f.id} player={video.player} extras={close=><VideoExtras player={video.player!} files={items} index={index} queue={pending} setQueue={setQueue} captions={cues} setCaptions={value=>setSubs({id:f.id,cues:value})} close={close}/>} lockTouches={()=>setTouchLock(f.id)} /> : undefined}
                      minimize={video.player && !video.failed && selected && !mark && !selected.shared
                        ? () => minimizeVideo(selected, items, navigation.goBack) : undefined}
                      more={waitingForPhoto || f.previewOnly || (f.kind === "video" && f.shared === "with" && !video.player) ? undefined : () => setMenu("actions")} />
                  </SafeAreaView>
                </MediaOverlay>
              </>
            )}
          </MediaPager>
        </MediaMetadataProvider>
        {video.player && touchLock===f.id && <View onStartShouldSetResponder={()=>true}
          style={{position:"absolute",left:0,right:0,top:0,bottom:0,alignItems:"center",justifyContent:"flex-end",paddingBottom:50}}>
          <Action overlay icon={LockOpen} title="Unlock controls" onPress={()=>setTouchLock(undefined)}/>
        </View>}
        <Watermark account={mark}/>
        <Countdown key={video.expiresAt ?? expiresAt} until={video.expiresAt ?? expiresAt}/>
      </MediaChrome>
    );
  }

  if (document) {
    return (
      <SafeAreaView edges={["bottom", "left", "right"]} style={[styles.reader, { backgroundColor: c.card }]}>
        {inAppPdf ? (
          <PdfPreview key={f.id} uri={f.uri} onDownload={f.singleViewConfirmed || f.passwordRevision || restrictExport(f.shareOptions) ? undefined : download} retrySource={retrySource}
            pending={sourcePending} />
        ) : (
          <ScrollView style={{ backgroundColor: c.bg }} contentContainerStyle={styles.documentContent}>
            {f.excerpt ? (
              <View style={[styles.excerpt, { backgroundColor: c.card, borderColor: c.line }]}>
                <Label>{f.excerpt}</Label>
              </View>
            ) : (
              <>
                <FileIcon file={f} size={68} />
                <Label strong center>Preview unavailable</Label>
                <Label size={13} muted center>{formatSize(f.size)}</Label>
              </>
            )}
            <Action
              plain
              icon={canOpenOriginal ? ExternalLink : Download}
              title={canOpenOriginal ? "Open in another app" : "Download file"}
              onPress={canOpenOriginal ? openOriginal : download}
            />
          </ScrollView>
        )}
        {actions}
        <Watermark account={mark}/>
        <Countdown key={expiresAt} until={expiresAt}/>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView
      edges={["bottom"]}
      style={{ flex: 1, backgroundColor: c.card }}
    >
      <Page>
        <Label strong size={24}>
          {f.name}
        </Label>
        <Label muted>
          {formatSize(f.size)} · {formatDate(f.modified)}
        </Label>
        {f.kind === "audio" ? (
          <LocalPlayer key={f.id} file={f} />
        ) : (
          <View
            style={[layout.card, { backgroundColor: c.card, minHeight: 140 }]}
          >
            <FileIcon file={f} />
            <Label>
              {f.excerpt ?? "Content preview unavailable for this file."}
            </Label>
          </View>
        )}
        {f.kind !== "audio" &&
          canOpenOriginal && (
            <Action
              icon={ExternalLink}
              iconPosition="end"
              title="Open original with…"
              onPress={openOriginal}
            />
          )}
        <View style={[layout.row, { justifyContent: "space-between" }]}>
          <Action
            plain
            iconOnly
            title="Download"
            icon={Download}
            onPress={download}
          />
          {f.shared !== "with" && (
            <Action
              plain
              iconOnly
              title="Share"
              icon={Share2}
              onPress={() => setMenu("share")}
            />
          )}
          <Action
            plain
            iconOnly
            selected={f.favorite}
            title={f.favorite ? "Unfavorite" : "Favorite"}
            icon={Heart}
            onPress={() =>
              toggleFavorites([f]).catch(report)
            }
          />
          {f.shared !== "with" && (
            <Action
              plain
              iconOnly
              icon={Trash2}
              title="Move to Trash"
              onPress={() =>
                confirm("trash",
                  "Move to trash?",
                  "You can restore this file from Trash for 30 days before it is permanently deleted.",
                  () =>
                    manage({ type: "trash", ids: [f.id] }, [f])
                      .then(() => navigation.goBack())
                      .catch(report),
                )
              }
            />
          )}
          <Action
            plain
            iconOnly
            title="More actions"
            icon={Ellipsis}
            onPress={() => setMenu("actions")}
          />
        </View>
        {actions}
      </Page>
      <LibraryTabs
        tab={f.shared === "with" ? "Shared" : "Files"}
        onSelect={(tab) =>
          navigation.reset({
            index: 0,
            routes: [{ name: "Workspace", params: { tab } }],
          })
        }
      />
      {confirmation}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  mediaHeader: { position: "absolute", top: 0, left: 0, right: 0, backgroundColor: "rgba(9,11,16,0.64)" },
  reader: { flex: 1 },
  documentContent: { flexGrow: 1, alignItems: "center", justifyContent: "center", gap: 8, padding: 24 },
  excerpt: { width: "100%", maxWidth: 680, borderWidth: 1, borderRadius: 12, padding: 18 },
});
