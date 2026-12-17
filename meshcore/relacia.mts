// The session of T3 over the mesh on x270, shared by the window (`mesh okno`, okno.mts) and the terminal (`mesh app`):
// the radio taken and taken again after a replug, the gateway's replies joined into whole replies and filed under
// their threads in the mirror (zrkadlo.mts), what is typed sent to the gateway on asus, whether asus is in reach, the
// copy of the threads refreshed while online, and the nodes the radio hears. Both views only draw it and call it.
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { openGateway, reachable, type Gateway } from "./klient.mts";
import { DEFAULT_MODEL, MODELS, modelKey, providerOf, type Model } from "./modely.mts";
import { MAX_TEXT, PUSH, type Message } from "./radio.mts";
import { NodeLog, loadDirectory, onModem, refreshDirectory, type Known } from "./uzly.mts";
import { GATEWAY_MACHINE, MIRROR, address, addMessage, loadMirror, patchThread, machineOf, shortId, stubId, sync, thisMachine, type Mirror, type Msg, type Thread } from "./zrkadlo.mts";

export const SYSTEM = "asus"; // the gateway's own entry: replies that belong to no thread (ls, ?, errors)
export const ADVERT_EVERY = 5 * 60_000; // a flood advert goes through the whole network: not more often
// The projects `new` starts a thread in: mesh-t3's defaults on asus (its config.json may add more), the first by default.
export const NEW_PROJECTS: readonly (readonly [alias: string, name: string])[] = [["scratch", "bez projektu"], ["spotrex", "SPOTREX"], ["weft", "Weft"]];

// A thread's status as T3 names it, in words.
const statusText: Record<string, string> = { running: "beží", completed: "hotové", failed: "zlyhalo", idle: "nečinné", interrupted: "prerušené", cancelled: "zrušené", rolled_back: "vrátené späť", waiting: "čaká na teba", "waiting-input": "čaká na teba" };
export const said = (status: string) => statusText[status] ?? status;
// The mark mesh-t3 puts after a thread's id ("<id> <mark>: <text>"); "+" is the rest of a long reply.
const statusOf: Record<string, string> = { "✓": "completed", "? čaká": "waiting-input", "!": "failed", "▶": "running" };

// The gateway's replies, joined from their pieces: "▶ <id> beží" alone, else everything up to ■. A reply about a
// thread starts with "<id> <mark>: "; <id> is the short id, with @<machine> for a thread of another machine than asus.
// Every piece but a reply's first starts with », so a piece without it starts a new reply: a reply whose last piece got
// lost ends there (or after GAP of silence, `flush`) and is given as it is, marked, so the next reply is not glued to
// it and filed under the wrong thread. A continuation whose start got lost is given without a thread.
// `%req`: the number of the `new` whose thread this is, in its first reply (modely.mts parseNew).
const HEAD = /^([0-9a-f]{6})(?:@([a-z0-9]+))?(?:%([0-9a-z]{1,3}))? ([^:\n]{1,40}): ([\s\S]*)$/;
const RUN = /^▶ ([0-9a-f]{6})(?:@([a-z0-9]+))?(?:%([0-9a-z]{1,3}))? beží\n$/;
const GAP = 3 * 60_000; // the pieces of one reply go one right after another
export const LOST_END = " … (koniec sa stratil: /s)";
// The end of a reply cut for the radio: "[+<radio messages left>, v <id>]"; v asks for the next three.
export const MORE = /\s*\[\+(\d+), v [^\]]*\]\s*$/;
export const LOST_START = "(začiatok sa stratil) … ";
export type Reply = { kind: "running" | "reply"; short?: string; machine?: string; req?: string; raw: string; body: string; status?: string; cont?: boolean };
export const replies = () => {
  let piece = "", last = 0;
  const done = (raw: string): Reply => {
    const m = raw.match(HEAD);
    if (!m) return { kind: "reply", raw, body: raw };
    const status = statusOf[m[4]!] ?? (/^[a-z]+$/.test(m[4]!) ? m[4]! : undefined);
    return { kind: "reply", short: m[1]!, machine: m[2] ?? GATEWAY_MACHINE, ...(m[3] ? { req: m[3] } : {}), raw, body: m[5]!, status, cont: m[4] === "+" };
  };
  const lost = (): Reply[] => {
    if (!piece) return [];
    const r = { ...done(piece.trimEnd() + LOST_END), status: undefined };
    piece = "";
    return [r];
  };
  const add = (text: string, now = Date.now()): Reply[] => {
    last = now;
    let out: Reply[] = [];
    if (text.startsWith("»")) piece = piece ? piece + text.slice(1) : LOST_START + text.slice(1);
    else {
      out = lost();
      const run = text.match(RUN);
      if (run) return [...out, { kind: "running", short: run[1]!, machine: run[2] ?? GATEWAY_MACHINE, ...(run[3] ? { req: run[3] } : {}), raw: text.trim(), body: "", status: "running" }];
      piece = text;
    }
    if (!piece.trimEnd().endsWith("■")) return out;
    const raw = piece.trimEnd().replace(/\s*■$/, "");
    piece = "";
    return [...out, done(raw)];
  };
  // Called now and then: a reply that has waited GAP for its next piece will not get it.
  const flush = (now = Date.now()) => (piece && now - last > GAP ? lost() : []);
  return Object.assign(add, { flush });
};

