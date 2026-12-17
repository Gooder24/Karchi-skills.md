#!/usr/bin/env node
// mesh-t3: T3 Code over the MeshCore radio. Runs on asus as the user service mesh-t3.service, owns the radio there
// and answers direct messages from the radios in `allow` (by full public key; anybody else gets only how well asus hears them).
// Commands, one direct message each (the `mesh t3` client sends them from x270):
//   ?                      help
//   ls [projekt]           the newest threads: short id, state, title
//   new [projekt] <text>   a new thread; its reply comes back
//   <id> <text>            the next message to a thread; its reply comes back
//   s <id>                 the thread's last reply again
//   v [id]                 the next part of a long reply
// <id> is a thread's short id; a thread of another machine is <short id>@<machine> (dell, e540, x270): the gateway
// runs `t3` there over ssh.
// A reply is at most 3 messages; the last one ends with ■ and every one but the first starts with », so a reply whose
// end got lost cannot be taken for the start of the next. A command longer than one message comes as parts: the first
// starts with « and their number, the others with » (radio.mts commandParts); a message without a mark is a whole one.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { MODELS, parseNew, startFlags } from "./modely.mts";
import { MAX_TEXT, PUSH, Radio, chunks, commandAssembler, relayHops, type Message } from "./radio.mts";
import { GATEWAY_MACHINE, MACHINES, findThread, shortId as short6, t3bin } from "./zrkadlo.mts";

const HOME = homedir();
const configPath = join(HOME, ".config/mesh-t3/config.json");
const statePath = join(HOME, ".local/state/mesh-t3/state.json");

type Config = { device?: string; allow: string[]; projects: Record<string, string>; defaultProject: string };
const config: Config = {
  // The x270 radio (Seeed XIAO nRF52840, MeshCore companion, 2026-12-11).
  allow: ["0b01cdbed0ddcc2573a54833eabd52d0c8f8979b4436279b42864c9a46386259"],
  projects: { scratch: "~/.t3/scratch", spotrex: "~/projects/spotrex", weft: "~/weft" },
  defaultProject: "scratch",
  ...(existsSync(configPath) ? (JSON.parse(readFileSync(configPath, "utf8")) as Partial<Config>) : {}),
};
const projectPath = (alias: string) => config.projects[alias]!.replace(/^~/, HOME);

// network: whether this radio hears the mesh beyond the x270 radio, i.e. a packet a repeater passed on
// (`sleduj` watch mesh-siet reads `heard`).
type Network = { heard: boolean; since?: string; hops?: number; heardFrom?: string[]; lastAdvert?: string };
type State = { ids: Record<string, string>; more: Record<string, string>; last?: string; network?: Network };
const state: State = existsSync(statePath) ? JSON.parse(readFileSync(statePath, "utf8")) : { ids: {}, more: {} };
const save = () => {
  mkdirSync(join(HOME, ".local/state/mesh-t3"), { recursive: true });
  writeFileSync(statePath, JSON.stringify(state));
};

// The address the radio carries: the short id, with @<machine> for a thread of another machine than asus.
const shortId = (threadId: string, machine = GATEWAY_MACHINE) => {
  const s = machine === GATEWAY_MACHINE ? short6(threadId) : `${short6(threadId)}@${machine}`;
  state.ids[s] = threadId;
  return s;
};
const parseAddress = (addr: string) => {
  const m = addr.match(/^([0-9a-f]{6})(?:@([a-z0-9]+))?$/);
  if (!m || (m[2] && !MACHINES.includes(m[2]))) return undefined;
  return { short: m[1]!, machine: m[2] ?? GATEWAY_MACHINE };
};

const PROMPT_SUFFIX =
  "\n\n(Správa prišla cez LoRa rádio MeshCore, odpoveď sa číta po ~150 B správach. Odpovedz čo najstručnejšie, ideálne do 300 znakov, bez markdownu a tabuliek.)";

