import type { Entry } from "../library/model";

export interface Playlist {
  songs: Entry[];
  order: Entry[];
  index: number;
  shuffled: boolean;
}

export function folderPlaylist(current: Entry, items: Entry[]): Playlist {
  const seen = new Set<string>();
  const songs = items.filter(item => {
    if (item.kind !== "audio" || item.trashed || item.deletionPending ||
        item.parent !== current.parent || item.owner !== current.owner ||
        (item.shared === "with") !== (current.shared === "with") || seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
  let index = songs.findIndex(item => item.id === current.id);
  if (index < 0) {
    songs.unshift(current);
    index = 0;
  } else songs[index] = current;
  return { songs, order: songs, index, shuffled: false };
}

export function toggleShuffle(list: Playlist, random = Math.random): Playlist {
  const current = list.order[list.index];
  if (list.shuffled) {
    return { ...list, order: list.songs, index: list.songs.indexOf(current), shuffled: false };
  }
  const remaining = list.songs.filter(song => song !== current);
  for (let i = remaining.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [remaining[i], remaining[j]] = [remaining[j], remaining[i]];
  }
  return { ...list, order: [current, ...remaining], index: 0, shuffled: true };
}

export function extendPlaylist(list: Playlist, items: Entry[]): Playlist {
  const current = list.order[list.index];
  const full = folderPlaylist(current, items);
  if (!list.shuffled) return full;
  const byId = new Map(full.songs.map(song => [song.id, song]));
  const prefix = list.order.slice(0, list.index).flatMap(song => byId.get(song.id) ?? []);
  const played = new Set(prefix);
  const remaining = toggleShuffle(full).order.filter(song => !played.has(song));
  return { ...full, order: [...prefix, ...remaining], index: prefix.length, shuffled: true };
}

export function stepPlaylist(list: Playlist, step: -1 | 0 | 1) {
  const index = list.index + step;
  return list.order[index] ? { ...list, index } : undefined;
}
