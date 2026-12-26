import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { createReconnect, hostGame, joinGame, type GameAction, type PeerOptions } from "@railway-winds/connection";

/** Run one local seat from a terminal, using JSON actions until the player exits. */
async function run() {
  const [mode, relayUrl, ...players] = Bun.argv.slice(2);
  if (mode !== "join" && (mode !== "host" || !relayUrl || !players.length)) {
    throw new Error("Use 'host <relay-url> <host-name> [guest-name ...]' or 'join'.");
  }
  const peerOptions: Partial<PeerOptions> = {};
  if (Bun.env.RAILWAY_ICE_SERVERS) peerOptions.iceServers = JSON.parse(Bun.env.RAILWAY_ICE_SERVERS);
  const terminal = createInterface({ input: stdin, output: stdout });
  let seat: Awaited<ReturnType<typeof hostGame | typeof joinGame>> | undefined;
  try {
    if (mode === "host") {
      const host = await hostGame({ players, hostId: players[0], relayUrl, peerOptions });
      seat = host;
      for (const [name, invite] of host.invites) {
        console.log(`Share this invite privately with ${name}\n${JSON.stringify(invite)}`);
      }
    } else {
      const invite = JSON.parse(await terminal.question("Paste your private seat invite or reconnect credential\n"));
      if ("seatSecret" in invite) {
        const reconnect = createReconnect(invite);
        console.log(`Keep this private reconnect credential for your own use\n${JSON.stringify(reconnect)}`);
        seat = await joinGame(invite, peerOptions, undefined, reconnect.reconnectSecret);
      } else {
        seat = await joinGame(invite, peerOptions);
      }
    }
    const game = seat;
    const status = () => {
      const state = game.state;
      console.log(`Revision ${state.revision}, ${state.phase}, active seat ${state.openingPlayerId ?? state.currentPlayerId ?? "none"}`);
    };
    status();
    game.onChange(status);
    console.log("Enter state, board, a JSON action, or quit.");
    for await (const line of terminal) {
      if (line.trim() === "quit") break;
      if (line.startsWith("reinvite ") && "reissueInvite" in game) {
        const id = line.slice("reinvite ".length).trim();
        try { console.log(JSON.stringify(game.reissueInvite(id))); }
        catch (error) { console.error(error instanceof Error ? error.message : error); }
        continue;
      }
      if (line.trim() === "state") console.log(JSON.stringify(game.state, null, 2));
      else if (line.trim() === "board") console.log(JSON.stringify(game.board, null, 2));
      else {
        try { console.log(await game.play(JSON.parse(line) as GameAction)); }
        catch (error) { console.error(error instanceof Error ? error.message : error); }
      }
    }
  } finally {
    terminal.close();
    await seat?.close();
  }
}

await run();