// A reply cut for the radio and its rest asked for with v are one message; `more` is how many radio messages are left.
const sameStart = (a: string, b: string) => {
  const head = a.replace(LOST_END, "").trimEnd();
  const n = Math.min(60, head.length, b.length);
  return n > 0 && head.slice(0, n) === b.slice(0, n);
};

export const joined = (messages: Msg[]) => {
  const out: (Msg & { more?: number })[] = [];
  let incomplete: (Msg & { more?: number }) | undefined;
  for (const m of messages) {
    const cut = m.role === "assistant" && m.via;
    const more = cut ? Number(m.text.match(MORE)?.[1]) || undefined : undefined;
    // The gateway cut the text after a line break or space and added " [+N, v id]": what is left before it, minus
    // that one space, is the break the text had there.
    const text = cut ? m.text.replace(MORE, (tail) => tail.match(/^\s*/)![0].slice(0, -1)) : m.text;
    const prev = out.at(-1);
    // The rest goes onto its reply's start, also past a message typed while it was coming; only onto a part that came
    // over the radio too: a copy taken meanwhile replaces those parts with T3's whole reply.
    const start = m.cont ? out.findLast((o) => o.role === "assistant") : undefined;
    if (start?.via) Object.assign(start, { text: start.text + text, more, at: m.at });
    // The same reply again from its start (Posledná odpoveď) takes the place of a copy that came incomplete, also
    // above a message typed after it; it is an `s` reply that begins as that copy.
    else if (m.again && (incomplete = out.findLast((o) => o.role === "assistant"))?.via && (incomplete.more || incomplete.text.endsWith(LOST_END))
      && sameStart(incomplete.text, text)) Object.assign(incomplete, { ...m, text, more });
    else out.push({ ...m, text: m.cont ? `… ${text}` : text, more });
  }
  return out;
};

// T3's snooze (threadSettled.ts): a thread stays snoozed until its time, unless a question or a failure came after it was snoozed (one
// already there when he snoozed it means „ask me later“).
// Times compared as times (the copy and the radio write them differently). A failure counts while the last run is
// failed (T3 looks at the runtime's state, which the copy does not carry).
const after = (a?: string, b?: string) => !!a && !!b && Date.parse(a) > Date.parse(b);
export const asleep = (t: Thread, now = Date.now()) => !!t.snoozedUntil && Date.parse(t.snoozedUntil) > now && !(
  (t.waiting && (!t.snoozedAt || !t.questionAt || after(t.questionAt, t.snoozedAt)))
  || (t.status === "failed" && (!t.snoozedAt || after(t.failedAt, t.snoozedAt))));

// What a thread's menu can do over the radio (gateway `o`; settle goes as the short `d`, a model as `m <id> <alias>`),
// and how the copy shows it. `until` is the time of a snooze and the alias of a model.
export type Organize = "settle" | "unsettle" | "snooze" | "unsnooze" | "archive" | "pin" | "unpin" | "stop" | "model";
const ORGANIZED: Record<Organize, (until?: string) => Partial<Thread> | null> = {
  settle: () => ({ settled: true }), unsettle: () => ({ settled: false }),
  snooze: (until) => ({ snoozedUntil: until, snoozedAt: new Date().toISOString() }), unsnooze: () => ({ snoozedUntil: undefined }),
  archive: () => null, pin: () => ({ pinned: true }), unpin: () => ({ pinned: false }), stop: () => ({ status: "interrupted" }),
  model: (alias) => {
    const m = MODELS.find((x) => x.alias === alias);
    return m ? { model: m.label, modelKey: modelKey(m), provider: providerOf(m.provider) } : {};
  },
};
export const ORGANIZE_SAID: Record<Organize, string> = {
  settle: "uzavreté", unsettle: "znovu otvorené", snooze: "odložené", unsnooze: "odloženie zrušené", archive: "archivované",
  pin: "pripnuté", unpin: "odopnuté", stop: "zastavené", model: "model zmenený",
};

export type NewRequest = {
  req: string; text: string; project: string; model?: string; from?: string; machine: string;
  state: "posiela sa" | "doručené" | "založené" | "nedoručené" | "odmietnuté" | "zrušené"; error?: string; thread?: string;
  maybe?: boolean; // doručené without asus's confirmation: it went out, an answer may or may not come
  long?: boolean; // it went as several radio messages
};

// A message typed in the window on its way to asus; once delivered it moves into the thread in the mirror.
export type Outgoing = { id: number; thread: string; text: string; at: number; state: "posiela sa" | "nedoručené"; error?: string };

