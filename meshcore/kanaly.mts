// Messages on the mesh: what came and went on the channels and between people, kept in ~/.local/state/mesh/mesh.db, and
// the hub that writes them to the radio for the Mesh tab of the bar's network window (KarchiOS, karchiNet).
// `mesh auto` runs the hub on x270. Another program that holds the radio (mesh okno) keeps what it hears here too.
import { chmodSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { execFile } from "node:child_process";
import { createServer, type Socket } from "node:net";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { DatabaseSync } from "node:sqlite";
import { CATALOGUE, FIRST, PUBLIC, onAir, openSecret, regionKey } from "./kanal.mts";
import { GATEWAY } from "./meter.mts";
import { MAX_TEXT, PUSH, Radio, radioCopies, type ChannelMessage, type Contact, type Message, type Slot } from "./radio.mts";
import { NodeLog, discovered, loadDirectory, nameOf, parsePacket } from "./uzly.mts";

export const FILE = process.env.MESH_DB ?? join(homedir(), ".local/state/mesh/mesh.db");
export const SOCKET = process.env.MESH_SOCKET ?? join(process.env.XDG_RUNTIME_DIR ?? "/tmp", "mesh.sock");

const now = () => Math.floor(Date.now() / 1000);
const PEOPLE = 1, REPEATER = 2; // NODE_TYPE in uzly.mts
const PAGE = 60;

// state of his own message: "sending", "sent" (it left the radio), "delivered" (a person's radio confirmed it), "failed".
// heard: the repeaters that were heard passing it on.
type Row = { id: number; sender: string; text: string; at: number; mine: number; state: string; hops: number | null; snr: number | null; heard: string };
export type Answer = { name: string; snr: number; heardMe: number };
export type News = { id: number; chat: string; name: string; kind: string; sender: string; text: string };
export type Chat = { id: string; kind: "channel" | "person"; name: string; secret: string; region: string; slot: number | null };

export class Store {
  private db: DatabaseSync;

  constructor(file = FILE) {
    if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA busy_timeout = 3000;
      CREATE TABLE IF NOT EXISTS chat (id TEXT PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL, secret TEXT NOT NULL,
        region TEXT NOT NULL, slot INTEGER, joined INTEGER NOT NULL, read INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS message (id INTEGER PRIMARY KEY, chat TEXT NOT NULL, sender TEXT NOT NULL, text TEXT NOT NULL,
        stamp INTEGER NOT NULL, at INTEGER NOT NULL, mine INTEGER NOT NULL, state TEXT NOT NULL, hops INTEGER, snr REAL,
        heard TEXT NOT NULL DEFAULT '[]');
      CREATE INDEX IF NOT EXISTS message_chat ON message (chat, id);
      CREATE TABLE IF NOT EXISTS node (id TEXT PRIMARY KEY, name TEXT NOT NULL, first INTEGER NOT NULL, last INTEGER NOT NULL,
        count INTEGER NOT NULL, snr REAL NOT NULL);
      CREATE TABLE IF NOT EXISTS place (id INTEGER PRIMARY KEY, net TEXT NOT NULL, lat REAL NOT NULL, lon REAL NOT NULL,
        last INTEGER NOT NULL DEFAULT 0, checks INTEGER NOT NULL DEFAULT 0, answered INTEGER NOT NULL DEFAULT 0, by TEXT NOT NULL DEFAULT '{}');
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value INTEGER NOT NULL);`);
    this.db.prepare("INSERT OR IGNORE INTO meta VALUES ('since', ?)").run(now());
    this.db.exec("INSERT OR IGNORE INTO meta SELECT 'told', COALESCE(MAX(id), 0) FROM message");
    if (file !== ":memory:") chmodSync(file, 0o600);
    if (!this.db.prepare("SELECT 1 FROM chat").get()) for (const name of FIRST) this.join(name);
  }

  close() { this.db.close(); }

  // Grows when another program wrote.
  version() { return (this.db.prepare("PRAGMA data_version").get() as { data_version: number }).data_version; }

  chats() {
    return this.db.prepare(`SELECT id, kind, name, secret, region, slot FROM chat WHERE joined ORDER BY kind, rowid`).all() as Chat[];
  }

  // The day he is on the mesh since.
  since() { return (this.db.prepare("SELECT value FROM meta WHERE key = 'since'").get() as { value: number }).value; }

  chat(id: string) { return this.chats().find((c) => c.id === id); }

  // With `secret` a closed channel: only who has the key is in. Without it an open one.
  join(name: string, region = CATALOGUE.find((c) => c.name === name)?.region ?? "", secret = name === PUBLIC.name ? PUBLIC.secret : openSecret(name)) {
    const id = `${name}:${secret.slice(0, 8)}`;
    this.db.prepare(`INSERT INTO chat (id, kind, name, secret, region, joined) VALUES (?, 'channel', ?, ?, ?, 1)
      ON CONFLICT (id) DO UPDATE SET joined = 1, region = excluded.region`).run(id, name, secret, region);
    return id;
  }

  // Its messages stay, for when he joins again.
  leave(id: string) { this.db.prepare("UPDATE chat SET joined = 0, slot = NULL WHERE id = ?").run(id); }

  left(secret: string) { return !!this.db.prepare("SELECT 1 FROM chat WHERE secret = ? AND NOT joined").get(secret); }

  person(key: string, name: string) {
    const id = key.slice(0, 12);
    this.db.prepare(`INSERT INTO chat (id, kind, name, secret, region, joined) VALUES (?, 'person', ?, ?, '', 1)
      ON CONFLICT (id) DO UPDATE SET joined = 1, name = excluded.name, secret = excluded.secret`).run(id, name, key);
    return id;
  }

  slot(id: string, slot: number) { this.db.prepare("UPDATE chat SET slot = ? WHERE id = ?").run(slot, id); }

  add(m: { chat: string; sender: string; text: string; stamp: number; mine?: boolean; state?: string; hops?: number; snr?: number | null }) {
    return Number(this.db.prepare("INSERT INTO message (chat, sender, text, stamp, at, mine, state, hops, snr) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(m.chat, m.sender, m.text, m.stamp, now(), m.mine ? 1 : 0, m.state ?? "", m.hops ?? null, m.snr ?? null).lastInsertRowid);
  }

  // The others' messages that came since the last call.
  untold() {
    const list = this.db.prepare(`SELECT m.id, m.chat, c.name, c.kind, m.sender, m.text FROM message m JOIN chat c ON c.id = m.chat
      WHERE m.id > (SELECT value FROM meta WHERE key = 'told') AND NOT m.mine AND c.joined ORDER BY m.id`).all() as News[];
    if (list.length) this.db.prepare("UPDATE meta SET value = ? WHERE key = 'told'").run(list.at(-1)!.id);
    return list;
  }

  // What became of everything he wrote to the channels he is in.
  sent() {
    return this.db.prepare(`SELECT COUNT(*) total, COALESCE(SUM(heard != '[]'), 0) passed FROM message m JOIN chat c ON c.id = m.chat
      WHERE mine AND state = 'sent' AND c.kind = 'channel' AND c.joined`).get() as { total: number; passed: number };
  }

  state(id: number, state: string) { this.db.prepare("UPDATE message SET state = ? WHERE id = ?").run(state, id); }

  heard(id: number, names: string[]) { this.db.prepare("UPDATE message SET heard = ? WHERE id = ?").run(JSON.stringify(names), id); }

  // A program that ended in the middle of sending.
  unfinished() { this.db.exec("UPDATE message SET state = 'failed' WHERE state = 'sending'"); }

  messages(chat: string, limit = PAGE) {
    const rows = this.db.prepare("SELECT id, sender, text, at, mine, state, hops, snr, heard FROM message WHERE chat = ? ORDER BY id DESC LIMIT ?").all(chat, limit + 1) as Row[];
    const list = rows.slice(0, limit).reverse().map((r) => ({ ...r, mine: !!r.mine, heard: JSON.parse(r.heard) as string[] }));
    return { chat, more: rows.length > limit, messages: list };
  }

  read(chat: string) {
    this.db.prepare("UPDATE chat SET read = COALESCE((SELECT MAX(id) FROM message WHERE chat = ?), 0) WHERE id = ?").run(chat, chat);
  }

  list() {
    const unread = this.db.prepare("SELECT COUNT(*) n FROM message m JOIN chat c ON c.id = m.chat WHERE m.chat = ? AND NOT m.mine AND m.id > c.read");
    const last = this.db.prepare("SELECT sender, text, at, mine FROM message WHERE chat = ? ORDER BY id DESC LIMIT 1");
    return this.chats().map(({ id, kind, name, region }) => {
      const l = last.get(id) as { sender: string; text: string; at: number; mine: number } | undefined;
      return { id, kind, name, region, unread: (unread.get(id) as { n: number }).n, last: l ? { ...l, mine: !!l.mine } : null };
    });
  }

  node(id: string, name: string, snr: number) {
    this.db.prepare(`INSERT INTO node VALUES (?, ?, ?, ?, 1, ?)
      ON CONFLICT (id) DO UPDATE SET name = excluded.name, last = excluded.last, count = count + 1, snr = excluded.snr`).run(id, name, now(), now(), snr);
  }

  // Where he is: a place he put on the map belongs to the Wi-Fi he had there. Without Wi-Fi the last one he put holds
  // until he connects somewhere.
  here(net: string) {
    const place = net ? this.db.prepare("SELECT id FROM place WHERE net = ?").get(net)
      : this.db.prepare("SELECT id FROM place WHERE net = '' AND id = (SELECT value FROM meta WHERE key = 'place')").get();
    const id = (place as { id: number } | undefined)?.id ?? 0;
    this.db.prepare("INSERT OR REPLACE INTO meta VALUES ('place', ?)").run(id);
    return id;
  }

  // Another click on the same Wi-Fi moves its place; what was measured there stays with it.
  put(net: string, lat: number, lon: number) {
    const old = net ? this.here(net) : 0;
    const id = old || Number(this.db.prepare("INSERT INTO place (net, lat, lon) VALUES (?, ?, ?)").run(net, lat, lon).lastInsertRowid);
    if (old) this.db.prepare("UPDATE place SET lat = ?, lon = ? WHERE id = ?").run(lat, lon, old);
    this.db.prepare("INSERT OR REPLACE INTO meta VALUES ('place', ?)").run(id);
    return id;
  }

  forget(place: number) { this.db.prepare("DELETE FROM place WHERE id = ?").run(place); }

  // What a question asked there brought: the repeaters, each with how well it heard him the last time.
  measured(place: number, at: number, by: Answer[]) {
    const row = this.db.prepare("SELECT by FROM place WHERE id = ?").get(place) as { by: string } | undefined;
    if (!row) return;
    const all = { ...JSON.parse(row.by), ...Object.fromEntries(by.map((a) => [a.name, a.heardMe])) };
    this.db.prepare("UPDATE place SET last = ?, checks = checks + 1, answered = answered + ?, by = ? WHERE id = ?").run(at, by.length ? 1 : 0, JSON.stringify(all), place);
  }

  places() {
    return (this.db.prepare("SELECT * FROM place ORDER BY last").all() as { id: number; net: string; lat: number; lon: number; last: number; checks: number; answered: number; by: string }[])
      .map((p) => ({ ...p, by: JSON.parse(p.by) as Record<string, number> }));
  }

  // When each node was heard the last time, by name.
  heardAt() {
    return new Map((this.db.prepare("SELECT name, MAX(last) last FROM node GROUP BY name").all() as { name: string; last: number }[]).map((n) => [n.name, n.last]));
  }

  nodes() {
    const total = (this.db.prepare("SELECT COUNT(*) n FROM node").get() as { n: number }).n;
    const list = this.db.prepare("SELECT id, name, last, count, snr FROM node ORDER BY last DESC LIMIT 40").all();
    // Somebody other than the radio on asus: that one says nothing about the network.
    const last = this.db.prepare("SELECT name, last, snr FROM node WHERE id != ? ORDER BY last DESC LIMIT 1").get(GATEWAY) ?? null;
    return { total, last, today: (this.db.prepare("SELECT COUNT(*) n FROM node WHERE last > ?").get(now() - 86400) as { n: number }).n, list };
  }
}

// The radio's channels and the ones he joined made the same: the rest of what is here works with their slots.
export const matchSlots = async (radio: Pick<Radio, "slots" | "setSlot">, store: Store) => {
  const slots = await radio.slots();
  for (const s of slots.filter((s) => s.name)) {
    if (store.left(s.secret)) await radio.setSlot(Object.assign(s, { name: "", secret: "" }));
    else if (!store.chats().some((c) => c.secret === s.secret)) store.join(s.name, undefined, s.secret);
  }
  for (const c of store.chats().filter((c) => c.kind === "channel")) {
    let slot = slots.find((s) => s.name && s.secret === c.secret);
    if (!slot) {
      slot = slots.find((s) => !s.name);
      if (!slot) throw new Error("the radio has no room for another channel");
      await radio.setSlot(Object.assign(slot, { name: c.name, secret: c.secret }));
    }
    store.slot(c.id, slot.index);
  }
};

// Everything that comes while this program holds the radio goes to the store. Returns where its direct messages go.
export const keep = (radio: Radio, store: Store, contacts: () => Contact[]) => {
  const copy = radioCopies();
  radio.onChannel((m: ChannelMessage) => {
    const chat = store.chats().find((c) => c.kind === "channel" && c.slot === m.index);
    if (!chat || copy(chat.id, m.timestamp, m.text)) return;
    const [, sender, text] = m.text.match(/^(.*?): (.*)$/s) ?? ["", "", m.text];
    store.add({ chat: chat.id, sender: sender!, text: text!, stamp: m.timestamp, snr: m.snr, ...(m.hops === 255 ? {} : { hops: m.hops }) });
  });
  return (m: Message) => {
    if (GATEWAY.startsWith(m.from) || copy(m.from, m.timestamp, m.text)) return;
    const who = contacts().find((c) => c.key.startsWith(m.from));
    const chat = store.person(who?.key ?? m.from, who?.name ?? m.from);
    store.add({ chat, sender: who?.name ?? m.from, text: m.text, stamp: m.timestamp, snr: m.snr, ...(m.pathLen === 255 ? {} : { hops: m.pathLen & 63 }) });
  };
};

type Ask = { cmd?: string; chat?: string; text?: string; limit?: number; lat?: number; lon?: number; place?: number; name?: string; region?: string; secret?: string };
type Client = { socket: Socket; chat?: string; limit: number };
const ADVERT_EVERY = 300; // s; the network asks for few of them
const CHECK_EVERY = 900, CHECK_AGAIN = 31, CHECK_TAKES = 10; // s; a repeater answers 4 times in 2 min

export class Hub {
  private store: Store;
  private radio: Radio | undefined;
  private self: { name: string; key: string } | undefined;
  private contacts: Contact[] = [];
  private nodes: NodeLog;
  private clients = new Set<Client>();
  private work: Promise<unknown> = Promise.resolve();
  private telling: NodeJS.Timeout | undefined;
  private version: number;
  private takeDirect: (m: Message) => void = () => {};
  private advertAt = 0;
  // His messages whose repeats are listened for: the encrypted part, and the repeaters heard so far.
  private echoes = new Map<string, { id: number; by: Set<string> }>();
  // Which repeaters answered the last question who is in range.
  private check = { at: 0, tag: 0, by: new Map<string, Answer>() };
  // Gets every message from others once, whichever program took it from the radio.
  onNews: (news: News[]) => void = () => {};
  // The Wi-Fi he is on, "" for none.
  net = () => new Promise<string>((resolve) => execFile("nmcli", ["-t", "-e", "no", "-f", "ACTIVE,SSID", "device", "wifi", "list", "--rescan", "no"],
    (_, out) => resolve(out?.split("\n").find((l) => l.startsWith("yes:"))?.slice(4) ?? "")));
  present = () => existsSync("/dev/meshcore");

  constructor(store: Store, socket = SOCKET) {
    this.store = store;
    store.unfinished();
    this.version = store.version();
    const directory = loadDirectory();
    this.nodes = new NodeLog(() => [...this.contacts, ...directory], () => this.self?.key);
    rmSync(socket, { force: true });
    createServer((s) => this.client(s)).listen(socket, () => chmodSync(socket, 0o600)).unref();
    // The program that holds the radio now writes to the same store.
    setInterval(() => {
      if (this.version === (this.version = store.version())) return;
      this.news();
      this.tell();
    }, 1000).unref();
    setInterval(() => void this.reach().catch(() => {}), CHECK_EVERY * 1000).unref();
  }

  private news() {
    const news = this.store.untold();
    if (news.length) this.onNews(news);
  }

  // The window opens at that chat, on one screen.
  show(chat: string) {
    for (const c of [...this.clients].slice(0, 1)) this.say(c, { show: chat });
  }

  private async reach() {
    if (now() - this.check.at < CHECK_AGAIN) return;
    await this.held(async (radio) => {
      const tag = Math.floor(Math.random() * 2 ** 32);
      this.check = { at: now(), tag, by: new Map() };
      await radio.discover(tag);
    });
    this.tell();
    const asked = this.check;
    setTimeout(() => {
      void this.net().then((net) => {
        if (asked === this.check) this.store.measured(this.store.here(net), asked.at, [...asked.by.values()]);
        this.tell();
      });
    }, CHECK_TAKES * 1000).unref();
  }

  // Repeaters of the network, heard from lately, with those this radio heard; the places he measured at.
  private async map() {
    const heard = this.store.heardAt();
    const month = now() - 30 * 86400;
    const nodes = loadDirectory().filter((n) => n.type === REPEATER && n.lat && (n.last ?? 0) > month)
      .map((n) => ({ name: n.name, lat: n.lat, lon: n.lon, last: n.last, heard: heard.get(n.name) ?? 0 }));
    return { nodes, here: this.store.here(await this.net()), places: this.store.places() };
  }

  // One thing at a time with the radio.
  private queue<T>(job: () => Promise<T>) {
    const done = this.work.then(job);
    this.work = done.catch(() => {});
    return done;
  }

  // The radio is here and nobody else wants it. Resolves when it is ready, rejects when it is not.
  async attach(radio: Radio) {
    this.self = await radio.start();
    this.contacts = await radio.contacts();
    await matchSlots(radio, this.store);
    this.takeDirect = keep(radio, this.store, () => this.contacts);
    radio.onPush((f) => {
      if (f[0] === PUSH.msgWaiting) void this.queue(() => this.drain()).catch(() => {});
      if (f[0] === PUSH.logRxData) this.heard(f);
      if (f[0] === PUSH.control) this.answered(f);
      if (f[0] === PUSH.newAdvert || f[0] === PUSH.advert) void this.queue(async () => { this.contacts = await radio.contacts(); this.tell(); }).catch(() => {});
    });
    this.radio = radio;
    await this.queue(() => this.drain());
    this.tell();
    this.check.at = 0;
    await this.reach().catch(() => {});
  }

  detach() {
    this.radio = undefined;
    this.check = { at: 0, tag: 0, by: new Map() };
    this.echoes.clear();
    this.store.unfinished();
    this.tell();
  }

  private async drain() {
    for (const m of (await this.radio?.drain()) ?? []) this.takeDirect(m);
    this.news();
    this.tell();
  }

  private answered(frame: Uint8Array) {
    const a = discovered(frame);
    if (!a || a.tag !== this.check.tag) return;
    const name = nameOf(a.key, [...this.contacts, ...loadDirectory()]);
    this.check.by.set(a.key, { name: name === a.key ? a.key.slice(0, 8) : name, snr: a.snr, heardMe: a.heardMe });
    this.store.node(a.key, this.check.by.get(a.key)!.name, a.snr);
    this.tell();
  }

  private heard(frame: Uint8Array) {
    const p = parsePacket(frame);
    this.nodes.add(frame);
    if (p.heardFrom) {
      const n = this.nodes.nodes.get(p.heardFrom)!;
      this.store.node(n.id, n.name, n.snr);
      this.tell(2000);
    }
    if (!p.channel || !p.heardFrom) return;
    const echo = this.echoes.get(Buffer.from(p.payload.subarray(3)).toString("hex"));
    if (!echo || echo.by.has(p.heardFrom)) return;
    echo.by.add(p.heardFrom);
    this.store.heard(echo.id, [...echo.by].map((id) => nameOf(id, [...this.contacts, ...loadDirectory()])));
    this.tell();
  }

  private status() {
    const { radio, self } = this;
    return {
      radio: { state: radio ? "on" : this.present() ? "busy" : "off", name: self?.name ?? "", key: self?.key ?? "" },
      maxBytes: MAX_TEXT - Buffer.byteLength(self?.name ?? "") - 2,
      maxPerson: MAX_TEXT,
      chats: this.store.list(),
      offer: CATALOGUE.filter((c) => !this.store.chats().some((j) => j.name === c.name)),
      people: this.contacts.filter((c) => c.type === PEOPLE && c.key !== GATEWAY).map((c) => ({ id: c.key.slice(0, 12), name: c.name })),
      nodes: this.store.nodes(),
      advertAt: this.advertAt,
      check: { at: this.check.at, until: this.check.at + CHECK_TAKES, by: [...this.check.by.values()].sort((a, b) => b.heardMe - a.heardMe) },
      sent: this.store.sent(),
      since: this.store.since(),
    };
  }

  // Several changes at once are told once.
  private tell(after = 50) {
    this.telling ??= setTimeout(() => {
      this.telling = undefined;
      for (const c of this.clients) this.say(c);
    }, after);
  }

  private say(c: Client, more: object = {}) {
    const open = c.chat && this.store.chat(c.chat) ? this.store.messages(c.chat, c.limit) : null;
    c.socket.write(`${JSON.stringify({ ...this.status(), open, ...more })}\n`);
  }

  private client(socket: Socket) {
    const c: Client = { socket, limit: PAGE };
    this.clients.add(c);
    socket.on("error", () => {});
    socket.on("close", () => this.clients.delete(c));
    createInterface({ input: socket }).on("line", (line) => {
      void (async () => {
        try {
          const ask = JSON.parse(line) as Ask;
          const done = await this.answer(c, ask);
          this.say(c, { ...(done && { done }), ...(["map", "here", "forget"].includes(ask.cmd ?? "") && { map: await this.map() }) });
        } catch (e) {
          this.say(c, { error: e instanceof Error ? e.message : String(e) });
        }
      })();
    }).on("error", () => {});
    this.say(c);
  }

  private async answer(c: Client, ask: Ask): Promise<string | void> {
    const chat = ask.chat ? this.store.chat(ask.chat) : undefined;
    switch (ask.cmd) {
      case "open":
        c.chat = ask.chat;
        c.limit = Math.min(Math.max(ask.limit ?? PAGE, PAGE), 2000);
        return;
      case "read":
        if (chat) this.store.read(chat.id);
        return this.tell();
      case "send":
        if (!chat) throw new Error("no such chat");
        return this.send(chat, (ask.text ?? "").trim());
      case "join": {
        const given = (ask.name ?? "").trim();
        const secret = ask.secret?.trim();
        const name = given === PUBLIC.name || secret ? given : `#${given.replace(/^#/, "").toLowerCase()}`;
        if (!secret && name !== PUBLIC.name && !/^#[a-z0-9-]{1,29}$/.test(name)) throw new Error("A channel name has letters without accents, digits and -");
        if (secret && (!name || Buffer.byteLength(name) > 31)) throw new Error("A channel name has 1 to 31 letters");
        const key = secret && (/^[0-9a-f]{32}$/i.test(secret) ? secret.toLowerCase() : Buffer.from(secret, "base64").toString("hex"));
        if (secret && key?.length !== 32) throw new Error("A channel key has 16 bytes, in hex or base64");
        const region = ask.region?.trim().toLowerCase();
        if (region && !/^[a-z0-9-]{1,29}$/.test(region)) throw new Error("A region looks like sk or sk-za");
        c.chat = this.store.join(name, region, key || undefined);
        await this.match();
        return "joined";
      }
      case "leave":
        if (!chat) return;
        this.store.leave(chat.id);
        if (chat.kind === "channel") await this.match();
        return "left";
      case "person": {
        const who = this.contacts.find((p) => p.key.slice(0, 12) === ask.name);
        if (!who) throw new Error("the radio does not know them");
        c.chat = this.store.person(who.key, who.name);
        return this.tell();
      }
      case "map":
        return;
      case "here": {
        if (!(Math.abs(ask.lat ?? NaN) <= 90 && Math.abs(ask.lon ?? NaN) <= 180)) throw new Error("no such place");
        const place = this.store.put(await this.net(), ask.lat!, ask.lon!);
        // The last answer is from here too, unless the next one is on its way.
        const { at, by } = this.check;
        if (at && now() - at > CHECK_TAKES && now() - at < CHECK_EVERY) this.store.measured(place, at, [...by.values()]);
        else await this.reach().catch(() => {});
        return;
      }
      case "forget":
        return this.store.forget(ask.place ?? 0);
      case "check":
        return this.reach();
      case "advert": {
        const wait = this.advertAt + ADVERT_EVERY - now();
        if (wait > 0) throw new Error(`Announced a moment ago, again in ${Math.ceil(wait / 60)} min`);
        await this.held((radio) => radio.advertFlood());
        this.advertAt = now();
        this.tell();
        return "announced";
      }
      default:
        throw new Error(`unknown command ${JSON.stringify(ask.cmd)}`);
    }
  }

  private held<T>(job: (radio: Radio) => Promise<T>) {
    return this.queue(() => {
      if (!this.radio) throw new Error(this.present() ? "T3 over mesh is using the radio" : "The radio is not plugged in");
      return job(this.radio);
    });
  }

  // A radio that is away gets them when it comes back (attach).
  private async match() {
    if (this.radio) await this.held((radio) => matchSlots(radio, this.store));
    this.tell();
  }

  private async send(chat: Chat, text: string): Promise<string> {
    if (!text) throw new Error("nothing to send");
    const size = Buffer.byteLength(text), most = chat.kind === "channel" ? MAX_TEXT - Buffer.byteLength(this.self?.name ?? "") - 2 : MAX_TEXT;
    if (size > most) throw new Error(`${size} bytes, one message carries ${most}`);
    return this.held(async (radio) => {
      const me = this.self!.name, stamp = now();
      const id = this.store.add({ chat: chat.id, sender: me, text, stamp, mine: true, state: "sending" });
      this.tell();
      try {
        if (chat.kind === "person") {
          const r = await radio.sendText(chat.secret, text, 0, stamp);
          this.store.state(id, r.delivered ? "delivered" : "failed");
        } else {
          this.echoes.set(onAir(chat.secret, me, text, stamp), { id, by: new Set() });
          if (this.echoes.size > 50) this.echoes.delete(this.echoes.keys().next().value!);
          await radio.sendChannel({ index: chat.slot!, name: chat.name, secret: chat.secret } satisfies Slot, text, chat.region ? regionKey(chat.region) : undefined, stamp);
          this.store.state(id, "sent");
        }
      } catch (e) {
        this.store.state(id, "failed");
        throw e;
      } finally {
        this.store.read(chat.id);
        this.tell();
      }
      return "sent";
    });
  }
}
