import { Entry, Kind } from "./model";
import rows from "./seed.json";
export function initialFiles(): Entry[] {
  const recent = ["alpine", "dunes", "brief", "coast"];
  return rows.map((f, i) => ({
    ...f,
    sourceId: f.id,
    kind: f.kind as Kind,
    created: Date.now() - (i + 5) * 86400000,
    modified: Date.now() - i * 43200000,
    accessed: recent.includes(f.id)
      ? Date.now() - (recent.indexOf(f.id) + 1) * 3600000
      : 0,
    favorite: ["travel", "studio", "alpine", "brief"].includes(f.id),
    offline: f.id === "brief",
    shared: f.id === "brief" ? "by" : f.id === "deck" ? "with" : "",
    trashed: f.id === "trash1",
    excerpt:
      f.id === "notes"
        ? "Location notes\n\nMeet at the coastal trailhead at first light. Pack a tripod and record ambient sound."
        : f.id === "budget"
          ? "Trip budget\n\nTransport     120\nLodging        320\nMeals            85"
          : undefined,
  }));
}