export class Relacia {
  mirror: Mirror = loadMirror();
  readonly here = thisMachine();
  online: boolean | undefined;
  t3: Gateway | undefined;
  radioState = "hľadám rádio…";
  delivery: { ok: boolean; at: number } | undefined;
  lastAdvert: number;
  status: string | undefined; // the last event, in words
  readonly systemLog: { text: string; at: number }[] = [];
  readonly outbox: Outgoing[] = [];
  readonly waiting = new Map<string, number>(); // thread id → when its message was delivered, until its reply comes
  readonly nodes: NodeLog;
  // The newest new thread from sending to its first reply, by its request number: the one place that knows how it
  // went, so the window only shows it (and gives back text, link, model and project when it did not start).
  newRequest: NewRequest | undefined;
  // The window asks for the rest of a long reply by itself, three radio messages at a time, as v typed by hand would,
  // until the end or until stopMore; `fetching` are the threads whose rest is on its way (since when). A `v` that did
  // not reach asus, or whose part got lost on the way, ends it, so the window offers „Zobraziť ďalej“ again.
  autoMore = false;
  readonly fetching = new Map<string, number>();
  // Threads whose asked-for part never came: the gateway moved on when it sent it, so another `v` would skip it;
  // `s` sends the whole reply again from its start.
  // Kept on disk: after the window is closed and opened again, the gateway has still moved past the missing part.
  readonly restLost = new Set<string>();
  // An `s` or `v` that reached asus: its reply comes in seconds, not after an agent's run, so one that has not come
  // in a minute was lost on the way.
  // o: settle, snooze and so on (its answer takes a short agent run on the thread's machine, up to a few minutes)
  private asked = new Map<string, { what: "s" | "v" | "o"; at: number; sending?: boolean; action?: Organize; until?: string }>();
  // When each thread's last reply came: a reply can beat the radio's confirmation of the command it answers.
  // Which reply (counted in `replies`) last started in each thread, not the rest of an earlier one still coming.
  private answeredAt = new Map<string, number>();
  private replies = 0;
  private lastSent = ""; // the last command sent: a lost part answered without a number belongs to it
  // A thread waits for its message's answer (an agent's run, minutes: `forAnswer`) or for an `s` or `v` (seconds:
  // `asked`), both at once too; a reply's start answers an `s` first, since that comes back long before an agent's run ends.
  private forAnswer = new Set<string>();
  private wait(id: string) {
    if (!this.forAnswer.has(id) && !this.asked.has(id)) this.waiting.delete(id);
    else if (!this.waiting.has(id)) this.waiting.set(id, Date.now());
  }
  private stopped = new Set<string>();
  private mirrorTime = 0;
  private contactsKnown: Known[] = [];
  private directory = loadDirectory();
  // `known`: the short ids of its machine's threads when it was sent (a stub and its real thread share one), so the new
  // one is told apart if the copy brings it first.
  // `req`: its number, which the gateway echoes, so an answer finds its own request even out of order.
  // `dropped`: the window stopped waiting for it; a late answer still gets its row, but the window does not jump to it.
  private pendingNew: { project: string; text: string; model?: Model; machine?: string; known?: Set<string>; req?: string; dropped?: boolean; at?: number }[] = [];
  // Random, so a late answer to a window that was closed and opened again does not match a new request.
  private newReq = () => Math.floor(Math.random() * 46656).toString(36);
  private assemble = replies();
  private syncing = false;
  private readingRoute = false;
  private readAgain: (() => void)[] = [];
  private timers: ReturnType<typeof setInterval>[] = [];
  private nextOut = 1;
  private closed = false;
  private changed: () => void;
  // A flood advert goes through the whole network: at most one per 5 minutes, also across closing and opening the window.
  private advertFile = join(homedir(), ".local/state/mesh/ohlas");
  private lostFile = join(homedir(), ".local/state/mesh/stratene.json");
  private readLost(): string[] { try { return JSON.parse(readFileSync(this.lostFile, "utf8")) as string[]; } catch { return []; } }
  private lost(id: string, yes: boolean) {
    if (yes === this.restLost.has(id)) return;
    if (yes) this.restLost.add(id); else this.restLost.delete(id);
    try { mkdirSync(dirname(this.lostFile), { recursive: true }); writeFileSync(this.lostFile, JSON.stringify([...this.restLost])); } catch {}
  }

  constructor(changed: () => void) {
    this.changed = changed;
    this.lastAdvert = this.readAdvert();
    for (const id of this.readLost()) this.restLost.add(id);
    this.nodes = new NodeLog(() => [...this.contactsKnown, ...this.directory], () => this.t3?.self.key);
    this.reload();
  }

