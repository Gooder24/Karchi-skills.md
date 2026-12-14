// mesh okno: T3 over the mesh as a window like T3 (the launcher's "T3 cez mesh" on x270, and the window mesh auto opens
// without internet). The session (relacia.mts) runs here; the window is Electron (okno/main.mts) on a page this
// serves on 127.0.0.1 under a random path, so no other program on the machine reaches the radio through it.
// Closing the window ends this process and frees the radio. `mesh okno --server` only serves and prints the address
// (for a test in a browser).
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer, type ServerResponse } from "node:http";
import { stripTypeScriptTypes } from "node:module";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mergeKeys, type KeyRule } from "./okno/klavesy.mts";
import { DEFAULT_MODEL, MODELS, modelKey, providerOf } from "./modely.mts";
import { ADVERT_EVERY, LOST_END, NEW_PROJECTS, Relacia, SYSTEM, asleep, joined, said, type Organize } from "./relacia.mts";
import { GATEWAY_MACHINE, address, machineOf, shortId, type Msg, type Thread } from "./zrkadlo.mts";

const HERE = join(dirname(fileURLToPath(import.meta.url)), "okno");

const summary = (r: Relacia, t: Thread) => ({
  id: t.id,
  short: shortId(t.id),
  title: t.title || shortId(t.id),
  project: t.project,
  machine: machineOf(t),
  address: address(t),
  // Waiting for him (a question, also as the radio reports it) is not a run waiting for its background work.
  status: t.waiting || t.status === "waiting-input" ? "waiting" : t.status === "waiting" ? "running" : t.status,
  statusText: t.waiting || t.status === "waiting-input" ? "čaká na teba" : said(t.status === "waiting" ? "running" : t.status),
  updatedAt: t.updatedAt,
  settled: t.settled,
  pinned: !!t.pinned,
  // T3's link to the thread, as its Ctrl+Shift+C copies it (a thread known only over the radio has none yet)
  link: r.mirror.machines[machineOf(t)]?.env && !t.id.startsWith("mesh:") ? `https://app.t3.codes/threads/${r.mirror.machines[machineOf(t)]!.env}/${t.id}` : undefined,
  snoozed: asleep(t),
  snoozedUntil: asleep(t) ? t.snoozedUntil : undefined,
  model: t.model,
  modelKey: t.modelKey,
  provider: t.provider,
  waitingReply: r.waiting.has(t.id) && !r.organizing(t.id),
  organizing: r.organizing(t.id),
  fetchingMore: r.fetching.has(t.id),
  // Also after the window was reopened: the copy keeps a reply whose end got lost.
  restLost: r.restLost.has(t.id) || !!t.messages.at(-1)?.text.endsWith(LOST_END),
  readOnly: r.readOnly(t),
});

const time = (ms: number) => new Date(ms).toLocaleTimeString("sk-SK", { hour: "2-digit", minute: "2-digit" });

// The window's whole state but the messages: the thread list, the radio, the copy, the nodes.
const state = (r: Relacia) => {
  const copies = Object.entries(r.mirror.machines);
  return {
    here: r.here,
    gateway: GATEWAY_MACHINE,
    online: r.online,
    radio: r.t3 ? { ok: true, name: r.t3.self.name } : { ok: false, name: r.radioState },
    delivery: r.delivery ? { ok: r.delivery.ok, at: time(r.delivery.at) } : undefined,
    copy: {
      newest: copies.map(([, c]) => c.ok ?? c.at ?? "").sort().at(-1) || undefined,
      missing: copies.filter(([, c]) => c.error).map(([machine, c]) => ({ machine, since: c.ok ?? c.at, error: c.error })),
    },
    status: r.status,
    threads: r.threads().map((t) => summary(r, t)),
    system: { unread: r.systemLog.length },
    projects: NEW_PROJECTS,
    models: MODELS.map((m) => ({ alias: m.alias, label: m.label, provider: providerOf(m.provider), key: modelKey(m) })),
    defaultModel: DEFAULT_MODEL,
    newRequest: r.newRequest,
    nodes: { packets: r.nodes.packets, list: r.nodes.list(), lastAdvert: r.lastAdvert || undefined, advertEvery: ADVERT_EVERY },
  };
};


const thread = (r: Relacia, id: string) => {
  if (id === SYSTEM) return { id, system: true, messages: r.systemLog.map((m) => ({ role: m.text.startsWith("> ") ? "user" : "assistant", text: m.text.replace(/^> /, ""), at: new Date(m.at).toISOString(), via: "mesh" })), outbox: [] };
  const t = r.mirror.threads[id];
  if (!t) return undefined;
  return {
    ...summary(r, t),
    messages: joined(t.messages),
    outbox: r.outbox.filter((o) => o.thread === id).map((o) => ({ id: o.id, text: o.text, state: o.state, error: o.error, at: new Date(o.at).toISOString() })),
  };
};

type Action =
  | { kind: "write"; thread: string; text: string }
  | { kind: "s" | "v" | "stop"; thread: string }
  | { kind: "new"; project: string; text: string; model?: string; from?: string }
  | { kind: "retry" | "drop"; id: number }
  | { kind: "organize"; thread: string; action: Organize; until?: string }
  | { kind: "nowait" | "seen"; req: string }
  | { kind: "advert" | "sync" };

