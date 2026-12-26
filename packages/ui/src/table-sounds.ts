/** One audio element lets every construction finish before the local player's turn whistle. */
export function tableSounds(audio: HTMLAudioElement, enabled: boolean) {
  let builds = 0;
  let currentTurn: string | undefined;
  let pendingTurn: string | undefined;
  let playing: { turn?: string } | undefined;

  function stopPlayback() {
    playing = undefined;
    audio.pause();
  }

  function clearQueue() {
    builds = 0;
    pendingTurn = undefined;
    stopPlayback();
  }

  function playNext() {
    if (!enabled || playing || (!builds && !pendingTurn)) return;
    const construction = builds > 0;
    const turn = pendingTurn;
    if (construction) builds--;
    else pendingTurn = undefined;

    const cue = { turn: construction ? undefined : turn };
    playing = cue;
    function finish(error?: unknown) {
      if (playing !== cue) return;
      playing = undefined;
      if (error instanceof DOMException && error.name === "NotAllowedError") {
        // Retry on a user gesture. Drop a turn that has passed in the meantime.
        if (construction) builds++;
        else if (turn === currentTurn) pendingTurn = turn;
        return;
      }
      playNext();
    }
    audio.onended = () => finish();
    audio.onerror = () => finish();
    audio.src = construction ? "/sounds/departure.mp3" : "/sounds/turn.mp3";
    audio.volume = construction ? .37 : .35;
    void audio.play().catch(finish);
  }

  return {
    playNext,
    setEnabled(value: boolean) {
      enabled = value;
      if (!enabled) clearQueue();
    },
    update(turn: string | undefined, newBuilds: number, newTable = false) {
      if (newTable) { clearQueue(); currentTurn = undefined; }
      if (turn !== currentTurn) {
        if (playing?.turn !== undefined) stopPlayback();
        pendingTurn = enabled ? turn : undefined;
      }
      currentTurn = turn;
      if (enabled) builds += newBuilds;
      playNext();
    },
  };
}