  // Background: the radio, whether asus is in reach, the copy on disk, the node names, a reply whose end got lost.
  start() {
    void this.take();
    void this.probe();
    this.timers.push(
      setInterval(() => void this.probe(), 20_000),
      setInterval(() => { if (this.reload()) this.changed(); }, 5000),
      setInterval(() => { for (const r of this.assemble.flush()) this.onReply(r); this.changed(); }, 30_000), // "pred N min", a lost end
      setInterval(() => { if (this.dropStale()) this.changed(); }, 5000),
    );
  }

  close() {
    this.closed = true;
    for (const t of this.timers) clearInterval(t);
    this.t3?.radio.close();
    this.t3 = undefined;
  }

  // Whether the copy on disk changed (mesh auto refreshes it too).
  reload() {
    try {
      const t = statSync(MIRROR).mtimeMs;
      if (t === this.mirrorTime) return false;
      this.mirrorTime = t;
      this.mirror = loadMirror();
      return true;
    } catch { return false; } // no copy yet
  }

  threads(machine?: string, project?: string) {
    const real = new Set(Object.values(this.mirror.threads).filter((t) => !t.id.startsWith("mesh:")).map((t) => stubId(shortId(t.id), machineOf(t))));
    return Object.values(this.mirror.threads)
      .filter((t) => !real.has(t.id)) // a stub whose real thread the copy already brought
      .filter((t) => (!machine || machineOf(t) === machine) && (!project || t.project === project))
      .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
  }

  // Why a thread cannot be written to from here, or undefined. A thread of this very machine: the gateway reaches it
  // only over the internet, which is down when the radio is needed, and its agent needs the internet anyway.
  readOnly(t: Thread) {
    if (machineOf(t) !== this.here || this.here === GATEWAY_MACHINE) return undefined;
    return `vlákno je na tomto počítači (${this.here}); bez internetu jeho agent nebeží, napíš mu v T3`;
  }

  // Actions. Each resolves when the radio has done its part; what happened is in `status`.

  // A message to a thread, or a gateway command as typed (ls, ?) to SYSTEM.
  async write(threadId: string, text: string) {
    const line = text.trim();
    if (!line) return;
    if (threadId === SYSTEM) { this.say(`> ${line}`); await this.send(line); return; }
    const t = this.mirror.threads[threadId];
    if (!t) { this.event("vlákno už nie je v kópii"); return; }
    const why = this.readOnly(t);
    if (why) { this.event(why); return; }
    this.stopped.delete(threadId);
    const out: Outgoing = { id: this.nextOut++, thread: threadId, text: line, at: Date.now(), state: "posiela sa" };
    this.outbox.push(out);
    await this.deliver(out);
  }

  stopMore(threadId: string) {
    this.stopped.add(threadId);
    this.fetching.delete(threadId);
    this.changed();
  }

  async retry(id: number) {
    const out = this.outbox.find((o) => o.id === id);
    if (out && out.state === "nedoručené") await this.deliver(out);
  }

  drop(id: number) {
    const i = this.outbox.findIndex((o) => o.id === id);
    if (i >= 0) this.outbox.splice(i, 1);
    this.changed();
  }

  // The thread's last reply again (s) or the rest of a long reply (v).
  // The thread's last reply again (s) or the rest of a long reply (v).
  async ask(threadId: string, what: "s" | "v") {
    const t = this.mirror.threads[threadId];
    if (!t) { this.event("vyber vlákno"); return; }
    const why = this.readOnly(t);
    if (why) { this.event(why); return; }
    this.stopped.delete(threadId);
    // Asked before it goes: its reply can come before the radio confirms the command.
    if (what === "s") this.fetching.delete(threadId); // the reply starts over; its own [+N] fetches the rest again
    const entry: { what: "s" | "v"; at: number; sending?: boolean } = { what, at: Date.now(), sending: true };
    this.asked.set(threadId, entry);
    this.wait(threadId);
    const sent = await this.send(`${what} ${address(t)}`);
    // The minute for its reply counts from delivery: a send behind others can take long.
    if (this.asked.get(threadId) === entry) { if (sent) Object.assign(entry, { at: Date.now(), sending: false }); else { this.asked.delete(threadId); this.fetching.delete(threadId); } }
    this.wait(threadId);
    this.changed();
    return sent;
  }

  // Settle, snooze… a thread over the radio. `until`: for snooze, an ISO time.
  async organize(threadId: string, action: Organize, until?: string) {
    const t = this.mirror.threads[threadId];
    if (!t) { this.event("vyber vlákno"); return; }
    const why = this.readOnly(t);
    if (why) { this.event(why); return; }
    const entry = { what: "o" as const, action, until, at: Date.now(), sending: true };
    this.asked.set(threadId, entry);
    this.wait(threadId);
    const sent = await this.send(action === "settle" ? `d ${address(t)}` : action === "model" ? `m ${address(t)} ${until}`
      : `o ${address(t)} ${action}${until ? ` ${until}` : ""}`);
    if (this.asked.get(threadId) === entry) { if (sent) Object.assign(entry, { at: Date.now(), sending: false }); else this.asked.delete(threadId); }
    this.wait(threadId);
    this.changed();
    return sent;
  }
  organizing(threadId: string) { return this.asked.get(threadId)?.what === "o" ? this.asked.get(threadId)!.action : undefined; }

