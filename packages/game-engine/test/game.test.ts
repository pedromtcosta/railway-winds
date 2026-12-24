import { expect, test } from "bun:test";
import { createGame } from "@railway-winds/game-engine";

test("a game keeps its starting players when the lobby list changes", () => {
  const lobby = ["ana", "pedro"];
  const game = createGame(lobby);

  lobby.push("sam");

  expect(game.playerIds).toEqual(["ana", "pedro"]);
});
