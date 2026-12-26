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

1. Choose **Host a table**, select 2–5 players and leave **Manual exchange** selected. You play seat **#1**.
2. Choose **Invite #2**. Copy the invitation and send it to that player through your private chat. Keep your table running. You can close the dialog and reopen it to finish the same exchange.
3. The guest opens **Join with an invite**, pastes the invitation and chooses **Accept invitation**. They copy their reply back through the same chat and keep their table open. Paste it under **Reply from your guest** and choose **Connect guest**. The guest sees their hand once connected. Repeat for each seat. Each exchange expires after ten minutes.
4. Choose opening objectives in seat order. Draw cards from the market on the left. To build, select a track or city on the map or in **Map selection**, adjust the suggested payment using your cards below the board, then choose **Build connection** or **Build station** on the right. Each hand card shows how many you own and how many you have selected.

Click **Discard pile** at the foot of the market to inspect discarded train cards, newest first. Any seat can inspect the pile between turns.

Use **−** and **+** on a selected train card to adjust its quantity. Construction requires the exact payment shown. Selecting a connected ticket traces your tracks between its cities. If several paths qualify, the map follows the one with the fewest tracks. Confirmed station loans count when viewing the final board.

A tunnel claim reveals the available train cards one at a time. Each matching card adds one to the cost. The claimant can select extra cards and pay, or decline and end the turn. **Review tunnel payment** reopens a pending decision.

The **In play** banner shows the active player’s name, color, and remaining trains on every screen. When anyone builds a connection, the map highlights the claimed track and both cities. A notice names the builder and the route. Everyone with sound enabled hears construction, followed by a separate whistle for the player whose turn begins. **Sound on/off** controls both cues. A three-second notice announces the final round.

At the end of the game, click a highlighted opponent’s connection beside your station to borrow it. If you have stations at both ends, click the station you want to use. You can change or skip a loan before choosing **Confirm station choices**.

After station choices are settled, **Final standings** opens over the board. Expand a player to inspect their score and tickets. **View final standings** reopens the results.

Keep the local Bun processes running. Refreshing the same tab restores its session, including a reply waiting for the host. To reconnect, the host chooses **Invite** for the same seat and the guest accepts the fresh invitation in the browser profile where they first joined. That browser holds the private reconnect key. If it is lost, the host can choose **Replace invite** to revoke the old access and issue a fresh invitation for the same hand. Ending the hosted game or stopping its Bun process ends the in-memory game.

Manual invitations and replies contain network addresses. Send each through a private channel where you recognize the other player. By default manual tables use direct network candidates. If the exchange succeeds but the guest cannot connect across networks, both players can configure STUN or TURN with `RAILWAY_ICE_SERVERS`. [Connection guide](../connection/README.md)

Hosts can also select a Nostr relay in the signaling menu. With that option the guest accepts the private invitation and the relay delivers the connection details automatically. A returning guest can use **Rejoin table** in the accepting tab.

## Playground

Open [the playground](http://127.0.0.1:3000/playground). **Free play** starts a shuffled two-player Europe game. Choose opening objectives for Ada, then select Jules in the **Players** list and choose theirs. Your view stays on the selected player until you switch. Between turns you can inspect that player's tickets, hand, and the public board. **Reset** starts a fresh game in the selected scenario.

The hand below the map starts with **Opening objectives**. Check the tickets you want to keep or exchange, then use the buttons below them. Once you confirm which tickets to keep, **Your cards** shows your train cards and a **Tickets** card with the number you kept. Later objective draws also appear below the map. Open **Tickets** and check any number of objectives to trace their cities. Each ticket keeps its own color, and its line stays visible when you return to your train cards.

Turn on **Unlimited cards of all colors** in any playground scenario to give every seat a reusable supply, including locomotives. Payments still enter the discard pile. Turn it off to resume with the cards each player drew.

- **Opening deal** and **Extra objectives** let you exchange, keep and discard tickets.
- **Locomotive market reset** starts with two visible locomotives. Take a colored card to trigger the redeal. **Discard reshuffle** starts with one blind card above the discards.
- **Station construction**, **Ferry crossing** and **Parallel tracks** start with a suitable hand and target. **Tunnel surcharge** lets you pay or decline after the reveal. **Unaffordable tunnel** demonstrates losing the turn while retaining the base cards.
- **Final round & station loan** starts with two final turns on a three-train practice board. Finish both turns to decide whether to borrow the opposing track in Paris and see the score sheet. **Forced pass** gives each seat a blocked turn and then scores the game.

The sound control remembers your choice on this device. Card and construction animations respect the system's reduced-motion preference.