// `t3` here, or on another machine over ssh (stdin goes along). The other machine's own `mesh` stands in for
// what this one reads from its database.
const shq = (a: string) => `'${a.replace(/'/g, `'\\''`)}'`;
// `timeoutMs`: a look that hangs (a machine gone half away) ends as a failure instead of holding the caller.
const run = (args: string[], input?: string, machine = GATEWAY_MACHINE, cmd: "t3" | "mesh" | "sqlite3" = "t3", timeoutMs = 0) =>
  new Promise<{ code: number; out: string; err: string }>((resolve) => {
    const remote = cmd === "mesh" ? "$HOME/.local/bin/mesh" : cmd === "sqlite3" ? "sqlite3" : `"$T"`;
    const p = machine === GATEWAY_MACHINE
      ? spawn(cmd === "sqlite3" ? "sqlite3" : t3bin(), args, { stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"] })
      : spawn("ssh", ["-o", "BatchMode=yes", "-o", "ConnectTimeout=10", machine,
        `T=$HOME/.local/bin/t3; [ -x "$T" ] || T=$HOME/.t3/bin/t3; ${remote} ${args.map(shq).join(" ")}`],
      { stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"] });
    let out = "", err = "";
    p.stdout!.on("data", (d: Buffer) => (out += d));
    p.stderr!.on("data", (d: Buffer) => (err += d));
    if (input !== undefined) p.stdin!.end(input);
    const timer = timeoutMs ? setTimeout(() => { err += `časový limit ${timeoutMs / 1000} s`; p.kill(); }, timeoutMs) : undefined;
    p.on("close", (code) => { clearTimeout(timer); resolve({ code: code ?? 1, out, err }); });
  });

type ThreadRow = { threadId: string; title: string; status: string; waitingForInput: boolean; updatedAt: string };
const listThreads = async (alias: string) => {
  const r = await run(["thread", "list", "--project", projectPath(alias), "--json"]);
  if (r.code !== 0) throw new Error(r.err.trim() || `t3 thread list exit ${r.code}`);
  return JSON.parse(r.out) as ThreadRow[];
};

// A thread from its address (from `ls`, or from mesh app, which knows every machine's threads from its copy):
// asus's from its T3 database, another machine's by asking it.
const resolveId = async (addr: string) => {
  const a = parseAddress(addr);
  if (!a) return undefined;
  const id = state.ids[addr] ?? (a.machine === GATEWAY_MACHINE
    ? await findThread(a.short)
    : (await run(["najdi", a.short], undefined, a.machine, "mesh")).out.trim() || undefined);
  return id ? { id, machine: a.machine } : undefined;
};
const t3Error = (r: { code: number; err: string }, machine: string) =>
  `! ${machine === GATEWAY_MACHINE ? "" : `${machine}: `}${(r.err.trim().split("\n").at(-1) || `t3 exit ${r.code}`).slice(0, 130)}`;

const mark = (t: ThreadRow) =>
  t.waitingForInput ? "?" : t.status === "running" || t.status === "waiting" ? "▶" : t.status === "failed" ? "!" : t.status === "completed" ? "✓" : "·";

// Radio

const radio = await Radio.open(config.device);
const self = await radio.start();
console.log(`mesh-t3: radio ${self.name} ${self.key.slice(0, 12)} on ${radio.device}, ${self.freqMHz} MHz SF${self.sf}`);

let sending = Promise.resolve();
let lastAt = 0;
const sendOne = async (to: string, text: string) => {
  // sendText already falls back to a flood once; a second round covers a flood that met a busy channel. One timestamp
  // for all of them, so the window shows a copy once (radioCopies).
  // never the second of the message before: the window tells messages apart by timestamp and text
  const at = lastAt = Math.max(Math.floor(Date.now() / 1000), lastAt + 1);
  for (let attempt = 0; attempt < 2; attempt++) {
    const t0 = Date.now();
    // attempts 0/1, then 2/3: one timestamp, but each try a distinct packet the radio acks (it drops one it has seen)
    const r = await radio.sendText(to, text, attempt * 2, at).catch((e: Error) => (console.error(`send: ${e.message}`), null));
    console.log(`→ ${r?.delivered ? `${Date.now() - t0} ms` : "lost"}${r?.flood ? " flood" : ""}: ${text.slice(0, 50).replace(/\n/g, "⏎")}`);
    if (r?.delivered) return true;
  }
  console.error(`send to ${to.slice(0, 12)} failed: ${text.slice(0, 40)}`);
  return false;
};
// The messages of one reply go one after another, never mixed with another reply's (mesh app joins them until ■).
const sendQueued = (to: string, ...texts: string[]) => {
  const job = sending.then(async () => {
    for (const t of texts) if (!(await sendOne(to, t))) return false;
    return true;
  });
  sending = job.then(() => undefined);
  return job;
};

// A reply: at most 3 messages, the rest waits for `v <id>`.
// Every piece fits one message with what is added to it: » and the tail " [+N, v <id>] ■". ■ ends a reply, so one in
// the text itself becomes ▪.
const reply = async (to: string, text: string, id?: string) => {
  const room = MAX_TEXT - Buffer.byteLength(`» [+99999, v ${id ?? ""}] ■`); // up to 13 MB of text
  const parts = chunks(text.trim().replace(/■/g, "▪") || "(prázdna odpoveď)", room);
  const now = parts.slice(0, 3);
  const rest = parts.slice(3).join("");
  if (id) {
    if (rest) state.more[id] = rest;
    else delete state.more[id];
    state.last = id;
    save();
  }
  now[now.length - 1] += rest ? ` [+${parts.length - 3}, v ${id ?? ""}] ■` : " ■";
  await sendQueued(to, ...now.map((p, i) => (i ? `»${p}` : p)));
};

const HELP =
  "? | ls [proj] | new [proj] [~model] [^id] [%n] text | <id>[@stroj] text | s <id>[@stroj] | v [id] (ďalej) | d <id> (uzavrieť) | o <id> settle|unsettle|snooze <čas>|unsnooze|archive|pin|unpin|stop | m <id> <model>. proj: " + Object.keys(config.projects).join(" ");

// How this radio heard a message: „počujem ťa 12,5 dB, priamo“.
const heardAs = (m: Message) => {
  const hops = m.pathLen === 255 ? 0 : m.pathLen & 63;
  return `počujem ťa${m.snr === null ? "" : ` ${String(m.snr).replace(".", ",")} dB`}, ${hops ? `cez ${hops} opakovač${hops === 1 ? "" : hops < 5 ? "e" : "ov"}` : "priamo"}`;
};

// Anybody else on the mesh gets the same report, at most once in 10 minutes, and Karchi's radio gets what they wrote.
const reported = new Map<string, number>();
const stranger = (key: string, name: string, m: Message) => {
  console.log(`a message from ${name} (${key.slice(0, 12)}), passed on`);
  void reply(config.allow[0]!, `${name}: ${m.text}`);
  if (Date.now() - (reported.get(key) ?? 0) < 600_000) return;
  reported.set(key, Date.now());
  void reply(key, `Automatická odpoveď: ${heardAs(m)}. Správu odovzdám.`);
};

const handle = async (from: string, text: string, m: Message) => {
  const [word = "", ...restWords] = text.trim().split(/\s+/);
  const rest = text.trim().slice(word.length).trim();
  const lw = word.toLowerCase();
  if (lw === "?" || lw === "help" || lw === "pomoc") return reply(from, HELP);

  // „s“, „v“ or „o“ also start a Slovak sentence: a command only with a thread behind it
  const command = ["ls", "new"].includes(lw) || (["v", "viac"].includes(lw) && !restWords.length) || (["s", "v", "viac", "d", "o", "m"].includes(lw) && !!parseAddress(restWords[0] ?? ""));
  if (!parseAddress(word) && !command) return reply(from, `asus: ${heardAs(m)}. „new <text>“ zadá prácu agentovi, „?“ ukáže príkazy.`);

  if (lw === "ls") {
    const alias = restWords[0] && config.projects[restWords[0]] ? restWords[0] : config.defaultProject;
    const rows = (await listThreads(alias)).slice(0, 5);
    save();
    return reply(from, rows.map((t) => `${shortId(t.threadId)} ${mark(t)} ${t.title.slice(0, 26)}`).join("\n") || "žiadne vlákna");
  }

  if (lw === "v" || lw === "viac") {
    const id = restWords[0] ?? state.last;
    const more = id ? state.more[id] : undefined;
    return more ? reply(from, `${id} +: ${more}`, id) : reply(from, "nič ďalšie");
  }

  if (lw === "s") {
    const found = restWords[0] ? await resolveId(restWords[0]) : undefined;
    if (!found) return reply(from, "neznáme vlákno");
    const r = await run(["thread", "show", found.id, "--messages", "6", "--json"], undefined, found.machine);
    if (r.code !== 0) return reply(from, t3Error(r, found.machine));
    const shown = JSON.parse(r.out || "{}") as { messages?: { role: string; text: string }[]; thread?: { status: string; waitingForInput: boolean | null } };
    const last = shown.messages?.filter((m) => m.role === "assistant").at(-1)?.text ?? "(bez odpovede)";
    const t = shown.thread;
    const id = shortId(found.id, found.machine);
    return reply(from, `${id} ${t?.waitingForInput ? "? čaká" : t?.status === "completed" ? "✓" : t?.status ?? "?"}: ${last}`, id);
  }

  // Organize a thread as T3's sidebar does: `o <id>[@stroj] <akcia> [čas]` (settle, unsettle, snooze <ISO>, unsnooze,
  // archive); `d <id>` is settle. T3's CLI cannot do it, so a short Haiku run on the thread's machine does it with its
  // t3_thread_organize tool and then archives its own thread; the thread's state afterwards says whether it worked.
  if (lw === "d" || lw === "o") {
    const found = restWords[0] ? await resolveId(restWords[0]) : undefined;
    if (!found) return reply(from, "neznáme vlákno");
    const id = shortId(found.id, found.machine);
    const action = lw === "d" ? "settle" : restWords[1] ?? "";
    const until = restWords[2];
    if (!ORGANIZE.includes(action)) return reply(from, `${id} úprava zlyhala: akcia je ${ORGANIZE.join(", ")}`, id);
    if (action === "snooze" && !(until && Date.parse(until) > Date.now())) return reply(from, `${id} úprava zlyhala: snooze chce budúci čas`, id);
    const look = async () => {
      const r = await run(["thread", "show", found.id, "--messages", "0", "--json"], undefined, found.machine, "t3", 60_000);
      let thread: (Organized & { projectId?: string }) | undefined;
      try { thread = (JSON.parse(r.out) as { thread?: typeof thread }).thread; } catch { /* below */ }
      // T3's show has no pin: its database says it (read only)
      if (thread && action.endsWith("pin")) thread.pinned = await pinned(found.id, found.machine);
      return { r, thread };
    };
    const before = await look();
    if (!before.thread?.projectId) return reply(from, `${id} úprava zlyhala: ${t3Error(before.r, found.machine).slice(2)}`, id);
    if (!done(action, before.thread, until)) {
      await run(["thread", "start", before.thread.projectId, "-", "--title", "mesh: úprava vlákna", "--provider", "claudeAgent",
        "--model", "claude-haiku-5-5", "--option", "effort=low", "--wait", "--json"],
        (action === "stop" ? `Zavolaj nástroj t3_thread_interrupt s threadId "${found.id}" a stop true. `
          : `Zavolaj nástroj t3_thread_organize s action "${action}" a threadId "${found.id}"${until ? ` a snoozedUntil "${until}"` : ""}. `) +
        `Potom archivuj toto svoje vlákno: t3_thread_organize s action "archive" bez threadId. Nič iné nerob. Odpovedz iba: OK, alebo jednou vetou prečo to nejde.`,
        found.machine, "t3", 180_000);
    }
    const after = action === "archive" || !done(action, before.thread, until) ? await look() : before;
    return reply(from, done(action, after.thread, until) ? `${id} ✓: ${action}${until ? ` ${until}` : ""}` : `${id} úprava zlyhala: T3 to neurobil, skús znova`, id);
  }

  // A thread's model, as T3's model picker changes it: `m <id>[@stroj] <model>` (T3 0.1.17 `thread configure`); the
  // next message runs on it.
  if (lw === "m") {
    const found = restWords[0] ? await resolveId(restWords[0]) : undefined;
    if (!found) return reply(from, "neznáme vlákno");
    const id = shortId(found.id, found.machine);
    const m = MODELS.find((x) => x.alias === restWords[1]?.toLowerCase());
    if (!m) return reply(from, `${id} úprava zlyhala: model je ${MODELS.map((x) => x.alias).join(", ")}`, id);
    const r = await run(["thread", "configure", found.id, ...startFlags(m), "--json"], undefined, found.machine, "t3", 60_000);
    let now: { instanceId?: string; model?: string } = {};
    try { now = JSON.parse(r.out); } catch { /* below */ }
    const ok = r.code === 0 && now.model === m.model && now.instanceId === m.provider;
    return reply(from, ok ? `${id} ✓: model ${m.alias}` : `${id} úprava zlyhala: ${r.code === 0 ? "T3 to neurobil" : t3Error(r, found.machine).slice(2)}`, id);
  }

  if (lw === "new") {
    const n = parseNew(rest, config.projects, config.defaultProject);
    // An answer that is not a new thread starts with "new[%req]: ", so the window knows which new thread did not start.
    const no = `new${n.req ? `%${n.req}` : ""}: `;
    if (n.error !== undefined) return reply(from, no + n.error);
    if (!n.body) return reply(from, `${no}new [proj] [~model] [^id] <text>`);
    const earlier = n.from ? await resolveId(n.from) : undefined;
    if (n.from && !earlier) return reply(from, `${no}neznáme vlákno ^${n.from}`);
    // A thread that goes on from another runs where that one ran, in its project: its checkout and changes are there.
    const where = earlier?.machine ?? GATEWAY_MACHINE;
    let project = projectPath(n.project), folder: string | undefined;
    if (earlier) {
      const shown = await run(["thread", "show", earlier.id, "--messages", "0", "--json"], undefined, where);
      let old: { projectId?: string; worktreePath?: string | null } | undefined;
      try { old = (JSON.parse(shown.out) as { thread?: typeof old }).thread; } catch { /* below */ }
      if (!old?.projectId) return reply(from, `${no}${t3Error(shown, where)} (vlákno ^${n.from} sa nedá prečítať)`);
      project = old.projectId;
      folder = old.worktreePath ?? undefined;
    }
    // A new thread starts in its project's folder; the old one may have worked in a worktree of its own.
    const pointer = earlier ? `\n\n(Nadväzuje na vlákno ${earlier.id}${folder ? `, ktoré pracovalo v ${folder}` : ""}: jeho správy ukáže t3 thread show ${earlier.id} --messages 20.)` : "";
    // Not `start --wait`: T3 archives a thread started that way when it ends, and Karchi would not see it.
    const r = await run(["thread", "start", project, "-", "--title", n.body.slice(0, 60), ...startFlags(n.model), "--json"],
      n.body + pointer + PROMPT_SUFFIX, where);
    let started: { threadId?: string; runId?: string } = {};
    try { started = JSON.parse(r.out); } catch { /* error text in stderr */ }
    if (!started.threadId || !started.runId) return reply(from, no + t3Error(r, where));
    const id = shortId(started.threadId, where);
    save();
    return answer(from, id, started.threadId, started.runId, where, n.req);
  }
  const found = parseAddress(word) ? await resolveId(word) : undefined;
  if (!found || !rest) return reply(from, `nepoznám „${word.slice(0, 20)}“. ${HELP}`);
  const id = shortId(found.id, found.machine);
  save();
  const r = await run(["thread", "send", found.id, "-", "--json"], rest + PROMPT_SUFFIX, found.machine);
  let sent: { runId?: string } = {};
  try { sent = JSON.parse(r.out); } catch { /* error text in stderr */ }
  if (!sent.runId) return reply(from, t3Error(r, found.machine));
  return answer(from, id, found.id, sent.runId, found.machine);
};

// "waiting" is a thread whose run waits for its own background work, not for Karchi; it goes on by itself.
const FINAL = ["completed", "failed", "interrupted", "cancelled", "idle"];
const ordinal = (runId: string | null) => Number(runId?.match(/:ordinal:(\d+)$/)?.[1] ?? -1);

type Shown = {
  thread?: { status: string; latestRunId: string | null; activeRunId: string | null; waitingForInput: boolean | null };
  messages?: { role: string; runId: string | null; text: string }[];
};

// Waits for the run to end (or to ask a question) and sends its reply. A run longer than 20 s first gets a short
// "it is running", so the sender knows the message arrived.
// `req`: the window's number of the `new` that started the thread; its first reply carries it (`<id>%req`).
const answer = async (to: string, id: string, threadId: string, runId: string, machine: string, req?: string) => {
  const head = req ? `${id}%${req}` : id;
  const t0 = Date.now();
  // A new thread on another machine says at once that it started (over ssh the first look takes seconds).
  let told = !!req && machine !== GATEWAY_MACHINE;
  if (told) void sendQueued(to, `▶ ${head} beží\n`);
  for (;;) {
    await new Promise((r) => setTimeout(r, machine === GATEWAY_MACHINE ? 3000 : 6000)); // over ssh: a login each time
    // Checked before the look, so a machine that stops answering still ends in a reply.
    // `▶` is a state the window knows (running); the text says how to get the answer later.
    if (Date.now() - t0 > 30 * 60_000) return reply(to, `${head} ▶: beží už 30 min; odpoveď si neskôr vypýtaj cez Posledná odpoveď (s ${id})`);
    if (!told && Date.now() - t0 > 20_000) {
      told = true;
      void sendQueued(to, `▶ ${head} beží\n`);
    }
    const r = await run(["thread", "show", threadId, "--messages", "6", "--json"], undefined, machine, "t3", 60_000);
    let shown: Shown = {};
    try { shown = JSON.parse(r.out); } catch { continue; }
    const t = shown.thread;
    if (!t) continue;
    // Runs are numbered (`…:ordinal:N`). A message to a busy thread waits until the runs before it end, and a run
    // that waited for background work goes on as the next run, so the answer is the thread at rest after ours.
    const ours = ordinal(runId);
    const ended = ordinal(t.latestRunId) >= ours && t.activeRunId === null && FINAL.includes(t.status);
    if (ended || t.waitingForInput) {
      const text = shown.messages?.filter((m) => m.role === "assistant" && ordinal(m.runId) >= ours).at(-1)?.text ?? "";
      const mark = t.waitingForInput ? "? čaká" : t.status === "completed" ? "✓" : t.status;
      return reply(to, `${head} ${mark}: ${text || "(bez odpovede)"}`, id);
    }
  }
};

// Incoming

// What `o` can do with a thread, and whether its state shows it done. A turn waiting for its background command is
// "waiting" with no active run, so a stop is judged by the status.
const ORGANIZE = ["settle", "unsettle", "snooze", "unsnooze", "archive", "pin", "unpin", "stop"];
type Organized = { settled?: boolean; snoozed?: boolean; snoozedUntil?: string | null; archived?: boolean; pinned?: boolean; status?: string };
const done = (action: string, t: Organized | undefined, until?: string) => !!t && (
  action === "settle" ? !!t.settled : action === "unsettle" ? !t.settled : action === "archive" ? !!t.archived
  : action === "pin" ? !!t.pinned : action === "unpin" ? t.pinned === false : action === "stop" ? !["running", "waiting", "starting"].includes(t.status ?? "")
  : action === "unsnooze" ? !t.snoozed : !!t.snoozedUntil && !!until && Math.abs(Date.parse(t.snoozedUntil) - Date.parse(until)) < 1000);

// Whether T3 shows a thread pinned, from its database on that machine (read only; the CLI does not say).
const pinned = async (threadId: string, machine: string) => {
  const db = machine === GATEWAY_MACHINE ? join(homedir(), ".t3/userdata/statev2.sqlite") : ".t3/userdata/statev2.sqlite";
  const r = await run([`file:${db}?mode=ro`, `select json_extract(payload_json, '$.pinnedAt') is not null from orchestration_v2_projection_threads where thread_id = '${threadId.replace(/'/g, "''")}'`],
    undefined, machine, "sqlite3", 30_000);
  return r.code === 0 && r.out.trim() ? r.out.trim() === "1" : undefined;
};

