type Player = { playing: boolean; playbackRate: number };

export function speedHold(player: Player) {
  let previous: number | undefined;
  return {
    start() {
      if (!player.playing || previous !== undefined) return false;
      previous = player.playbackRate;
      player.playbackRate = 2;
      return true;
    },
    release() {
      if (previous === undefined) return false;
      player.playbackRate = previous;
      previous = undefined;
      return true;
    },
  };
}