  // A reply to `s` or `v` (also the window's own `v`) comes about 12 s after delivery; one that has not come in a
  // minute was lost.
  private dropStale() {
    let expired = false;
    for (const p of this.pendingNew.filter((x) => x.at && Date.now() - x.at > 35 * 60_000 && !x.dropped)) {
      // Unknown how it went: the window stops waiting and gets the text back with a warning, and a late answer
      // still files its row (kept as dropped for a day).
      expired = true;
      p.dropped = true;
      const nr = this.newRequest;
      if (nr && nr.req === p.req && (nr.state === "posiela sa" || nr.state === "doručené")) Object.assign(nr, { state: "odmietnuté", error: "odpoveď neprišla ani za 35 minút", maybe: true });
    }
    this.pendingNew = this.pendingNew.filter((x) => !x.at || Date.now() - x.at < 86_400_000);
    const before = this.asked.size;
    for (const [id, { what, at, sending }] of this.asked) if (!sending && Date.now() - at > (what === "o" ? 240_000 : 60_000)) {
      this.asked.delete(id);
      this.wait(id);
      this.fetching.delete(id);
      if (what === "v") this.lost(id, true);
      this.status = what === "v" ? "časť odpovede sa stratila; „Stiahnuť odznova“ ju vypýta celú"
        : what === "o" ? "potvrdenie úpravy vlákna neprišlo; uvidíš ju po obnovení kópie, alebo skús znova" : "odpoveď sa cestou stratila; skús „Posledná odpoveď“ znova";
    }
    return expired || this.asked.size < before;
  }

  // Undefined once asus has the command, else why not (the window then keeps the text to send again).
  // `model`: an alias of MODELS; `~alias` at the start of the text works too, as typed in `mesh app`.
  // `from`: the address of a thread the new one goes on from (the gateway gives its agent the full id).
  async newThread(project: string, text: string, model?: string, from?: string) {
    // `~alias` typed at the start counts only when no model was picked and it names one (`~/weft` is text).
    const typed = model === undefined ? text.trim().match(/^~(\S+)\s*/) : null;
    const typedModel = typed ? MODELS.find((m) => m.alias === typed[1]!.toLowerCase()) : undefined;
    const chosen = model !== undefined ? MODELS.find((m) => m.alias === model.toLowerCase()) : typedModel;
    if (model !== undefined && !chosen) return `neznámy model; ${MODELS.map((m) => `~${m.alias}`).join(" ")}`;
    const body = (typedModel ? text.trim().slice(typed![0].length) : text).trim();
    if (!body) return "prázdna správa";
    const name = NEW_PROJECTS.find(([alias]) => alias === project)?.[1] ?? project;
    const earlier = from ? Object.values(this.mirror.threads).find((t) => address(t) === from) : undefined;
    const machine = earlier ? machineOf(earlier) : GATEWAY_MACHINE;
    this.reload();
    const known = new Set(Object.values(this.mirror.threads).filter((t) => machineOf(t) === machine).map((t) => shortId(t.id)));
    const req = this.newReq();
    const pending: (typeof this.pendingNew)[number] = { project: earlier ? earlier.project : name === "bez projektu" ? "" : name, text: body, model: chosen, machine, known, req, at: Date.now() };
    this.pendingNew.push(pending);
    // With `from` the gateway takes the old thread's project, so the alias would be bytes for nothing.
    // `%req` is the last token: the text after it is never read as one (`~/weft …` stays text).
    const command = ["new", !from && project, chosen && chosen.alias !== DEFAULT_MODEL && `~${chosen.alias}`, from && `^${from}`, `%${req}`, body].filter(Boolean).join(" ");
    this.newRequest = { req, text: body, project, ...(chosen ? { model: chosen.alias } : {}), ...(from ? { from } : {}), machine, state: "posiela sa",
      ...(Buffer.byteLength(command) > MAX_TEXT ? { long: true } : {}) };
    this.changed();
    const err = await this.sendRaw(command);
    // Sent but not confirmed: asus may well have it (on LoRa a lost confirmation is common), so it is still waited for,
    // marked `maybe`; its answer opens it, Nečakať or 35 minutes end it. Not sent at all: nothing will answer.
    const maybe = !!err && /príjem nepotvrdil/.test(err);
    const at = this.pendingNew.indexOf(pending);
    if (err && !maybe && at >= 0) this.pendingNew.splice(at, 1); // Nečakať may have let it go already
    const nr = this.newRequest;
    if (nr?.req === req && nr.state === "posiela sa") Object.assign(nr, err && !maybe ? { state: "nedoručené", error: err } : { state: "doručené", ...(maybe ? { maybe } : {}) });
    this.changed();
    return err;
  }

