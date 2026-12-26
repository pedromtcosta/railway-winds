# Railway Winds desktop table

Use Bun 1.5.0 on each player’s machine. Start the local server from the repository root.

```sh
bun install --frozen-lockfile
bun run --filter @railway-winds/ui dev
```

Open [the game table](http://127.0.0.1:3000/) for a solo game or a private multiplayer game. Each player runs their own local Bun server. Set `PORT` to use another port.

Use the language selector in the header to switch between **English** and **Português (Brasil)** during play. Each browser remembers its own choice.

Open **Profile** in the header to set your display name. This browser remembers it across games. Saving during a connected game updates how other players see your seat. Clear the name to use the seat label again.

## Play with friends

1. Choose **Host a table** and select the number of players, including yourself (2–5). Keep the preselected Primal relay, select nos.lol, or choose **Custom relay…** and enter a WebSocket address. For a custom relay, look for one that allows public reads and writes for ephemeral events of kind `21178`. [Browse relays on nostr.watch](https://nostr.watch/).
2. You play seat **#1**. Copy the private invitation for **#2** and send it to the friend who plays next. Repeat for each remaining seat. Each invitation includes the selected relay address.
3. Each guest opens their own local game table, chooses **Join with an invite**, and pastes their invitation. The relay handles signaling and the existing WebRTC connection carries game actions.
   Everyone already at the table sees a notice when a guest joins or reconnects. The player list shows who is in the room and which seats are still waiting.
4. Choose opening objectives in seat order. Draw cards from the market on the left. To build, select a track or city on the map or in **Map selection**, adjust the suggested payment using your cards below the board, then choose **Build connection** or **Build station** on the right. Each hand card shows how many you own and how many you have selected.

Click **Discard pile** at the foot of the market to inspect discarded train cards, newest first. Any seat can inspect the pile between turns.

Use **−** and **+** on a selected train card to adjust its quantity. Construction requires the exact payment shown. Selecting a connected ticket traces your tracks between its cities. If several paths qualify, the map follows the one with the fewest tracks. Confirmed station loans count when viewing the final board.

A tunnel claim reveals the available train cards one at a time. Each matching card adds one to the cost. The claimant can select extra cards and pay, or decline and end the turn. **Review tunnel payment** reopens a pending decision.

A short train whistle signals your turn. **Sound on/off** controls it along with the construction sound. A three-second notice announces the final round.

At the end of the game, click a highlighted opponent’s connection beside your station to borrow it. If you have stations at both ends, click the station you want to use. You can change or skip a loan before choosing **Confirm station choices**.

After station choices are settled, **Final standings** opens over the board. Expand a player to inspect their score and tickets. **View final standings** reopens the results.

Keep the local Bun processes running. Refreshing the same browser tab restores its session. An invitation is consumed when the first guest connects. Choose **Rejoin table** in the accepting tab to return. You can also paste the original invitation again in the browser profile where you accepted it. That browser keeps a separate private reconnect key in local storage. Clearing its site data removes that key. The host can choose **Replace invite** to disconnect a seat, revoke its reconnect key and copy a fresh invitation for the same hand. Ending the hosted game or stopping its Bun process ends the in-memory game. See the [connection guide](../connection/README.md) for STUN and TURN configuration with `RAILWAY_ICE_SERVERS`.

## Playground

Open [the playground](http://127.0.0.1:3000/playground). **Free play** starts a shuffled two-player Europe game. Choose opening objectives for Ada, then select Jules in the **Players** list and choose theirs. Your view stays on the selected player until you switch. Between turns you can inspect that player's tickets, hand, and the public board. **Reset** starts a fresh game in the selected scenario.

The hand below the map starts with **Opening objectives**. Check the tickets you want to keep or exchange, then use the buttons below them. Once you confirm which tickets to keep, **Your cards** shows your train cards and a **Tickets** card with the number you kept. Later objective draws also appear below the map. Open **Tickets** and check any number of objectives to trace their cities. Each ticket keeps its own color, and its line stays visible when you return to your train cards.

Turn on **Unlimited cards of all colors** in any playground scenario to give every seat a reusable supply, including locomotives. Payments still enter the discard pile. Turn it off to resume with the cards each player drew.

- **Opening deal** and **Extra objectives** let you exchange, keep and discard tickets.
- **Locomotive market reset** starts with two visible locomotives. Take a colored card to trigger the redeal. **Discard reshuffle** starts with one blind card above the discards.
- **Station construction**, **Ferry crossing** and **Parallel tracks** start with a suitable hand and target. **Tunnel surcharge** lets you pay or decline after the reveal. **Unaffordable tunnel** demonstrates losing the turn while retaining the base cards.
- **Final round & station loan** starts with two final turns on a three-train practice board. Finish both turns to decide whether to borrow the opposing track in Paris and see the score sheet. **Forced pass** gives each seat a blocked turn and then scores the game.

The sound control remembers your choice on this device. Card and construction animations respect the system's reduced-motion preference.
