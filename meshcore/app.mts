// mesh app: T3 over the mesh in a terminal (the window is `mesh okno`, okno.mts; both run relacia.mts). Left the threads of
// asus, x270, dell and e540 from the mirror (zrkadlo.mts, copied while online), right the selected thread's messages, below the nodes the
// radio hears. A line typed goes over the radio to the selected thread; the reply is added to it.
import { emitKeypressEvents } from "node:readline";
import { Relacia, SYSTEM, said } from "./relacia.mts";
import { GATEWAY_MACHINE, address, machineOf, shortId, type Thread } from "./zrkadlo.mts";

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
const ESC = "\x1b[";
const dim = (s: string) => `${ESC}2m${s}${ESC}22m`;
const bold = (s: string) => `${ESC}1m${s}${ESC}22m`;
const inv = (s: string) => `${ESC}7m${s}${ESC}27m`;
const cyan = (s: string) => `${ESC}36m${s}${ESC}39m`;
const green = (s: string) => `${ESC}32m${s}${ESC}39m`;
const red = (s: string) => `${ESC}31m${s}${ESC}39m`;
const yellow = (s: string) => `${ESC}33m${s}${ESC}39m`;

export const app = async () => {
  const r = new Relacia(() => render());
  let filterAt = 0; // filters()[0]: every thread
  let selected = SYSTEM;
  let scroll = 0; // message lines scrolled up from the bottom
  let input = "";
  // A window narrower than NARROW shows one pane at a time, like a phone: the thread list, or the open thread.
  let view: "list" | "thread" = "list";
  let single = false;
  let keysShown = true; // the keys of the current view instead of the last event, until something happens
  let seenStatus = r.status;

  // Tab goes through: every thread, each machine, each project (of a machine) that has threads in the copy.
  type Filter = { name: string; machine?: string; project?: string };
  const filters = (): Filter[] => {
    const all = Object.values(r.mirror.threads);
    const machines = [...new Set(all.map(machineOf))];
    const projects = [...new Set(all.filter((t) => t.project).map((t) => `${machineOf(t)}\0${t.project}`))].sort();
    return [
      { name: "všetky stroje" },
      ...machines.map((machine) => ({ name: machine, machine })),
      ...projects.map((k) => { const [machine, project] = k.split("\0") as [string, string]; return { name: `${project} · ${machine}`, machine, project }; }),
    ];
  };
  const filter = () => filters()[filterAt] ?? { name: "všetky stroje" };
  const threads = () => { const f = filter(); return r.threads(f.machine, f.project); };
  const tag = (t: Thread) => (machineOf(t) === GATEWAY_MACHINE ? "" : `${machineOf(t)} · `);

  // Drawing

  let drawing = false;
  const render = () => {
    if (drawing) return;
    drawing = true;
    setImmediate(draw);
  };
  const draw = () => {
    drawing = false;
    if (r.status !== seenStatus) { seenStatus = r.status; keysShown = false; }
    const { mirror, online, t3, delivery, systemLog, nodes, lastAdvert } = r;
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
    const radioText = t3 ? `rádio ${t3.self.name}` : r.radioState;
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
    const line = (t: Thread) => { const l = `${mark(t)} ${tag(t)}${t.title || shortId(t.id)}`; return listW >= 44 ? `${fit(l, listW - 5)} ${age(t).padStart(4)}` : l; };
    const entries = [{ id: SYSTEM, line: `${systemLog.length ? "•" : " "} asus: odpovede bez vlákna` }, ...list.map((t) => ({ id: t.id, line: line(t), t }))];
    const left: string[] = [bold(fit(`Vlákna · ${filter().name} (${list.length})`, listW))];
    const at = Math.max(0, entries.findIndex((e) => e.id === selected));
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
      for (const o of r.outbox.filter((o) => o.thread === t.id)) lines.push(`${cyan("Ty")}${dim(` · ${o.state}`)}`, ...wrap(o.text, rightW), "");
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
      ? "↑↓ vlákno · PgUp/PgDn správy · Tab stroj/projekt · Enter pošle · /new [projekt] [~model] text · /s · /v · /d uzavrieť · /ohlas · /sync · /q"
      : view === "list"
        ? "↑↓ vlákno · Enter otvorí · Tab filter · /q koniec"
        : "Esc späť · Enter pošle · /s · /v · PgUp/PgDn";
    out.push(dim(fit(keysShown || !r.status ? keys : r.status, W)));
    const sel = mirror.threads[selected];
    const prompt = !sel ? "asus> " : `${address(sel)}> `;
    let shownInput = input;
    while (width(prompt + shownInput) >= W) shownInput = shownInput.slice(1);
    out.push(`${prompt}${shownInput}`);
    // Each line is cleared before it is written: a clear after a line as wide as the window would erase its last column.
    process.stdout.write(`${ESC}H${out.map((l) => `${ESC}2K${l}`).join("\r\n")}${ESC}J`);
  };

  const submit = async (line: string) => {
    const [word = ""] = line.split(/\s+/);
    const arg = line.slice(word.length).trim();
    const sel = r.mirror.threads[selected];
    switch (word) {
      case "/q": quit(); return;
      case "/new": {
        const [first = ""] = arg.split(/\s+/);
        const known = ["scratch", "spotrex", "weft"].includes(first);
        await r.newThread(known ? first : "", known ? arg.slice(first.length) : arg);
        return;
      }
      case "/d": // settle the selected thread
        if (!sel) { r.status = "vyber vlákno (↑↓)"; break; }
        await r.organize(sel.id, "settle");
        return;
      case "/s": case "/v":
        if (!sel) { r.status = "vyber vlákno (↑↓)"; break; }
        await r.ask(sel.id, word === "/s" ? "s" : "v");
        return;
      case "/ohlas": await r.advert(); return;
      case "/sync": await r.syncNow(); return;
      default:
        if (word.startsWith("/")) { r.status = `neznámy príkaz ${word}`; break; }
        await r.write(sel ? sel.id : SYSTEM, line); // the asus entry: a gateway command as typed
        // As before, a message that did not go is not kept; the status line says why.
        for (const o of r.outbox.filter((o) => o.state === "nedoručené")) r.drop(o.id);
        return;
    }
    render();
  };

  // Keys

  const quit = () => {
    process.stdout.write(`${ESC}?7h${ESC}?1049l`);
    r.close();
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
      if (line) void submit(line).catch((e: unknown) => { r.status = `chyba: ${e instanceof Error ? e.message : String(e)}`; render(); });
      else if (single && view === "list") { view = "thread"; keysShown = true; scroll = 0; } // an empty line opens the thread
    } else if (key.name === "backspace") input = [...input].slice(0, -1).join("");
    else if (key.name === "escape" && !input && single && view === "thread") { view = "list"; keysShown = true; }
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
  render();
  r.start();
};
