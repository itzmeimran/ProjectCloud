import React, { useState, useEffect } from "react";
import { ScrollView, Text, TextInput, View } from "react-native";
import { Calendar, Images, HardDrive, Bookmark, Search, MapPin, X, Video } from "lucide-react-native";
import { Action, Label, layout, Sheet, report, useColors } from "../ui";
import { personalize, useWorkspace } from "../services/workspace";
import { photoLocation } from "../services/libraryQueue";
import { visitedEntries } from "../services/library";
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
      {places && <Places open={open} close={() => show(false)} />}
    </>
  );
}
