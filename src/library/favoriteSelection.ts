import {notify} from "../feedback";
import { manage } from "../services/library";
import { useWorkspace } from "../services/workspace";
import { create } from "zustand";
import type { Entry } from "./model";

const pending = create(() => new Map<string, boolean>());

export function useFavoriteState(file: Entry) {
  const account = useWorkspace(state => state.mediaAccount);
  return pending(values => values.get(account + ":" + file.id)) ?? file.favorite;
}

export async function toggleFavorites(files: Entry[]) {
  const account = useWorkspace.getState().mediaAccount;
  const previous = new Map(files.map(file => [file.id, file.favorite]));
  const ids = [...previous.keys()];
  const keys = ids.map(id => account + ":" + id);
  if (keys.some(key => pending.getState().has(key))) return;
  const favorite = !files.every(file => file.favorite);
  function update(undo: boolean) {
    const patch = (file: Entry) => previous.has(file.id)
      ? { ...file, favorite: undo ? previous.get(file.id)! : favorite }
      : file;
    useWorkspace.setState(state => {
      if (state.mediaAccount !== account) return state;
      return {
        preview: state.preview && patch(state.preview),
        mediaNeighbors: state.mediaNeighbors?.map(patch),
      };
    });
  }
  const next = new Map(pending.getState());
  keys.forEach(key => next.set(key, favorite));
  pending.setState(next, true);
  try {
    update(false);
    await manage({ type: "favorite", ids }, files);
    if(useWorkspace.getState().mediaAccount===account)notify(favorite?"Added to favorites":"Removed from favorites",async()=>{
      const changed=files.filter(f=>f.favorite!==favorite).map(f=>({...f,favorite}));
      if(changed.length)await manage({type:"favorite",ids:changed.map(f=>f.id)},changed);
      update(true);
    },account);
  } catch (error) {
    update(true);
    throw error;
  } finally {
    const remaining = new Map(pending.getState());
    keys.forEach(key => remaining.delete(key));
    pending.setState(remaining, true);
  }
}