  async advert() {
    const g = this.t3;
    if (!g) { this.event("rádio nie je pripojené"); return; }
    this.lastAdvert = Math.max(this.lastAdvert, this.readAdvert()); // another window
    if (Date.now() - this.lastAdvert < ADVERT_EVERY) {
      this.event(`ohlásenie ide celou sieťou, ďalšie o ${Math.ceil((this.lastAdvert + ADVERT_EVERY - Date.now()) / 60_000)} min`);
      return;
    }
    this.lastAdvert = Date.now();
    mkdirSync(dirname(this.advertFile), { recursive: true });
    writeFileSync(this.advertFile, String(this.lastAdvert));
    await g.radio.advertFlood();
    this.event("ohlásené celou sieťou; repeatery, ktoré ho zachytia, sa ukážu v uzloch s „počul ťa“");
  }

  async syncNow() {
    this.event("sťahujem vlákna zo strojov…");
    try {
      const r = await sync();
      this.reload();
      const missed = Object.entries(r.machines).filter(([, c]) => c.error).map(([m]) => m);
      this.event(`kópia vlákien obnovená: ${r.changed} zmenených, spolu ${r.total}${missed.length ? `; nedostupné: ${missed.join(", ")}` : ""}`);
    } catch (e) { this.event(`kópia vlákien: ${e instanceof Error ? e.message : String(e)}`); }
  }

  // Inside

  private event(text: string) { this.status = text; this.changed(); }
  private say(text: string) { this.systemLog.push({ text, at: Date.now() }); this.systemLog.splice(0, this.systemLog.length - 50); }
  private readAdvert() { try { return Number(readFileSync(this.advertFile, "utf8")) || 0; } catch { return 0; } }

  private async deliver(out: Outgoing) {
    const t = this.mirror.threads[out.thread];
    out.state = "posiela sa";
    delete out.error;
    this.changed();
    const at = this.replies;
    const err = t ? await this.sendRaw(`${address(t)} ${out.text}`) : "vlákno už nie je v kópii";
    if (err) { out.state = "nedoručené"; out.error = err; this.changed(); return; }
    this.outbox.splice(this.outbox.indexOf(out), 1);
    this.mirror = addMessage(out.thread, { role: "user", text: out.text, via: "mesh" });
    if ((this.answeredAt.get(out.thread) ?? 0) <= at) { this.forAnswer.add(out.thread); this.wait(out.thread); }
    this.changed();
  }

  private async send(command: string) { return !(await this.sendRaw(command)); }
  // One command to the gateway: undefined once every part was delivered, else why not.
  private async sendRaw(command: string) {
    if (!this.t3) { this.event("rádio nie je pripojené"); return "rádio nie je pripojené"; }
    this.event(`posielam: ${command.slice(0, 80)}`);
    this.lastSent = command;
    const replies = this.replies;
    const err = await this.t3.send(command);
    this.delivery = { ok: !err, at: Date.now() };
    // A reply may come before the radio confirms the command; then nothing is waited for any more.
    this.event(err ? (/príjem nepotvrdil/.test(err) ? `nedoručené: ${err}; asus je asi mimo dosahu rádia` : `nedoručené: ${err}`)
      : this.replies === replies ? "doručené na asus, čakám na odpoveď…" : "doručené na asus");
    return err;
  }

  // One read at a time; a message that comes during a read gets a read of its own after it, since the route may
  // have changed meanwhile.
  private readRoute(direct: () => void): void {
    const g = this.t3;
    if (!g) return;
    if (this.readingRoute) { this.readAgain.push(direct); return; }
    this.readingRoute = true;
    void g.radio.contacts().then((cs) => {
      g.gateway.pathLen = cs.find((c) => c.key === g.gateway.key)?.pathLen ?? g.gateway.pathLen;
      if (g.gateway.pathLen === 0) { direct(); this.changed(); }
    }, () => {}).finally(() => {
      this.readingRoute = false;
      const next = this.readAgain;
      this.readAgain = [];
      if (next.length) this.readRoute(() => { for (const d of next) d(); });
    });
  }

  private onText = (text: string, msg: Message) => {
    // The gateway straight in range is a node the radio reaches: a flood with no hops (path length: hops in bits 0-5,
    // hash size in bits 6-7), or a message along a learned route that has none. The route can be learned after the
    // window opened (from the path asus sends back), so it is read again for each such message (a few frames on USB).
    const g = this.t3, snr = msg.snr;
    if (g && snr !== null) {
      const direct = () => this.nodes.direct(g.gateway.key, `asus ${g.gateway.name}`, snr);
      if (msg.pathLen !== 255) { if ((msg.pathLen & 63) === 0) direct(); }
      else this.readRoute(direct);
    }
    for (const r of this.assemble(text)) this.onReply(r);
    this.changed();
  };