// Messages back into commands, per sender (radio.mts commandAssembler).
const assemble = commandAssembler();
// `new [proj] [~model] [^id]` and then `%n`, only in that place (a `%20` in the text is not one)
const NEW_REQ = /^new(?:\s+[^\s~^%]\S*)?(?:\s+~\S+)?(?:\s+\^\S+)?\s+%([0-9a-z]{1,3})(?:\s|$)/;
const seenReqs = new Map<string, number>(); // request numbers of new threads started in the last 10 minutes
// An unfinished command was dropped (a part lost): a new thread among them is answered as refused, so the window gives
// its text back; others are only logged.
const unfinished = (sender: string, text: string) => {
  console.log(`dropped an unfinished command from ${sender.slice(0, 12)}: ${text.slice(0, 60)}`);
  const req = text.match(NEW_REQ)?.[1];
  if (req) void reply(sender, `new%${req}: časť dlhého príkazu sa stratila, pošli ho znova`);
  return !!req;
};
setInterval(() => {
  for (const { from, dropped } of assemble.expire()) {
    const key = config.allow.find((k) => k.startsWith(from));
    if (key) unfinished(key, dropped); else console.log(`dropped an unfinished command from ${from}`);
  }
}, 10_000);
let draining = false;
const drain = async () => {
  if (draining) return;
  draining = true;
  try {
    let msgs: Message[];
    while ((msgs = await radio.drain()).length) {
      const contacts = await radio.contacts();
      for (const m of msgs) {
        const who = contacts.filter((c) => c.key.startsWith(m.from));
        if (who.length === 1 && !config.allow.includes(who[0]!.key)) { stranger(who[0]!.key, who[0]!.name, m); continue; }
        if (who.length !== 1) {
          console.log(`dropped a message from ${m.from} (${who.map((c) => c.name).join(",") || "unknown"})`);
          continue;
        }
        // Replies go to the full key, so a lost route can be forgotten and the reply flooded.
        const sender = who[0]!.key;
        const got = assemble(m.from, m.text, Date.now(), m.timestamp);
        const answered = got.dropped ? unfinished(sender, got.dropped) : false;
        if (got.lost && !answered) { void reply(sender, "! časť dlhého príkazu sa stratila, pošli ho znova"); continue; }
        if (got.run === undefined) continue;
        const text = got.run;
        const req = text.match(NEW_REQ)?.[1];
        for (const [n, at] of seenReqs) if (Date.now() - at > 600_000) seenReqs.delete(n);
        if (req && seenReqs.has(req)) { console.log(`ignored a repeated new %${req}`); continue; } // a second copy, minutes late
        if (req) seenReqs.set(req, Date.now());
        console.log(`${who[0]!.name} (snr ${m.snr}): ${text.replace(/\n/g, "⏎")}`);
        handle(sender, text, m).catch((e: Error) => {
          console.error(`command failed: ${e.message}`);
          return reply(sender, `! ${e.message.slice(0, 140)}`);
        });
      }
    }
  } finally {
    draining = false;
  }
};

