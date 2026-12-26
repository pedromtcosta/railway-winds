import { expect, test } from "bun:test";
import { practice } from "../server/practice";
import { blank, desk } from "../src/desk";
import { liveries } from "../src/cards";
import { newRouteClaims, turnCue } from "../src/turn-events";
import { tableSounds } from "../src/table-sounds";
import type { TableView } from "../src/session-types";

function speaker() {
  const played: string[] = [];
  const audio = { src: "", pause() {}, async play() { played.push(this.src); } } as HTMLAudioElement;
  return { audio, played, feedback: tableSounds(audio, true), end: () => audio.onended?.(new Event("ended")) };
}

test("all seats see the current player's banner and hear a build before the next seat's whistle", () => {
  const table = practice("ferry");
  const view = (player: string): TableView => ({ mode: "guest", state: table.state(player), rules: table.board, connected: true });
  const before = view("Ada");
  table.submit("Ada", { revision: table.revision, id: "ferry", action: { type: "buildRoute", routeId: "dieppe--london",
    cardIds: before.state.hand.trainCards.filter(c => c.type === "locomotive").map(c => c.id) } });
  for (const player of ["Ada", "Jules"]) {
    const after = view(player);
    const claims = newRouteClaims(after.state, before.state);
    expect(claims).toEqual([{ routeId: "dieppe--london", playerId: "Ada" }]);
    expect(newRouteClaims(after.state)).toEqual([]);
    expect(newRouteClaims(after.state, after.state)).toEqual([]);
    const banner = desk(after, blank()).split('<div class="seat-banner"')[1].split('<section')[0];
    expect(banner).toContain(liveries[1]);
    expect(banner).toContain("Jules</h2>");
    expect(banner).toContain('<b>45</b>');
    expect(banner).toContain("0 track points");

    const { played, feedback, end } = speaker();
    feedback.update(turnCue(after), claims.length);
    feedback.update(turnCue(after), 0);
    expect(played).toEqual(["/sounds/departure.mp3"]);
    end();
    expect(played).toEqual(player === "Ada" ? ["/sounds/departure.mp3"] : ["/sounds/departure.mp3", "/sounds/turn.mp3"]);
    end();
    feedback.update(turnCue(after), 0);
    expect(played.length).toBe(player === "Ada" ? 1 : 2);
  }
});

test("blocked construction retries on a gesture and an expired or muted turn stays quiet", async () => {
  const { audio, played, feedback, end } = speaker();
  const play = audio.play;
  audio.play = () => Promise.reject(new DOMException("Gesture required", "NotAllowedError"));
  feedback.update("Jules 2", 1);
  await Promise.resolve();
  audio.play = play;
  feedback.playNext();
  expect(played).toEqual(["/sounds/departure.mp3"]);
  feedback.update(undefined, 0);
  end();
  expect(played).toHaveLength(1);
  feedback.update("Jules 4", 1);
  feedback.setEnabled(false);
  end();
  feedback.setEnabled(true);
  feedback.update("Jules 4", 0);
  expect(played).toEqual(["/sounds/departure.mp3", "/sounds/departure.mp3"]);
  feedback.update("Jules 6", 1);
  feedback.update(undefined, 0, true);
  end();
  expect(played.at(-1)).toBe("/sounds/departure.mp3");
});