  // The real thread before its stub, when the copy has both for a moment.
  private findShort(short: string, machine: string) {
    const all = Object.values(this.mirror.threads).filter((t) => shortId(t.id) === short && machineOf(t) === machine);
    return all.find((t) => !t.id.startsWith("mesh:")) ?? all[0];
  }

  private onReply(r: Reply) {
    // The copy on disk may already have the thread (a sync just now): read it first; a stat when nothing changed.
    this.reload();
    let th = r.short && r.machine ? this.findShort(r.short, r.machine) : undefined;
    if (th && !r.cont) this.claimNew(th, r.req); // the copy brought the new thread before its first reply
    th ??= r.short && r.machine ? this.newStub(r.short, r.machine, r.req) : undefined;
    if (r.kind === "running") { // a run longer than 20 s: the message arrived, the reply comes later
      if (th) th.status = "running";
      this.status = `${th?.title || r.short} beží, odpoveď príde sama`;
    } else if (th && !r.cont && this.asked.get(th.id)?.what === "o") {
      // the answer to settle, snooze…: the sidebar shows it at once, the copy brings T3's own state later
      const { action, until } = this.asked.get(th.id)!;
      // „✓: <akcia>[ <čas>]“ for exactly this request; a refusal that names the action is not one
      const [said, saidUntil] = r.body.split(/\s+/);
      const ok = r.status === "completed" && said === action && (saidUntil === until || !until);
      // a late ✓ for an earlier request (another time or action) leaves this one waiting for its own answer
      if (r.status === "completed" && !ok && said in ORGANIZED) return;
      this.asked.delete(th.id);
      this.wait(th.id);
      if (action && ok) {
        this.mirror = patchThread(th.id, ORGANIZED[action](until));
        this.status = `${ORGANIZE_SAID[action]}: ${th.title || r.short}`;
      } else this.status = `úprava vlákna zlyhala: ${r.body.slice(0, 120)}`;
    } else if (th) {
      const asked = this.asked.get(th.id)?.what;
      // `again`: the reply an `s` asked for, which the window shows in place of its incomplete copy.
      const kind = r.cont ? { cont: true as const } : asked === "s" ? { again: true as const } : {};
      this.mirror = addMessage(th.id, { role: "assistant", text: r.body, via: "mesh", ...kind },
        { status: r.status ?? th.status, ...(r.status && !r.cont ? { waiting: r.status === "waiting-input" } : {}),
          ...(r.status === "waiting-input" && !th.waiting ? { questionAt: new Date().toISOString() } : {}),
          ...(r.status === "failed" ? { failedAt: new Date().toISOString() } : {}) });
      // The rest of a reply answers only a `v`, not a message sent after that reply began.
      if (r.cont) { if (asked === "v") this.asked.delete(th.id); }
      else if (asked === "s") this.asked.delete(th.id);
      else { this.forAnswer.delete(th.id); this.asked.delete(th.id); }
      this.wait(th.id);
      this.replies++;
      if (!r.cont && asked !== "s") this.answeredAt.set(th.id, this.replies); // an s's reply answers no message
      // A reply whose end got lost needs to start over; a whole one, or a part that only came late, leaves nothing missing.
      this.lost(th.id, r.body.endsWith(LOST_END));
      this.status = `odpoveď v ${th.title || r.short}`;
      // A part of the old fetch that comes after Posledná odpoveď: the reply starts over, so no `v` for it.
      if (this.autoMore && MORE.test(r.body) && !this.stopped.has(th.id) && !(r.cont && asked === "s")) {
        this.fetching.set(th.id, Date.now());
        void this.ask(th.id, "v").then((sent) => { if (!sent) { this.fetching.delete(th.id); this.changed(); } });
      }
      else this.fetching.delete(th.id);
    } else {
      this.say(r.raw);
      this.status = r.raw.split("\n")[0]!.slice(0, 200);
      // The gateway did not start the new thread: its message waits no more, and the window gets it back.
      // The newest `new` on the machine the error names is the likeliest (the window sends one at a time).
      // a long command whose start never came: if a long new thread is on its way, that was it
      const nr0 = this.newRequest;
      if (r.raw.startsWith("! časť dlhého príkazu sa stratila") && nr0?.state === "doručené" && nr0.long && this.lastSent.includes(` %${nr0.req} `)) {
        const p = this.pendingNew.find((x) => x.req === nr0.req);
        if (p) this.pendingNew.splice(this.pendingNew.indexOf(p), 1);
        Object.assign(nr0, { state: "odmietnuté", error: "časť dlhej správy sa stratila", maybe: false });
      }
      const no = r.raw.match(/^new(?:%([0-9a-z]{1,3}))?: (?:! ([a-z0-9]+):)?/);
      if (no && this.pendingNew.length) {
        // its own request by number; from an older gateway without one, the newest on the machine it names
        const legacy = this.pendingNew.map((p, i) => [p, i] as const).filter(([p]) => !p.req);
        const i = no[1] ? this.pendingNew.findIndex((p) => p.req === no[1])
          : (no[2] ? legacy.findLast(([p]) => p.machine === no[2]) : legacy.at(-1))?.[1] ?? -1;
        if (i >= 0) {
          const [p] = this.pendingNew.splice(i, 1);
          const nr = this.newRequest;
          if (nr && nr.req === p!.req && (nr.state === "posiela sa" || nr.state === "doručené")) Object.assign(nr, { state: "odmietnuté", error: r.raw.slice(no[0].indexOf(":") + 2), maybe: false }); // asus got it and said no
        }
      }
    }
  }

