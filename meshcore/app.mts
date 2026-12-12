// mesh app: T3 over the mesh in one terminal window (the one mesh auto opens without internet). Left the threads of
// asus, x270, dell and e540 from the mirror (zrkadlo.mts, copied while online), right the selected thread's messages, below the nodes the
// radio hears. A line typed goes over the radio to the selected thread; the reply is added to it.
import { emitKeypressEvents } from "node:readline";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { openGateway, reachable, type Gateway } from "./klient.mts";
import { PUSH, type Message } from "./radio.mts";
import { NodeLog, loadDirectory, refreshDirectory, type Known } from "./uzly.mts";
import { GATEWAY_MACHINE, MIRROR, address, addMessage, loadMirror, machineOf, shortId, sync, thisMachine, type Mirror, type Thread } from "./zrkadlo.mts";

const SYSTEM = "asus"; // the first entry: replies that belong to no thread (ls, ?, errors)
const ADVERT_EVERY = 5 * 60_000; // a flood advert goes through the whole network: not more often
const NARROW = 100; // columns: below, one pane at a time (the launcher's window on a 1366 screen is about 175)

// Terminal text: width of a string (emoji and CJK take two cells), cut or padded to a width, wrapped.
const cellWidth = (ch: string) => (/\p{Emoji_Presentation}|[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦]/u.test(ch) ? 2 : /\p{Mn}|‍|️/u.test(ch) ? 0 : 1);
const width = (s: string) => [...s].reduce((n, ch) => n + cellWidth(ch), 0);
const fit = (s: string, w: number) => {
  const out: string[] = [];
  let n = 0;
  for (const ch of s) {
    const c = cellWidth(ch);
    if (n + c > w) { // too long: cut so that "…" fits
      while (out.length && n + 1 > w) n -= cellWidth(out.pop()!);
      return `${out.join("")}${w > n ? "…" : ""}${" ".repeat(Math.max(0, w - n - 1))}`;
    }
    out.push(ch);
    n += c;
  }
  return out.join("") + " ".repeat(Math.max(0, w - n));
};
const clean = (s: string) => s.replace(/\r/g, "").replace(/\t/g, "  ").replace(/[\x00-\x09\x0b-\x1f\x7f]/g, "");
const wrap = (text: string, w: number) => {
  const lines: string[] = [];
  for (const para of clean(text).split("\n")) {
    let line = "";
    for (const word of para.split(/(?<= )/)) {
      if (width(line + word) <= w) { line += word; continue; }
      if (line) lines.push(line.trimEnd());
      line = "";
      let rest = word;
      while (width(rest) > w) { // a word longer than the line
        let cut = "";
        for (const ch of rest) { if (width(cut + ch) > w) break; cut += ch; }
        lines.push(cut);
        rest = rest.slice(cut.length);
      }
      line = rest;
    }
    lines.push(line.trimEnd());
  }
  return lines;
};
const time = (ms: number) => new Date(ms).toLocaleTimeString("sk-SK", { hour: "2-digit", minute: "2-digit" });
const ago = (ms: number) => {
  const s = Math.round((Date.now() - ms) / 1000);
  return s < 60 ? `pred ${s} s` : s < 3600 ? `pred ${Math.round(s / 60)} min` : `pred ${Math.round(s / 3600)} h`;
};
const mark = (t: Thread) =>
  t.waiting ? "?" : t.status === "running" || t.status === "waiting" ? "▶" : t.status === "failed" ? "!" : t.status === "completed" ? "✓" : "·";
// A thread's status as T3 names it, in words for the thread's heading.
const statusText: Record<string, string> = { running: "beží", completed: "hotové", failed: "zlyhalo", idle: "nečinné", interrupted: "prerušené", cancelled: "zrušené", rolled_back: "vrátené späť", waiting: "čaká na teba", "waiting-input": "čaká na teba" };
const said = (status: string) => statusText[status] ?? status;
// The mark mesh-t3 puts after a thread's id ("<id> <mark>: <text>"); "+" is the rest of a long reply.
const statusOf: Record<string, string> = { "✓": "completed", "? čaká": "waiting-input", "!": "failed", "▶": "running" };

