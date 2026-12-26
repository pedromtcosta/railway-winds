import page from "./index.html";

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: Number(Bun.env.PORT ?? 3000),
  routes: { "/": page },
});
console.log(`Railway Winds board at ${server.url}`);
