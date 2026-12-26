import page from "./index.html";

import { tableApi } from "./server/sessions";

const api = tableApi();
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: Number(Bun.env.PORT ?? 3000),
  routes: { "/": page, "/playground": page, "/api/*": api,
    "/sounds/departure.mp3": () => new Response(Bun.file(import.meta.dir + "/assets/train-departure.mp3")),
    "/sounds/turn.mp3": () => new Response(Bun.file(import.meta.dir + "/assets/turn-whistle.mp3")),
  },
});
console.log(`Railway Winds board at ${server.url}`);