const ESC = "\x1b[";
const dim = (s: string) => `${ESC}2m${s}${ESC}22m`;
const bold = (s: string) => `${ESC}1m${s}${ESC}22m`;
const inv = (s: string) => `${ESC}7m${s}${ESC}27m`;
const cyan = (s: string) => `${ESC}36m${s}${ESC}39m`;
const green = (s: string) => `${ESC}32m${s}${ESC}39m`;
const red = (s: string) => `${ESC}31m${s}${ESC}39m`;
const yellow = (s: string) => `${ESC}33m${s}${ESC}39m`;

// The gateway's replies, joined from their pieces: "▶ <id> beží" alone, else everything up to ■. A reply about a
// thread starts with "<id> <mark>: "; <id> is the short id, with @<machine> for a thread of another machine than asus.
// Every piece but a reply's first starts with », so a piece without it starts a new reply: a reply whose last piece got
// lost ends there (or after GAP of silence, `flush`) and is given as it is, marked, so the next reply is not glued to
// it and filed under the wrong thread. A continuation whose start got lost is given without a thread.
const HEAD = /^([0-9a-f]{6})(?:@([a-z0-9]+))? ([^:\n]{1,40}): ([\s\S]*)$/;
const RUN = /^▶ ([0-9a-f]{6})(?:@([a-z0-9]+))? beží\n$/;
const GAP = 3 * 60_000; // the pieces of one reply go one right after another
export const LOST_END = " … (koniec sa stratil: /s)";
export const LOST_START = "(začiatok sa stratil) … ";
type Reply = { kind: "running" | "reply"; short?: string; machine?: string; raw: string; body: string; status?: string };
export const replies = () => {
  let piece = "", last = 0;
  const done = (raw: string): Reply => {
    const m = raw.match(HEAD);
    if (!m) return { kind: "reply", raw, body: raw };
    const status = statusOf[m[3]!] ?? (/^[a-z]+$/.test(m[3]!) ? m[3]! : undefined);
    return { kind: "reply", short: m[1]!, machine: m[2] ?? GATEWAY_MACHINE, raw, body: m[4]!, status };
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
      if (run) return [...out, { kind: "running", short: run[1]!, machine: run[2] ?? GATEWAY_MACHINE, raw: text.trim(), body: "", status: "running" }];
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

export const app = async () => {
  let mirror: Mirror = loadMirror();
  let mirrorTime = 0;
  const reload = () => {
    try {
      const t = statSync(MIRROR).mtimeMs;
      if (t !== mirrorTime) { mirrorTime = t; mirror = loadMirror(); }
    } catch { /* no copy yet */ }
  };
  reload();

  const here = thisMachine();
  let filterAt = 0; // filters()[0]: every thread
  let selected = SYSTEM;
  let scroll = 0; // message lines scrolled up from the bottom
  let input = "";
  let status: string | undefined; // the last event; until there is one, the keys of the current view
  // A window narrower than NARROW shows one pane at a time, like a phone: the thread list, or the open thread.
  let view: "list" | "thread" = "list";
  let single = false;
  let online: boolean | undefined;
  let t3: Gateway | undefined;
  let radioState = "hľadám rádio…";
  let delivery: { ok: boolean; at: number } | undefined;
  // A flood advert goes through the whole network: at most one per 5 minutes, also across closing and opening the window.
  const advertFile = join(homedir(), ".local/state/mesh/ohlas");
  let lastAdvert = (() => { try { return Number(readFileSync(advertFile, "utf8")) || 0; } catch { return 0; } })();
  const systemLog: { text: string; at: number }[] = [];
  const pendingNew: { project: string; text: string }[] = [];
  let contactsKnown: Known[] = [];
  let directory = loadDirectory();
  const nodes = new NodeLog(() => [...contactsKnown, ...directory], () => t3?.self.key);

  // Tab goes through: every thread, each machine, each project (of a machine) that has threads in the copy.
  type Filter = { name: string; machine?: string; project?: string };
  const filters = (): Filter[] => {
    const all = Object.values(mirror.threads);
    const machines = [...new Set(all.map(machineOf))];
    const projects = [...new Set(all.filter((t) => t.project).map((t) => `${machineOf(t)}\0${t.project}`))].sort();
    return [
      { name: "všetky stroje" },
      ...machines.map((machine) => ({ name: machine, machine })),
      ...projects.map((k) => { const [machine, project] = k.split("\0") as [string, string]; return { name: `${project} · ${machine}`, machine, project }; }),
    ];
  };
  const filter = () => filters()[filterAt] ?? { name: "všetky stroje" };
  const threads = () => {
    const f = filter();
    return Object.values(mirror.threads)
      .filter((t) => (!f.machine || machineOf(t) === f.machine) && (!f.project || t.project === f.project))
      .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
  };
  const shortOf = shortId;
  const tag = (t: Thread) => (machineOf(t) === GATEWAY_MACHINE ? "" : `${machineOf(t)} · `);
  const findShort = (short: string, machine: string) =>
    Object.values(mirror.threads).find((t) => shortOf(t.id) === short && machineOf(t) === machine);

  // Drawing

  let drawing = false;
  const render = () => {
    if (drawing) return;
    drawing = true;
    setImmediate(draw);
  };
  const draw = () => {
    drawing = false;
    const W = process.stdout.columns || 100, H = process.stdout.rows || 30;
    single = W < NARROW;
    const listW = single ? W : Math.max(20, Math.min(56, Math.floor(W * 0.32)));
    const rightW = single ? W : W - listW - 1;
    const nodesH = Math.max(4, Math.min(10, Math.floor((H - 3) * 0.3)));
    const bodyH = H - 3; // header, status line, input line
    const msgH = bodyH - nodesH - 1;
    const out: string[] = [];

    // The copy is as old as the last time the machines answered; the machines that did not answer the last time are
    // named with the day of the oldest copy among them. In a narrow window (100 columns) the header drops its title and
    // the radio's name or error (a line as wide as the window loses its last column).
    const day = (d: Date) => `${d.getDate()}.${d.getMonth() + 1}.`;
    const today = (iso: string) => new Date(iso).toDateString() === new Date().toDateString();
    const when = (iso: string) => (today(iso) ? time(Date.parse(iso)) : `${day(new Date(iso))} ${time(Date.parse(iso))}`);
    const copies = Object.entries(mirror.machines);
    const newest = copies.map(([, c]) => c.ok ?? c.at ?? "").sort().at(-1);
    const missed = copies.filter(([, c]) => c.error);
    const oldest = missed.map(([, c]) => c.ok ?? c.at ?? "").sort()[0];
    const since = oldest ? ` (z ${today(oldest) ? time(Date.parse(oldest)) : day(new Date(oldest))})` : " (nikdy)";
    const copy = newest
      ? `kópia ${when(newest)}${missed.length ? `, bez ${missed.map(([m]) => m).join(" ")}${since}` : ""}`
      : "kópia: žiadna (/sync)";
    const net = online === undefined ? "internet: ?" : online ? "internet: áno" : "internet: nie";
    const gw = delivery ? `asus: ${delivery.ok ? "" : "ne"}doručené ${time(delivery.at)}` : "asus: nič neposlané";
    const radioText = t3 ? `rádio ${t3.self.name}` : radioState;
    const narrow = width(` T3 cez mesh  ${net} │ ${radioText} │ ${gw} │ ${copy}`) >= W;
    const paint = (s: string, ok: boolean | undefined) => (ok === undefined ? s : ok ? green(s) : red(s));
    out.push([
      `${narrow ? "" : `${inv(" T3 cez mesh ")} `}${paint(narrow ? net.replace("internet", "net") : net, online)}`,
      t3 ? (narrow ? "rádio ✓" : radioText) : yellow(narrow ? "rádio ✗" : radioText),
      paint(gw, delivery?.ok),
      missed.length ? yellow(copy) : dim(copy),
    ].join(" │ "));

    // Left: threads
    const list = threads();
    // A list wide enough shows how long ago each thread changed, as in T3's sidebar.
    const age = (t: Thread) => { const s = (Date.now() - Date.parse(t.updatedAt)) / 1000; return !(s >= 0) ? "" : s < 3600 ? `${Math.max(1, Math.floor(s / 60))}m` : s < 86_400 ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 86_400)}d`; };
    const line = (t: Thread) => { const l = `${mark(t)} ${tag(t)}${t.title || shortOf(t.id)}`; return listW >= 44 ? `${fit(l, listW - 5)} ${age(t).padStart(4)}` : l; };
    const entries = [{ id: SYSTEM, line: `${systemLog.length ? "•" : " "} asus: odpovede bez vlákna` }, ...list.map((t) => ({ id: t.id, line: line(t), t }))];
    const filterName = filter().name;
    const left: string[] = [bold(fit(`Vlákna · ${filterName} (${list.length})`, listW))];
    let at = Math.max(0, entries.findIndex((e) => e.id === selected));
    const rows = bodyH - 1;
    const top = Math.max(0, Math.min(at - Math.floor(rows / 2), entries.length - rows));
    for (const e of entries.slice(top, top + rows)) {
      const text = fit(e.line, listW);
      const settled = "t" in e && e.t?.settled;
      left.push(e.id === selected ? inv(text) : settled ? dim(text) : text);
    }

    // Right: the selected thread
    const right: string[] = [];
    const t = mirror.threads[selected];
    const lines: string[] = [];
    if (selected === SYSTEM) {
      right.push(bold(fit("asus cez rádio: ls, ?, chyby · píš príkazy priamo (ls weft, ?)", rightW)));
      for (const m of systemLog) lines.push(dim(time(m.at)), ...wrap(m.text, rightW), "");
    } else if (t && single) { // the title on lines of its own, the rest under it
      right.push(...wrap(t.title || address(t), rightW).slice(0, 2).map((l) => bold(l)), dim(fit(`${machineOf(t)} · ${t.project || "bez projektu"} · ${address(t)} · ${said(t.status)}`, rightW)));
    } else if (t) {
      right.push(bold(fit(`${t.title} · ${machineOf(t)} · ${t.project || "?"} · ${address(t)} · ${said(t.status)}`, rightW)));
    }
    if (t) {
      for (const m of t.messages) {
        const who = m.role === "user" ? cyan("Ty") : green("T3");
        lines.push(`${who}${m.via ? dim(` · cez mesh ${m.at ? time(Date.parse(m.at)) : ""}`) : ""}`, ...wrap(m.text, rightW), "");
      }
      if (!t.messages.length) lines.push(dim("(v kópii nie sú správy; /s si vypýta poslednú odpoveď cez rádio)"));
    }
    const shown = msgH - right.length;
    scroll = Math.max(0, Math.min(scroll, lines.length - shown));
    const end = lines.length - scroll;
    right.push(...lines.slice(Math.max(0, end - shown), end));
    while (right.length < msgH) right.push("");
    // Below: nodes
    const heard = nodes.list();
    right.push(bold(fit(`Uzly, ktoré rádio počuje (${nodes.packets} paketov, ${heard.length} uzlov)${lastAdvert ? ` · ohlásené ${ago(lastAdvert)}` : ""}`, rightW)));
    if (!heard.length) right.push(dim(fit(t3 ? "zatiaľ nič; /ohlas pošle ohlásenie celou sieťou a ukáže repeatery, ktoré ho zachytili" : "bez rádia", rightW)));
    for (const n of heard.slice(0, nodesH - 1)) {
      const me = n.heardMe ? green(` ← počul ťa ${ago(n.heardMe)}`) : "";
      right.push(`${fit(n.name, 22)} ${fit(`snr ${n.snr}${n.rssi ? ` rssi ${n.rssi}` : ""}`, 18)} ${fit(`${ago(n.last)} ×${n.count}`, 16)}${me}`);
    }

    for (let i = 0; i < bodyH; i++) {
      if (single) { out.push((view === "list" ? left[i] : right[i]) ?? ""); continue; }
      const l = left[i] ?? " ".repeat(listW);
      out.push(`${l}${ESC}${listW + 1}G${dim("│")}${ESC}K${right[i] ?? ""}`);
    }
    const keys = !single
      ? "↑↓ vlákno · PgUp/PgDn správy · Tab stroj/projekt · Enter pošle · /new [projekt] text · /s · /v · /ohlas · /sync · /q"
      : view === "list"
        ? "↑↓ vlákno · Enter otvorí · Tab filter · /q koniec"
        : "Esc späť · Enter pošle · /s · /v · PgUp/PgDn";
    out.push(dim(fit(status ?? keys, W)));
    const sel = mirror.threads[selected];
    const prompt = !sel ? "asus> " : `${address(sel)}> `;
    let shownInput = input;
    while (width(prompt + shownInput) >= W) shownInput = shownInput.slice(1);
    out.push(`${prompt}${shownInput}`);
    // Each line is cleared before it is written: a clear after a line as wide as the window would erase its last column.
    process.stdout.write(`${ESC}H${out.map((l) => `${ESC}2K${l}`).join("\r\n")}${ESC}J`);
  };

  // Replies from asus

  // One read at a time; a message that comes during a read gets a read of its own after it, since the route may
  // have changed meanwhile.
  let readingRoute = false;
  let readAgain: (() => void)[] = [];
  const readRoute = (direct: () => void): void => {
    const g = t3;
    if (!g) return;
    if (readingRoute) { readAgain.push(direct); return; }
    readingRoute = true;
    void g.radio.contacts().then((cs) => {
      g.gateway.pathLen = cs.find((c) => c.key === g.gateway.key)?.pathLen ?? g.gateway.pathLen;
      if (g.gateway.pathLen === 0) { direct(); render(); }
    }, () => {}).finally(() => {
      readingRoute = false;
      const next = readAgain;
      readAgain = [];
      if (next.length) readRoute(() => { for (const d of next) d(); });
    });
  };
  const say = (text: string) => { systemLog.push({ text, at: Date.now() }); systemLog.splice(0, systemLog.length - 50); };
  const assemble = replies();
  const onText = (text: string, msg: Message) => {
    // The gateway straight in range is a node the radio reaches: a flood with no hops (path length: hops in bits 0-5,
    // hash size in bits 6-7), or a message along a learned route that has none. The route can be learned after the
    // window opened (from the path asus sends back), so it is read again for each such message (a few frames on USB).
    const g = t3, snr = msg.snr;
    if (g && snr !== null) {
      const direct = () => nodes.direct(g.gateway.key, `asus ${g.gateway.name}`, snr);
      if (msg.pathLen !== 255) { if ((msg.pathLen & 63) === 0) direct(); }
      else readRoute(direct);
    }
    for (const r of assemble(text)) onReply(r);
    render();
  };
  const onReply = (r: ReturnType<ReturnType<typeof replies>>[number]) => {
    const th = r.short && r.machine ? findShort(r.short, r.machine) ?? (r.machine === GATEWAY_MACHINE ? newStub(r.short) : undefined) : undefined;
    if (r.kind === "running") { // a run longer than 20 s: the message arrived, the reply comes later
      if (th) th.status = "running";
      status = `${th?.title || r.short} beží, odpoveď príde sama`;
    } else if (th) {
      mirror = addMessage(th.id, { role: "assistant", text: r.body, via: "mesh" }, { status: r.status ?? th.status });
      status = `odpoveď v ${th.title || r.short}`;
    } else {
      say(r.raw);
      status = r.raw.split("\n")[0]!.slice(0, 200);
    }
  };
  // A reply about a thread not in the copy: the one `new` just started.
  const newStub = (short: string) => {
    const n = pendingNew.shift();
    if (!n) return undefined;
    mirror = addMessage(`mesh:${short}`, { role: "user", text: n.text, via: "mesh" }, { title: n.text.slice(0, 60), project: n.project, status: "running" });
    return mirror.threads[`mesh:${short}`];
  };

  // The radio: taken again after a replug or when another program lets it go

  const take = async () => {
    for (;;) {
      try {
        const g = await openGateway(onText, (e) => { status = `chyba pri čítaní odpovede: ${e.message}`; render(); });
        g.radio.onPush((f) => { if (f[0] === PUSH.logRxData) { nodes.add(f); render(); } });
        g.radio.onClose(() => {
          if (t3 !== g) return;
          t3 = undefined;
          g.radio.close();
          radioState = "rádio sa odpojilo, čakám…";
          render();
          void take();
        });
        t3 = g;
        try { contactsKnown = (await g.radio.contacts()).map((c) => ({ key: c.key, name: c.name, type: 0 })); } catch { /* names from the map */ }
        render();
        return;
      } catch (e) {
        radioState = `rádio: ${e instanceof Error ? e.message : String(e)}`;
        render();
        await new Promise((r) => setTimeout(r, 3000));
      }
    }
  };

  const send = async (command: string) => {
    if (!t3) { status = "rádio nie je pripojené"; render(); return false; }
    status = `posielam: ${command.slice(0, 80)}`;
    render();
    const err = await t3.send(command);
    delivery = { ok: !err, at: Date.now() };
    status = err ? `nedoručené (${err}); asus je mimo dosahu rádia` : `doručené na asus, čakám na odpoveď…`;
    render();
    return !err;
  };

  // A thread of this very machine: the gateway reaches it only over the internet, which is down when the radio is
  // needed, and its agent needs the internet anyway.
  const local = (t: Thread) => {
    if (machineOf(t) !== here || here === GATEWAY_MACHINE) return false;
    status = `vlákno je na tomto počítači (${here}); bez internetu jeho agent nebeží, napíš mu v T3`;
    return true;
  };

  const submit = async (line: string) => {
    const [word = ""] = line.split(/\s+/);
    const arg = line.slice(word.length).trim();
    const sel = mirror.threads[selected];
    switch (word) {
      case "/q": quit(); return;
      case "/new": {
        pendingNew.push({ project: "", text: arg });
        await send(`new ${arg}`);
        return;
      }
      case "/s": case "/v":
        if (!sel) { status = "vyber vlákno (↑↓)"; render(); return; }
        if (local(sel)) break;
        await send(`${word.slice(1)} ${address(sel)}`);
        return;
      case "/ohlas": {
        if (!t3) { status = "rádio nie je pripojené"; break; }
        try { lastAdvert = Math.max(lastAdvert, Number(readFileSync(advertFile, "utf8")) || 0); } catch { /* none yet */ } // another window
        if (Date.now() - lastAdvert < ADVERT_EVERY) { status = `ohlásenie ide celou sieťou, ďalšie o ${Math.ceil((lastAdvert + ADVERT_EVERY - Date.now()) / 60_000)} min`; break; }
        lastAdvert = Date.now();
        mkdirSync(dirname(advertFile), { recursive: true });
        writeFileSync(advertFile, String(lastAdvert));
        await t3.radio.advertFlood();
        status = "ohlásené celou sieťou; repeatery, ktoré ho zachytia, sa ukážu nižšie s „počul ťa“";
        break;
      }
      case "/sync":
        status = "sťahujem vlákna zo strojov…";
        render();
        try {
          const r = await sync();
          reload();
          const missed = Object.entries(r.machines).filter(([, c]) => c.error).map(([m]) => m);
          status = `kópia vlákien obnovená: ${r.changed} zmenených, spolu ${r.total}${missed.length ? `; nedostupné: ${missed.join(", ")}` : ""}`;
        } catch (e) { status = `kópia vlákien: ${e instanceof Error ? e.message : String(e)}`; }
        break;
      default:
        if (word.startsWith("/")) { status = `neznámy príkaz ${word}`; break; }
        if (!sel) { await send(line); return; } // asus entry: a gateway command as typed
        if (local(sel)) break;
        if (await send(`${address(sel)} ${line}`)) mirror = addMessage(sel.id, { role: "user", text: line, via: "mesh" });
        return;
    }
    render();
  };

  // Keys

  const quit = () => {
    process.stdout.write(`${ESC}?7h${ESC}?1049l`);
    t3?.radio.close();
    process.exit(0);
  };
  const move = (by: number) => {
    const ids = [SYSTEM, ...threads().map((t) => t.id)];
    const i = Math.max(0, ids.indexOf(selected));
    selected = ids[Math.max(0, Math.min(ids.length - 1, i + by))]!;
    scroll = 0;
  };
  emitKeypressEvents(process.stdin);
  if (process.stdin.isTTY) process.stdin.setRawMode(true);
  process.stdin.on("keypress", (str: string | undefined, key: { name?: string; ctrl?: boolean; meta?: boolean; sequence?: string }) => {
    const page = Math.max(1, (process.stdout.rows || 30) - 15);
    if (key.ctrl && (key.name === "c" || (key.name === "d" && !input))) quit();
    else if (key.name === "up") move(-1);
    else if (key.name === "down") move(1);
    else if (key.name === "pageup") scroll += page;
    else if (key.name === "pagedown") scroll = Math.max(0, scroll - page);
    else if (key.name === "tab") {
      filterAt = filterAt + 1 >= filters().length ? 0 : filterAt + 1;
      selected = SYSTEM;
      scroll = 0;
    } else if (key.name === "return" || key.name === "enter") {
      const line = input.trim();
      input = "";
      if (line && single && !line.startsWith("/")) view = "thread"; // what is sent to a thread shows up in it
      if (line) void submit(line).catch((e: unknown) => { status = `chyba: ${e instanceof Error ? e.message : String(e)}`; render(); });
      else if (single && view === "list") { view = "thread"; status = undefined; scroll = 0; } // an empty line opens the thread
    } else if (key.name === "backspace") input = [...input].slice(0, -1).join("");
    else if (key.name === "escape" && !input && single && view === "thread") { view = "list"; status = undefined; }
    else if (key.name === "escape" || (key.ctrl && key.name === "u")) input = "";
    else if (str && !key.ctrl && !key.meta && str >= " ") input += str;
    render();
  });
  process.stdout.on("resize", render);
  process.stdout.write(`${ESC}?1049h${ESC}?7l${ESC}H${ESC}2J`); // no line wrap: a long line is cut at the edge
  const fatal = (e: unknown) => {
    process.stdout.write(`${ESC}?7h${ESC}?1049l\nmesh app: ${e instanceof Error ? e.stack ?? e.message : String(e)}\n`);
    process.exit(1);
  };
  process.on("uncaughtException", fatal);
  process.on("unhandledRejection", fatal);

  // Background: the radio, whether asus is in reach, the copy on disk, the node names

  render();
  void take();
  let syncing = false;
  const probe = async () => {
    online = await reachable();
    render();
    const tried = Object.values(mirror.machines).map((c) => Date.parse(c.tried ?? c.at ?? "") || 0);
    if (online && !syncing && (!tried.length || Date.now() - Math.min(...tried) > 10 * 60_000)) {
      syncing = true;
      try { await sync(); reload(); render(); } catch { /* mesh auto or /sync tries again */ } finally { syncing = false; }
    }
    if (online) refreshDirectory().then((fresh) => { if (fresh) directory = loadDirectory(); }, () => {});
  };
  void probe();
  setInterval(() => void probe(), 20_000);
  setInterval(() => { const before = mirrorTime; reload(); if (mirrorTime !== before) render(); }, 5000);
  setInterval(() => { for (const r of assemble.flush()) onReply(r); render(); }, 30_000); // "pred N min", a lost end
};