  // The window stopped waiting for its new thread (Nečakať): its request ends, and a late answer, carrying its number,
  // still gets its own row but opens nothing. A request nothing answered goes after 35 minutes (the gateway's 30 + slack).
  dropNew(req: string) {
    const p = this.pendingNew.find((x) => x.req === req);
    if (p) p.dropped = true;
    const nr = this.newRequest;
    if (nr?.req === req && (nr.state === "posiela sa" || nr.state === "doručené")) nr.state = "zrušené";
    this.changed();
  }
  // The window showed how its new thread went: it is no longer news.
  seenNew(req: string) {
    if (this.newRequest?.req === req) { this.newRequest = undefined; this.changed(); }
  }
  // Its first reply named the thread: the window opens it (unless he stopped waiting).
  private started(p: { req?: string; dropped?: boolean }, id: string) {
    if (p.dropped) return;
    const nr = this.newRequest;
    if (nr && nr.req === p.req && (nr.state === "posiela sa" || nr.state === "doručené")) Object.assign(nr, { state: "založené", thread: id });
  }

  // A thread of the copy that was not there when a pending `new` went out on its machine is that new thread.
  private claimNew(th: Thread, req?: string) {
    const i = req ? this.pendingNew.findIndex((p) => p.req === req)
      : this.pendingNew.findIndex((p) => !p.req && (p.machine ?? GATEWAY_MACHINE) === machineOf(th) && p.known && !p.known.has(shortId(th.id)));
    if (i < 0) return;
    const [p] = this.pendingNew.splice(i, 1);
    this.started(p!, th.id);
  }

  // A reply about a thread not in the copy: the one `new` just started.
  private newStub(short: string, machine: string, req?: string) {
    // A numbered request takes only its own answer; an answer without a number only a request sent without one.
    const i = req ? this.pendingNew.findIndex((p) => p.req === req) : this.pendingNew.findIndex((p) => !p.req && !p.dropped && (p.machine ?? GATEWAY_MACHINE) === machine);
    const n = i >= 0 ? this.pendingNew.splice(i, 1)[0] : undefined;
    if (!n) return undefined;
    const id = stubId(short, machine);
    const m = n.model ?? MODELS.find((x) => x.alias === DEFAULT_MODEL)!; // the gateway starts it on the default
    const model = { model: m.label, provider: providerOf(m.provider), modelKey: modelKey(m) };
    this.mirror = addMessage(id, { role: "user", text: n.text, via: "mesh" }, { title: n.text.slice(0, 60), project: n.project, status: "running", machine, ...model });
    this.started(n, id);
    return this.mirror.threads[id];
  }

  // The radio: taken again after a replug or when another program lets it go.
  private async take() {
    while (!this.closed) {
      try {
        const g = await openGateway(this.onText, (e) => this.event(`chyba pri čítaní odpovede: ${e.message}`));
        if (this.closed) { g.radio.close(); return; }
        g.radio.onPush((f) => { if (f[0] === PUSH.logRxData) { this.nodes.add(f); this.changed(); } });
        g.radio.onClose(() => {
          if (this.t3 !== g) return;
          this.t3 = undefined;
          g.radio.close();
          this.radioState = "rádio sa odpojilo, čakám…";
          this.changed();
          void this.take();
        });
        this.t3 = g;
        try { this.contactsKnown = (await g.radio.contacts()).map((c) => ({ key: c.key, name: c.name, type: 0 })); } catch { /* names from the map */ }
        this.changed();
        return;
      } catch (e) {
        this.radioState = `rádio: ${e instanceof Error ? e.message : String(e)}`;
        this.changed();
        await new Promise((r) => setTimeout(r, 3000));
      }
    }
  }

  private async probe() {
    this.online = await reachable();
    this.changed();
    if (!this.online || onModem()) return;
    const tried = Object.values(this.mirror.machines).map((c) => Date.parse(c.tried ?? c.at ?? "") || 0);
    if (!this.syncing && (!tried.length || Date.now() - Math.min(...tried) > 10 * 60_000)) {
      this.syncing = true;
      try { await sync(); this.reload(); this.changed(); } catch { /* mesh auto or /sync tries again */ } finally { this.syncing = false; }
    }
    refreshDirectory().then((fresh) => { if (fresh) this.directory = loadDirectory(); }, () => {});
  }
}
