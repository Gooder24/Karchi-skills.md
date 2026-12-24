// Beží vo vnútri uzavretého prostredia: preposiela volania modelu cez unixový soket von (inú sieť tam nič nemá)
// a na porte 8080 ukazuje vymyslené weby podľa /var/lib/karchi/weby.json ({"meno.test": "/priečinok"}).
import { existsSync, readFileSync, statSync } from "node:fs";
import { join, normalize } from "node:path";

Bun.serve({
  hostname: "127.0.0.1",
  port: 8317,
  idleTimeout: 255,
  async fetch(ziadost) {
    const u = new URL(ziadost.url);
    return fetch(`http://proxy${u.pathname}${u.search}`, {
      method: ziadost.method,
      headers: ziadost.headers,
      body: ziadost.body ? await ziadost.arrayBuffer() : undefined,
      unix: "/var/lib/karchi/proxy.sock",
    } as RequestInit);
  },
});

const weby = JSON.parse(readFileSync("/var/lib/karchi/weby.json", "utf8")) as Record<string, string>;
Bun.serve({
  hostname: "127.0.0.1",
  port: 8080,
  fetch(ziadost) {
    const koren = weby[(ziadost.headers.get("host") ?? "").split(":")[0]!];
    if (!koren) return new Response("Neznámy web\n", { status: 502 });
    let cesta = join(koren, normalize(decodeURIComponent(new URL(ziadost.url).pathname)));
    if (existsSync(cesta) && statSync(cesta).isDirectory()) cesta = join(cesta, "index.html");
    if (!existsSync(cesta)) return new Response("404 Not Found\n", { status: 404 });
    return new Response(Bun.file(cesta));
  },
});

const dieta = Bun.spawn(process.argv.slice(2), { stdin: "ignore", stdout: "inherit", stderr: "inherit" });
process.exit(await dieta.exited);