radio.onPush((f) => { if (f[0] === PUSH.msgWaiting) void drain().catch((e: Error) => console.error(`drain: ${e.message}`)); });

// Looking for the mesh: the first packet a repeater passed on means this radio is in the network (an antenna or a
// repeater got connected). Until then, once a day a flood advert asks every repeater in reach to pass this radio on,
// so the echo shows up even when the mesh is quiet. The network asks repeaters for one advert per 47 h; one a day from
// one client is light.
const network: Network = (state.network ??= { heard: false });
radio.onPush((f) => {
  if (f[0] !== PUSH.logRxData || network.heard) return;
  const hops = relayHops(f);
  if (hops === 0) return;
  network.heard = true;
  network.since = new Date().toISOString();
  network.hops = hops;
  save();
  console.log(`hears the mesh: a packet passed on by ${hops} repeater(s)`);
  // Who it is: adverts heard from now on add repeaters and people as contacts.
  setTimeout(() => void sending.then(async () => {
    network.heardFrom = (await radio.contacts()).filter((c) => !config.allow.includes(c.key)).map((c) => c.name);
    save();
  }).catch((e: Error) => console.error(`contacts: ${e.message}`)), 5 * 60_000);
});
// The service starts again when the radio is plugged back in, often in a new place or with a new antenna: then an
// advert goes out at once unless one went out in the last hour.
const advertAfter = (hours: number) => {
  if (network.heard) return;
  if (network.lastAdvert && Date.now() - Date.parse(network.lastAdvert) < hours * 3600_000) return;
  sending = sending.then(async () => {
    await radio.advertFlood();
    network.lastAdvert = new Date().toISOString();
    save();
    console.log("flood advert sent");
  }).catch((e: Error) => console.error(`advert: ${e.message}`));
};
advertAfter(1);
setInterval(() => advertAfter(23), 3600_000);
radio.onClose(() => {
  console.error("radio gone (unplugged?), exiting so systemd restarts the service");
  process.exit(1);
});
await drain();
