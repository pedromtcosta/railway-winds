import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { acceptManualOffer, createReconnect, hostGame, joinGame, type GameAction, type GuestSeat, type PeerOptions } from "@railway-winds/connection";

/** Run one local seat from a terminal, using JSON actions until the player exits. */
async function run() {
  const [mode, ...args] = Bun.argv.slice(2);
  const relayUrl = mode === "host" ? args.shift() : undefined;
  const hosting = mode === "host-manual" || (mode === "host" && !!relayUrl);
  if (mode !== "join" && (!hosting || !args.length)) {
    throw new Error("Use 'host-manual <host-name> <guest-name> ...', 'host <relay-url> <host-name> <guest-name> ...', or 'join'.");
  }
  const peerOptions: Partial<PeerOptions> = {};
  if (Bun.env.RAILWAY_ICE_SERVERS) peerOptions.iceServers = JSON.parse(Bun.env.RAILWAY_ICE_SERVERS);
  const terminal = createInterface({ input: stdin, output: stdout });
  let seat: Awaited<ReturnType<typeof hostGame>> | GuestSeat | undefined;
  try {
    if (mode !== "join") {
      const host = await hostGame({ players: args, hostId: args[0], relayUrl, peerOptions });
      seat = host;
      if (host.manual) console.log("Enter invite <player> to create an invitation, then reply <player> to paste their reply.");
      for (const [name, invite] of host.invites) {
        console.log(`Share this invite privately with ${name}\n${JSON.stringify(invite)}`);
      }
    } else {
      const invite = JSON.parse(await terminal.question("Paste your private seat invite or reconnect credential\n"));
      if (invite.type === "railway-offer-v1") {
        if ((await terminal.question("Accept this invitation? [y/N] ")).trim().toLowerCase() !== "y") return;
        const secret = invite.returning ? await terminal.question("Paste your saved private reconnect key\n") : undefined;
        const guest = await acceptManualOffer(invite, peerOptions, undefined, secret);
        console.log(`Keep this reconnect key on your machine\n${guest.reconnectSecret}`);
        console.log(`Send only this reply to the host, then keep this terminal open\n${JSON.stringify(guest.reply)}`);
        seat = await guest.connected;
      } else if ("seatSecret" in invite) {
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
      if ("manual" in game && game.manual && line.startsWith("invite ")) {
        try { console.log(JSON.stringify(await game.createManualOffer(line.slice(7).trim()))); }
        catch (error) { console.error(error instanceof Error ? error.message : error); }
        continue;
      }
      if ("manual" in game && game.manual && line.startsWith("reply ")) {
        try {
          const reply = JSON.parse(await terminal.question("Paste the reply from this player\n"));
          await game.applyManualReply(line.slice(6).trim(), reply);
          console.log("Reply accepted.");
        } catch (error) { console.error(error instanceof Error ? error.message : error); }
        continue;
      }
      if (line.startsWith("reinvite ") && "reissueInvite" in game) {
        const id = line.slice("reinvite ".length).trim();
        try {
          if (game.manual) {
            game.resetManualSeat(id);
            console.log(JSON.stringify(await game.createManualOffer(id)));
          } else console.log(JSON.stringify(game.reissueInvite(id)));
        }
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
