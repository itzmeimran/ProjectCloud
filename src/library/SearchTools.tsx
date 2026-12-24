import {requireOptionalNativeModule} from "expo-modules-core";
import { months } from "../dates";
import {nativeMedia} from "../media/native";
import {readAsStringAsync} from "expo-file-system/legacy";
import React, { useState, useEffect } from "react";
import { ScrollView, Text, TextInput, View } from "react-native";
import { Calendar, Images, HardDrive, Bookmark, Search, MapPin, X, Video, ChevronLeft, ChevronRight } from "lucide-react-native";
import { Action, ButtonSurface, Label, layout, Sheet, report, useColors } from "../ui";
import { personalize, useWorkspace } from "../services/workspace";
import { photoLocation } from "../services/libraryQueue";
import { useLibraryRevision, visitedEntries } from "../services/library";
import type { Criteria } from "./Browse";
import type { Entry } from "./model";

export const SearchTerm = React.createContext("");
export function Match({ name }: { name: string }) {
  const term = React.useContext(SearchTerm).trim();
  const i = name.toLowerCase().indexOf(term.toLowerCase());
  return !term || i < 0 ? (
    <>{name}</>
  ) : (
    <>
      {name.slice(0, i)}
      <Text style={{ backgroundColor: "#ffe292", color: "#262025" }}>{name.slice(i, i + term.length)}</Text>
      {name.slice(i + term.length)}
    </>
  );
}
type Located = { file: Entry; place: string };
function Places({ close, open }: { close: () => void; open: (f: Entry) => void }) {
  const owner = useWorkspace((s) => s.mediaAccount);
  const [list, set] = useState<Located[]>([]);
  const [status, message] = useState("Checking photo locations…");
  const [query, search] = useState("");
  const [limit, more] = useState(30);
  const c = useColors();
  useEffect(() => {
    if (!owner) return;
    const controller = new AbortController();
    const { signal } = controller;
    async function scan(account: string) {
      const jobs = useWorkspace
        .getState()
        .jobs.filter((j) => j.status === "Complete" && j.file.kind === "image" && !j.file.shared);
      const found: Located[] = [];
      const indexed = new Set<string>();
      for (let i = 0; i < jobs.length && !signal.aborted; i += 50) {
        const chunk = jobs.slice(i, i + 50);
        const rows = await visitedEntries(
          account,
          chunk.map((j) => j.file.id),
          signal,
        );
        for (const j of chunk) {
          if (signal.aborted) return;
          const file = rows.find((f) => f.id === j.file.id);
          if (!file || indexed.has(j.file.id)) continue;
          try {
            const point = await photoLocation(account, j.id);
            if (point.length === 2) {
              indexed.add(file.id);
              found.push({ file, place: point.map((n) => n.toFixed(3)).join(", ") });
            }
          } catch (e) {
            if (e instanceof Error && e.message.includes("updated Android")) throw e;
          }
        }
        if (!signal.aborted) set([...found]);
      }
      if (!signal.aborted)
        message(
          found.length ? found.length + " geotagged photos" : "No readable GPS tags in completed photo transfers.",
        );
    }
    scan(owner).catch((e) => {
      if (!signal.aborted) message(e.message || "Unable to read photo locations.");
    });
    return () => controller.abort();
  }, [owner]);
  const matches = list.filter((v) => v.place.replaceAll(" ", "").includes(query.trim().replaceAll(" ", "")));
  return (
    <Sheet title="Photo locations" close={close}>
      <Label muted size={13}>
        Search coordinates from readable originals in your transfer history. Android may hide location tags.
      </Label>
      <TextInput
        accessibilityLabel="Latitude or longitude"
        placeholder="Latitude or longitude"
        placeholderTextColor={c.muted}
        value={query}
        onChangeText={search}
        style={{ color: c.ink, backgroundColor: c.tint, borderRadius: 12, padding: 12 }}
      />
      <Label muted size={12}>
        {status}
      </Label>
      {matches.slice(0, limit).map(({ file, place }) => (
        <Action
          key={file.id}
          plain
          icon={MapPin}
          title={place + " · " + file.name}
          onPress={() => {
            close();
            open(file);
          }}
        />
      ))}
      {matches.length > limit && (
        <Action outline icon={MapPin} title="More photos" onPress={() => more(limit + 30)} />
      )}
    </Sheet>
  );
}
const ocr=requireOptionalNativeModule<{readImageText?(owner:string,id:string):Promise<string>}>("CloudStorage");
function TextSearch({term,close,open}:{term:string;close:()=>void;open:(f:Entry)=>void}){
 const account=useWorkspace(s=>s.mediaAccount);
 const [matches,set]=useState<Entry[]>([]);
 const locked=useWorkspace(s=>s.personal.guards);
 const [status,message]=useState("Searching downloaded text files…");
 useEffect(()=>{
   if(!account||!nativeMedia)return;
   const controller=new AbortController(),engine=nativeMedia;
   const jobs=useWorkspace.getState().jobs.filter(j=>j.direction==="Download"&&j.status==="Complete"&&j.file.owner===account&&(!j.file.parent||!locked?.includes(j.file.parent))&&!j.file.shared&&((j.file.kind==="image"&&!!ocr?.readImageText&&j.file.size<=12000000)||j.file.size<=2000000&&/\.(txt|md|csv|json|log|xml|html)$/i.test(j.file.name)));
   async function scan(owner:string){
    let scanned=0;
    const ids=new Set<string>();
    for(const j of jobs){
      if(controller.signal.aborted)return;
      try{
        const uri=await engine.completedDownload(owner,j.id,j.file.id);
        if(!uri||controller.signal.aborted)continue;
        const text=j.file.kind==="image"?await ocr!.readImageText!(owner,j.id):await readAsStringAsync(uri);
        if(text.toLowerCase().includes(term.toLowerCase()))ids.add(j.file.id);
        scanned++;
      }catch{continue}
    }
    const list:Entry[]=[];
    const keys=[...ids];
    for(let start=0;start<keys.length;start+=50)list.push(...await visitedEntries(owner,keys.slice(start,start+50),controller.signal));
    if(!controller.signal.aborted){const visible=list.filter(f=>!f.parent||!locked?.includes(f.parent));set(visible);message(visible.length+" matches in "+scanned+" readable files")}
   }
   scan(account).catch(()=>{if(!controller.signal.aborted)message("Search interrupted")});
   return ()=>controller.abort();
 },[account,term,locked]);
 return <Sheet title="Search inside files" close={close}>
 <Label muted size={13}>Your downloaded text, Markdown, CSV, JSON, XML, HTML and log files up to 2 MB. {ocr?.readImageText?"Includes Latin text in downloaded images up to 12 MB.":""}</Label>
 <Label strong>{status}</Label>
 {matches.map(f=><Action key={f.id} plain icon={Search} title={f.name} onPress={()=>{close();open(f)}}/>)}
 </Sheet>
}
export function SearchTools({
  criteria,
  update,
  term,
  set,
  open,
}: {
  criteria: Criteria;
  update: (value: Criteria) => void;
  term: string;
  set: (s: string) => void;
  open: (f: Entry) => void;
}) {
  const history = useWorkspace((s) => s.searches);
  const saved = useWorkspace((s) => s.personal.searches) ?? [];
  const guards=useWorkspace(s=>s.personal.guards);
  const tags=useWorkspace(s=>s.personal.tags);
  const owner=useWorkspace(s=>s.mediaAccount);
  const revision = useLibraryRevision();
  const [matches, results] = useState<{term:string; revision:number; tags:typeof tags; files:Entry[]}>();
  const tagMatches = matches?.term===term && matches.revision===revision && matches.tags===tags ? matches.files : [];
  useEffect(()=>{
    const needle=term.trim().toLowerCase();
    if(!owner || !needle) return;
    const ids=Object.keys(tags??{}).filter(id=>tags?.[id].some(t=>t.toLowerCase().includes(needle))).slice(0,50);
    const controller=new AbortController();
    const timer=setTimeout(() => {
      void visitedEntries(owner,ids,controller.signal).then(files=>{
        if(!controller.signal.aborted) results({term,revision,tags,files});
      }).catch(()=>{if(!controller.signal.aborted)results(undefined)});
    },250);
    return ()=>{clearTimeout(timer); controller.abort();};
  },[owner,term,tags,revision]);
  const [inside,scan]=useState(false);
  const [year, setYear] = useState<number>();
  const c=useColors();
  const [places, show] = useState(false);
  const item = { term: term.trim(), criteria };
  const key = JSON.stringify(item);
  const exists = saved.some((v) => JSON.stringify(v) === key);
  const { kind, min, range } = criteria;
  return (
    <>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 7 }}>
        {(
          [
            ["image", Images],
            ["video", Video],
          ] as const
        ).map(([k, Icon]) => (
          <Action
            key={k}
            small
            icon={Icon}
            title={k === "image" ? "Photos" : "Videos"}
            primary={kind === k}
            outline={kind !== k}
            onPress={() => update({ ...criteria, kind: kind === k ? "All" : k })}
          />
        ))}
        <Action
          small
          icon={Calendar}
          title="7 days"
          primary={range === 7}
          outline={range !== 7}
          onPress={() => update({ ...criteria, range: range === 7 ? 0 : 7, from: undefined, to: undefined })}
        />
        <Action
          small
          icon={HardDrive}
          title="10 MB+"
          primary={min === "10"}
          outline={min !== "10"}
          onPress={() => update({ ...criteria, min: min === "10" ? "" : "10" })}
        />
        <Action small outline icon={Calendar} title="Month and year"
          onPress={() => setYear(new Date(criteria.from ?? Date.now()).getFullYear())} />
        {!!nativeMedia && !!term.trim() && <Action small outline icon={Search} title="Inside files" onPress={()=>scan(true)}/>}
        <Action small outline icon={MapPin} title="Photo locations" onPress={() => show(true)} />
        <Action
          small
          outline
          disabled={
            !exists &&
            !term.trim() &&
            kind === "All" &&
            !min &&
            !range &&
            !criteria.location &&
            !criteria.from &&
            !criteria.to
          }
          icon={exists ? X : Bookmark}
          title={exists ? "Unsave" : "Save search"}
          onPress={() =>
            personalize((p) => ({
              ...p,
              searches: exists ? saved.filter((v) => JSON.stringify(v) !== key) : [item, ...saved].slice(0, 20),
            })).catch(report)
          }
        />
      </ScrollView>
      {!!term && (
        <View style={[layout.row, { flexWrap: "wrap" }]}>
          {history
            .filter((q) => q !== term && q.toLowerCase().includes(term.toLowerCase()))
            .slice(0, 3)
            .map((q) => (
              <Action key={q} small plain icon={Search} title={q} onPress={() => set(q)} />
            ))}
        </View>
      )}
      {!term && !!saved.length && (
        <View style={[layout.row, { flexWrap: "wrap" }]}>
          {saved.map((v, i) => (
            <Action
              key={i}
              icon={Bookmark}
              small
              outline
              title={[
                v.term,
                v.criteria.kind,
                v.criteria.range && v.criteria.range + " days",
                v.criteria.min && v.criteria.min + " MB+",
              ]
                .filter(Boolean)
                .join(" · ")}
              onPress={() => {
                set(v.term);
                update(v.criteria);
              }}
            />
          ))}
        </View>
      )}
      {year !== undefined && <Sheet title="Modified month" close={() => setYear(undefined)}>
        <View style={[layout.row, { justifyContent: "space-between" }]}>
          <Action iconOnly plain icon={ChevronLeft} title="Previous year" disabled={year <= 1900} onPress={() => setYear(year - 1)} />
          <Label strong>{year}</Label>
          <Action iconOnly plain icon={ChevronRight} title="Next year" disabled={year >= 9999} onPress={() => setYear(year + 1)} />
        </View>
        <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
          {months.map((name, index) => {
            const from = new Date(year, index, 1).getTime();
            const to = new Date(year, index + 1, 0).getTime();
            const selected = criteria.from === from && criteria.to === to;
            return <ButtonSurface key={name} accessibilityRole="button" accessibilityLabel={name + " " + year}
              accessibilityState={{ selected }} onPress={() => {
                update({ ...criteria, from, to, range: 0 });
                setYear(undefined);
              }} style={{ width: "33.33%", minHeight: 48, justifyContent: "center", borderRadius: 12,
                backgroundColor: selected ? c.tint : "transparent" }}>
              <Label center strong={selected}>{name}</Label>
            </ButtonSurface>;
          })}
        </View>
      </Sheet>}
      {!!term.trim()&&tagMatches.filter(file=>file.owner===owner&&(!file.parent||!guards?.includes(file.parent))).map(file=><Action key={file.id} small plain icon={Bookmark} title={"Tag · "+file.name} onPress={()=>open(file)}/>)}
      {inside&&<TextSearch term={term.trim()} open={open} close={()=>scan(false)}/>}
      {places && <Places open={open} close={() => show(false)} />}
    </>
  );
}