const act = async (r: Relacia, a: Action) => {
  switch (a.kind) {
    case "write": return r.write(a.thread, a.text);
    case "s": case "v": return r.ask(a.thread, a.kind);
    case "stop": return r.stopMore(a.thread);
    case "new": return r.newThread(a.project, a.text, a.model, a.from);
    case "retry": return r.retry(a.id);
    case "organize": return r.organize(a.thread, a.action, a.until);
    case "drop": return r.drop(a.id);
    case "nowait": return r.dropNew(a.req);
    case "seen": return r.seenNew(a.req);
    case "advert": return r.advert();
    case "sync": return r.syncNow();
  }
};

export const okno = async (serverOnly: boolean) => {
  const token = randomBytes(18).toString("base64url");
  const clients = new Set<ServerResponse>();
  let pending: ReturnType<typeof setTimeout> | undefined;
  // Every change is one "zmena" to each open page, at most every 150 ms; the page asks for what it shows.
  const changed = () => {
    pending ??= setTimeout(() => { pending = undefined; for (const c of clients) c.write("data: zmena\n\n"); }, 150);
  };
  const r = new Relacia(changed);
  r.autoMore = true;

  const page = () => readFileSync(join(HERE, "index.html"), "utf8");
  const script = () => stripTypeScriptTypes(readFileSync(join(HERE, "ui.mts"), "utf8"));
  const json = (res: ServerResponse, body: unknown, code = 200) => {
    res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
    res.end(JSON.stringify(body));
  };

  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    const [, key, what = "", ...rest] = url.pathname.split("/");
    if (key !== token) { res.writeHead(404).end(); return; }
    if (req.method === "GET" && what === "") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "content-security-policy": "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:" });
      res.end(page());
    } else if (req.method === "GET" && what === "ui.js") {
      res.writeHead(200, { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-store" });
      res.end(script());
    } else if (req.method === "GET" && what === "stav") json(res, state(r));
    // T3's shortcuts on this computer, with his own changes (T3 keeps them there); the page falls back to T3's defaults
    else if (req.method === "GET" && what === "klavesy") {
      let rules: unknown = [];
      try { rules = JSON.parse(readFileSync(join(homedir(), ".t3/userdata/keybindings.json"), "utf8")); } catch { /* none */ }
      json(res, mergeKeys((Array.isArray(rules) ? rules : []).filter((x): x is KeyRule =>
        typeof x?.key === "string" && typeof x?.command === "string" && (x.when === undefined || typeof x.when === "string"))));
    }
    else if (req.method === "GET" && what === "vlakno") {
      const t = thread(r, decodeURIComponent(rest.join("/")));
      t ? json(res, t) : json(res, { error: "vlákno nie je v kópii" }, 404);
    } else if (req.method === "GET" && what === "udalosti") {
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
      res.write("data: zmena\n\n");
      clients.add(res);
      req.on("close", () => clients.delete(res));
    } else if (req.method === "POST" && what === "akcia") {
      let body = "";
      req.on("data", (d: Buffer) => { body += d; if (body.length > 64_000) req.destroy(); });
      req.on("end", () => {
        let a: Action;
        try { a = JSON.parse(body) as Action; } catch { json(res, { error: "zlá požiadavka" }, 400); return; }
        const failed = (e: unknown) => { r.status = `chyba: ${e instanceof Error ? e.message : String(e)}`; changed(); return r.status; };
        // A new thread has no place in the window yet, so the page waits for it to keep the text when it did not go.
        // `req`: the session took it as a request (state.newRequest tells how it goes); without one it refused it outright.
        if (a.kind === "new") {
          // One new thread at a time from the window, until it has read how the previous one ended (it acks with
          // `seen`): no result is overwritten, and each answer names its own request.
          if (r.newRequest) { json(res, { ok: false, error: "čaká sa na predošlé nové vlákno" }); return; }
          const going = r.newThread(a.project, a.text, a.model, a.from);
          const req = (r.newRequest as { req: string } | undefined)?.req; // set before newThread's first await
          void going.catch(failed).then((error) => json(res, { ok: !error, error, req }));
          return;
        }
        // The rest is answered at once: the radio takes seconds, and the page follows it through the changes.
        json(res, { ok: true });
        act(r, a).catch(failed);
      });
    } else res.writeHead(404).end();
  });
  await new Promise<void>((resolve) => server.listen(Number(process.env.MESH_OKNO_PORT ?? 0), "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;
  const url = `http://127.0.0.1:${port}/${token}/`;
  r.start();

  const quit = () => { r.close(); server.close(); process.exit(0); };
  process.on("SIGTERM", quit);
  process.on("SIGINT", quit);
  if (serverOnly) { console.log(url); return; }

  // Electron as T3 has it; a Chromium app window when there is none. Either way the window's end is this one's.
  const electron = spawn("electron", ["--ozone-platform-hint=auto", "--class=karchi-mesh-chat", HERE], { stdio: "inherit", env: { ...process.env, MESH_OKNO_URL: url } });
  electron.on("exit", quit);
  electron.on("error", () => {
    const browser = spawn("helium-browser", [`--app=${url}`, `--user-data-dir=${join(homedir(), ".local/state/mesh/okno-prehliadac")}`, "--class=karchi-mesh-chat"], { stdio: "inherit" });
    browser.on("exit", quit);
    browser.on("error", (e) => { console.error(`mesh okno: ani electron, ani helium-browser (${e.message})`); quit(); });
  });
};
