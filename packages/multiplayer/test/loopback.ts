import { expect } from "bun:test";
import { matchFilters, type Filter } from "nostr-tools/filter";
import { verifyEvent, type Event } from "nostr-tools/pure";

/** Keep relay and WebRTC traffic on this machine for integration tests. */
export const loopback = { iceServers: [], iceInterfaceAddresses: { udp4: "127.0.0.1" }, iceAdditionalHostAddresses: ["127.0.0.1"] };

/** A loopback Nostr relay implementing subscriptions and acknowledgments for ephemeral events. */
export function localRelay() {
  type Client = Bun.ServerWebSocket<Map<string, Filter[]>>;
  const clients = new Set<Client>();
  const events: Event[] = [];
  const server = Bun.serve({
    hostname: "127.0.0.1", port: 0,
    fetch(request, server) {
      if (server.upgrade(request, { data: new Map() })) return;
      return new Response(null, { status: 400 });
    },
    websocket: {
      data: {} as Map<string, Filter[]>,
      open(client) { clients.add(client); },
      close(client) { clients.delete(client); },
      message(client, raw) {
        const [type, value, ...filters] = JSON.parse(String(raw));
        if (type === "REQ") {
          client.data.set(value, filters);
          client.send(JSON.stringify(["EOSE", value]));
        } else if (type === "CLOSE") {
          client.data.delete(value);
        } else if (type === "EVENT") {
          if (!verifyEvent(value)) throw new Error("Unsigned test event.");
          events.push(value);
          for (const target of clients) {
            for (const [subscription, filters] of target.data) {
              if (matchFilters(filters, value)) target.send(JSON.stringify(["EVENT", subscription, value]));
            }
          }
          client.send(JSON.stringify(["OK", value.id, true, ""]));
        }
      },
    },
  });
  return { url: `ws://127.0.0.1:${server.port}`, events, close: () => server.stop(true) };
}

/** Allow independent WebRTC channels to deliver their personalized updates. */
export async function waitFor(condition: () => boolean) {
  const deadline = Date.now() + 2500;
  while (!condition() && Date.now() < deadline) await Bun.sleep(5);
  expect(condition()).toBe(true);
}
