// The page of `mesh okno` (okno.mts serves it with the types stripped). It only draws what the server says and sends
// what is clicked or typed: every change of the session comes as one event, and the page then asks for the thread
// list and the open thread again. The address ends with #<thread id> or #nove, so each view can be opened directly.

type Summary = {
  id: string; short: string; title: string; project: string; machine: string; address: string; status: string; statusText: string;
  updatedAt: string; settled: boolean; snoozed: boolean; organizing?: string; model?: string; modelKey?: string; provider?: string; waitingReply: boolean; fetchingMore: boolean; restLost: boolean; readOnly?: string;
};
type Node = { id: string; name: string; snr: number; rssi: number; last: number; count: number; heardMe?: number };
type State = {
  here: string; gateway: string; online?: boolean; radio: { ok: boolean; name: string };
  delivery?: { ok: boolean; at: string };
  copy: { newest?: string; missing: { machine: string; since?: string; error?: string }[] };
  status?: string; threads: Summary[]; system: { unread: number }; projects: [string, string][];
  newRequest?: { req: string; text: string; project: string; model?: string; from?: string; machine: string; state: string; error?: string; thread?: string; maybe?: boolean };
  models: { alias: string; label: string; provider?: string; key: string }[]; defaultModel: string;
  nodes: { packets: number; list: Node[]; lastAdvert?: number; advertEvery: number };
};
type Msg = { role: string; text: string; via?: string; at?: string; more?: number };
type Out = { id: number; text: string; state: string; error?: string; at: string };
type Detail = Partial<Summary> & { id: string; system?: boolean; messages: Msg[]; outbox: Out[] };

const SYSTEM = "asus";
const MAX_TEXT = 160; // one radio message
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const app = $<HTMLDivElement>("app"), list = $<HTMLDivElement>("list"), chips = $<HTMLDivElement>("chips");
const head = $<HTMLElement>("head"), timeline = $<HTMLDivElement>("timeline"), scroller = $<HTMLDivElement>("scroll");
const text = $<HTMLTextAreaElement>("text"), hint = $<HTMLSpanElement>("hint"), sendBtn = $<HTMLButtonElement>("send");
const modelBtn = $<HTMLButtonElement>("modelBtn"), modelMenu = $<HTMLDivElement>("modelMenu");
const radioBox = $<HTMLDivElement>("radio"), nodesBox = $<HTMLDivElement>("nodes"), q = $<HTMLInputElement>("q");

let state: State | undefined;
let detail: Detail | undefined;
let selected = decodeURIComponent(location.hash.slice(1)) || SYSTEM; // a thread id, SYSTEM or "nove"
let machine = ""; // the filter: "" every machine
let project = "scratch"; // where a new thread starts
let model = ""; // its model (an alias of state.models), the default until one is picked
// The address (`<id>[@stroj]`) of the thread a new one goes on from, sent as ^address; set by a thread's model menu.
// An address, not a row id: a radio-only row and the real thread the copy brings in its place share it.
let follow = "";
const followed = () => state?.threads.find((t) => t.address === follow);
const autoOpened = new Set<string>(); // groups opened only because the open thread is in them
const closedByHand = new Set<string>(); // groups he closed himself: the open thread does not reopen them
const open = new Set<string>(); // the sidebar's groups shown open, as T3's Working, Snoozed and Settled
let shown: string[] = []; // the sidebar's rows in order, for Alt+↑/↓
let drawn = { list: "", thread: "", radio: "" };
let drawnId = ""; // the thread whose messages are drawn: another one starts at its end
let statusSeen: string | undefined, statusAt = 0, opened = false;
const drafts = new Map<string, string>(); // what was typed and not sent, per thread, as T3 keeps it
// The new thread on its way lives in the session (state.newRequest); the window shows it and acts once on its end.
const waitingNew = () => state?.newRequest?.state === "posiela sa" || state?.newRequest?.state === "doručené";
let handledReq = ""; // the request whose end was acted on (the session forgets it a moment later)
let newFailed = ""; // why the last new thread did not start, shown in the new-thread view until the next send
let newFailedHere = false; // the radio of this window did not get it out (not asus refusing it)
let failedLink = ""; // the draft (by the address it goes on from) the failure and its returned text belong to
const startedSeen: Record<string, number> = {}; // when a started request was first seen without its thread in the list
let startedMissing: string | undefined; // the draft (link) whose new thread started but is not in the list
// A new thread's text that did not go comes back where it was typed, before anything typed meanwhile.
const giveBack = (sent: string, link = "") => {
  const join = (typed: string) => typed.trim() ? `${sent}\n${typed}` : sent;
  if (selected === "nove" && follow === link) { text.value = join(text.value); drawComposer(); }
  else drafts.set(`nove|${link}`, join(drafts.get(`nove|${link}`) ?? ""));
};

// Text

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const bytes = (s: string) => new TextEncoder().encode(s).length;
const hhmm = (d: Date) => d.toLocaleTimeString("sk-SK", { hour: "2-digit", minute: "2-digit" });
const when = (iso?: string) => {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toDateString() === new Date().toDateString() ? hhmm(d) : `${d.getDate()}. ${d.getMonth() + 1}. ${hhmm(d)}`;
};
const age = (iso: string) => {
  const s = (Date.now() - Date.parse(iso)) / 1000;
  return !(s >= 0) ? "" : s < 3600 ? `${Math.max(1, Math.floor(s / 60))}m` : s < 86_400 ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 86_400)}d`;
};
const ago = (ms: number) => {
  const s = Math.round((Date.now() - ms) / 1000);
  return s < 60 ? `pred ${s} s` : s < 3600 ? `pred ${Math.round(s / 60)} min` : `pred ${Math.round(s / 3600)} h`;
};
const plural = (n: number, one: string, few: string, many: string) => `${n} ${n === 1 ? one : n >= 2 && n <= 4 ? few : many}`;
// How many radio messages a command takes, cut as radio.mts chunks cuts it (at a line break or space in the second
// half of a piece of 157 B: the mark and its digit take 3).
const parts = (command: string) => {
  if (bytes(command) <= MAX_TEXT) return 1;
  let n = 0, rest = command;
  while (rest) {
    n++;
    if (bytes(rest) <= MAX_TEXT - 3) break;
    let cut = 0, size = 0;
    for (const ch of rest) { size += bytes(ch); if (size > MAX_TEXT - 3) break; cut += ch.length; }
    const piece = rest.slice(0, cut), line = piece.lastIndexOf("\n"), space = piece.lastIndexOf(" ");
    const at = line >= cut / 2 ? line : space;
    rest = rest.slice(at >= cut / 2 ? at + 1 : cut);
  }
  return n;
};
// T3's replies are Markdown; the radio carries them plain. Bold, code, lists and links (their text) are kept.
const inline = (s: string) => esc(s)
  .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
  .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
  .replace(/`([^`]+)`/g, "<code>$1</code>");
const markdown = (s: string) => {
  const out: string[] = [];
  let items: string[] = [], para: string[] = [];
  const close = () => {
    if (para.length) out.push(`<p>${inline(para.join("\n"))}</p>`);
    if (items.length) out.push(`<ul>${items.map((i) => `<li>${inline(i)}</li>`).join("")}</ul>`);
    para = []; items = [];
  };
  let fence: string[] | undefined; // the lines of a ``` block, shown as they are
  for (const line of s.replace(/\r/g, "").split("\n")) {
    if (/^\s*```/.test(line)) {
      if (fence) { out.push(`<pre><code>${esc(fence.join("\n"))}</code></pre>`); fence = undefined; }
      else { close(); fence = []; }
      continue;
    }
    if (fence) { fence.push(line); continue; }
    const item = line.match(/^\s*[-*•]\s+(.*)$/);
    if (item) { if (para.length) { out.push(`<p>${inline(para.join("\n"))}</p>`); para = []; } items.push(item[1]!); }
    else if (!line.trim()) close();
    else if (items.length && /^\s{2,}/.test(line)) items[items.length - 1] += `\n${line.trim()}`;
    else { if (items.length) { out.push(`<ul>${items.map((i) => `<li>${inline(i)}</li>`).join("")}</ul>`); items = []; } para.push(line); }
  }
  if (fence) out.push(`<pre><code>${esc(fence.join("\n"))}</code></pre>`); // a block whose end did not come
  close();
  return out.join("");
};

const ICON = {
  monitor: '<svg class="i" viewBox="0 0 24 24"><rect width="20" height="14" x="2" y="3" rx="2"/><path d="M8 21h8M12 17v4"/></svg>',
  folder: '<svg class="i" viewBox="0 0 24 24"><path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.7-.9l-.8-1.2A2 2 0 0 0 7.9 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2z"/></svg>',
  radio: '<svg class="i" viewBox="0 0 24 24"><path d="M4.9 19.1C1 15.2 1 8.8 4.9 4.9M7.8 16.2c-2.3-2.3-2.3-6.1 0-8.5"/><circle cx="12" cy="12" r="2"/><path d="M16.2 7.8c2.3 2.3 2.3 6.1 0 8.5M19.1 4.9C23 8.8 23 15.1 19.1 19"/></svg>',
  back: '<svg class="i" viewBox="0 0 24 24"><path d="m15 18-6-6 6-6"/></svg>',
  more: '<svg class="i" viewBox="0 0 24 24"><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></svg>',
  chevron: '<svg class="i" viewBox="0 0 24 24"><path d="m9 18 6-6-6-6"/></svg>',
  down: '<svg class="i" viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg>',
  check: '<svg class="i" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/></svg>',
  ask: '<svg class="i" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01"/></svg>',
  bang: '<svg class="i" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/></svg>',
  dot: '<svg class="i" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="3" fill="currentColor"/></svg>',
  noProject: '<svg class="i" viewBox="0 0 24 24"><path d="M5 3h2M11 3h2M17 3h2M3 7v2M21 7v2M3 13v2M21 13v2M5 21h2M11 21h2M17 21h2"/></svg>',
  // whose model it is, as T3 marks it beside the machine
  claude: '<svg class="i" viewBox="0 0 24 24"><path d="M12 2v20M2 12h20M4.9 4.9l14.2 14.2M19.1 4.9 4.9 19.1"/></svg>',
  codex: '<svg class="i" viewBox="0 0 24 24"><path d="M12 2 21 7v10l-9 5-9-5V7z"/><path d="M8 10l3 2-3 2M13 15h3"/></svg>',
  gemini: '<svg class="i" viewBox="0 0 24 24"><path d="M12 2c.6 5.4 4.6 9.4 10 10-5.4.6-9.4 4.6-10 10-.6-5.4-4.6-9.4-10-10 5.4-.6 9.4-4.6 10-10z"/></svg>',
  opencode: '<svg class="i" viewBox="0 0 24 24"><path d="M8 4H5v16h3M16 4h3v16h-3"/></svg>',
  other: '<svg class="i" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/></svg>',
};

// Talking to okno.mts

const act = (body: Record<string, unknown>) =>
  fetch("akcia", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => {});

let refreshing = false, again = false;
const refresh = async () => {
  if (refreshing) { again = true; return; }
  refreshing = true;
  try {
    state = await (await fetch("stav")).json() as State;
    // A status from before the window opened is not news.
    if (state.status !== statusSeen) { statusAt = statusSeen === undefined && !opened ? 0 : Date.now(); statusSeen = state.status; }
    opened = true;
    const nr = state.newRequest?.req === handledReq ? undefined : state.newRequest;
    if (nr?.state === "založené" && nr.thread) {
      // its thread opens: the stub, or the real thread the copy brought in its place (same machine and short id)
      const [short, on] = nr.thread.startsWith("mesh:") ? nr.thread.slice(5).split("@") : [undefined, undefined];
      const open = state.threads.find((t) => t.id === nr.thread) ?? state.threads.find((t) => t.machine === (on ?? state!.gateway) && t.short === short);
      startedSeen[nr.req] ??= Date.now();
      // not in the list (archived meanwhile): after half a minute it is acked anyway, so the next new thread can go
      if (open || Date.now() - startedSeen[nr.req]! > 30_000) {
        handledReq = nr.req; delete startedSeen[nr.req];
        void act({ kind: "seen", req: nr.req });
        if (open) select(open.id, false); else { startedMissing = nr.from ?? ""; drawn.thread = ""; }
      }
    } else if (nr && (nr.state === "nedoručené" || nr.state === "odmietnuté" || nr.state === "zrušené")) {
      // it did not start (or he stopped waiting): text, link, model and project come back; the reason stays in sight
      handledReq = nr.req;
      void act({ kind: "seen", req: nr.req });
      newFailed = nr.state === "zrušené" ? "" : nr.error ?? "";
      newFailedHere = !!nr.maybe; // it went out, asus did not confirm: the thread may still appear
      failedLink = nr.from ?? "";
      const link = nr.from ?? "";
      // its own draft: shown when the new-thread view is open, else its project and model wait with it
      if (selected === "nove" && follow !== link) select("nove", false, link);
      const setup = { project: !nr.from && nr.project ? nr.project : (draftSetup.get(`nove|${link}`)?.project ?? project), model: nr.model ?? model };
      if (selected === "nove") ({ project, model } = setup); else draftSetup.set(`nove|${link}`, setup);
      giveBack(nr.text, link);
      drawn.thread = "";
    }
    // A thread that came only over the radio (mesh:<short id>) gives way to the real one when the copy brings it.
    if (selected !== "nove" && selected !== SYSTEM && !state.threads.some((t) => t.id === selected)) {
      const [short, on] = selected.slice(5).split("@");
      const real = selected.startsWith("mesh:") && state.threads.find((t) => t.machine === (on ?? state!.gateway) && t.short === short);
      if (real) { drafts.set(real.id, drafts.get(selected) ?? ""); selected = real.id; history.replaceState(null, "", `#${encodeURIComponent(real.id)}`); }
      else selected = SYSTEM;
    }
    detail = selected === "nove" ? undefined : await (await fetch(`vlakno/${encodeURIComponent(selected)}`)).json() as Detail;
    draw();
  } catch { hint.textContent = "okno stratilo spojenie so svojím procesom; zavri ho a otvor znova"; hint.className = "hint err"; }
  finally {
    refreshing = false;
    if (again) { again = false; void refresh(); }
  }
};

// Drawing

const visible = () => {
  const needle = q.value.trim().toLowerCase();
  return (state?.threads ?? []).filter((t) => (!machine || t.machine === machine) &&
    (!needle || `${t.title} ${t.project} ${t.machine} ${t.address} ${t.model ?? ""}`.toLowerCase().includes(needle)));
};

// Where T3 puts a thread in its sidebar: on top what wants something of him, below the groups.
const GROUPS = [["running", "Pracuje"], ["snoozed", "Odložené"], ["settled", "Uzavreté"]] as const;
// A snoozed thread that asks something new or failed after it was snoozed wakes, as in T3 (okno.mts summary).
// snoozed before settled: T3 shows a thread that is both under Snoozed
const groupOf = (t: Summary) => t.snoozed ? "snoozed" : t.settled ? "settled" // the session applies T3's wake rule
  : t.status === "running" && !t.waitingReply ? "running" : "";

// The state at the right of a row, as T3's: an icon and a word, or only the age.
const pill = (t: Summary) => {
  const [cls, icon, word] = t.organizing ? ["reply", ICON.dot, "upravuje sa"] : t.fetchingMore ? ["reply", ICON.dot, "prichádza"] : t.waitingReply ? ["reply", ICON.dot, "čaká na odpoveď"]
    : t.status === "waiting" ? ["input", ICON.ask, "čaká na teba"] : t.status === "failed" ? ["failed", ICON.bang, "zlyhalo"]
    : t.status === "running" ? ["running", ICON.dot, "pracuje"] : t.status === "completed" && !t.settled ? ["done", ICON.check, "hotové"] : ["", "", ""];
  return word ? `<span class="pill ${cls}">${icon}${word}</span><time class="age">${age(t.updatedAt)}</time>` : `<time>${age(t.updatedAt)}</time>`;
};
const projectIcon = (name: string) => !name || name === "No project" ? ICON.noProject
  : `<span class="mono" aria-hidden="true">${esc([...name.replace(/[^\p{L}\p{N}]/gu, "")].slice(0, 2).join("").toUpperCase() || "?")}</span>`;
const providerIcon = (p?: string) => p ? `<span class="prov ${esc(p)}" title="${esc(p)}">${ICON[p as keyof typeof ICON] ?? ICON.other}</span>` : "";

const projectName = (name: string) => name && name !== "No project" ? name : "bez projektu";
// In a new thread: which thread it goes on from, with ✕ to drop it.
const followNote = () => {
  const t = followed();
  // the thread left the copy meanwhile: the link still goes, and it can still be dropped
  if (!t && follow) return `<div class="note follow">Nadväzuje na vlákno ${esc(follow)}, ktoré už v zozname nie je; asus ho nájde podľa adresy. <button type="button" class="btn small" data-unfollow>Nenadväzovať</button></div>`;
  return t ? `<div class="note follow">Nadväzuje na vlákno „${esc(t.title)}“: nové vlákno pobeží tam, kde ono, na ${esc(t.machine)}${t.project && t.project !== "No project" ? ` v projekte ${esc(t.project)}` : ", bez projektu"}, a jeho agent dostane odkaz naň. <button type="button" class="btn small" data-unfollow>Nenadväzovať</button></div>` : "";
};
const row = (t: Summary) => `<button class="row" role="option" data-id="${esc(t.id)}" aria-selected="${t.id === selected}">
  <span class="r1"><span class="proj">${projectIcon(t.project)}<span class="clip">${esc(projectName(t.project))}</span></span>${pill(t)}</span>
  <span class="r2">${esc(t.title)}</span>
  <span class="r3"><span class="mach">${ICON.monitor}<span class="clip">${esc(t.machine)}${t.readOnly ? " · len čítanie" : ""}</span></span><span class="model"><span class="clip">${esc(t.model ?? "")}</span>${providerIcon(t.provider)}</span></span></button>`;

const drawList = () => {
  if (!state) return;
  const machines = [...new Set(state.threads.map((t) => t.machine))].sort((a, b) => (a === state!.gateway ? -1 : b === state!.gateway ? 1 : a.localeCompare(b)));
  const chipHtml = [["", "Všetky", state.threads.length] as const, ...machines.map((m) => [m, m, state!.threads.filter((t) => t.machine === m).length] as const)]
    .map(([id, name, n]) => `<button class="chip" data-machine="${esc(id)}" aria-pressed="${machine === id}">${esc(name)} <span class="n">${n}</span></button>`).join("");
  const rows = visible();
  const system = `<button class="row" role="option" data-id="${SYSTEM}" aria-selected="${selected === SYSTEM}">
    <span class="r1"><span class="proj">${ICON.radio} brána asus</span>${state.system.unread ? `<time>${state.system.unread}</time>` : ""}</span>
    <span class="r2">Príkazy pre asus</span>
    <span class="r3"><span class="mach">ls, ? a odpovede bez vlákna</span></span></button>`;
  // Searching lists every match; otherwise the threads that want something, the open one, then T3's groups.
  const searching = !!q.value.trim();
  // The open thread is shown in its group (it may have moved there), unless he closed that group himself.
  const sel = rows.find((t) => t.id === selected), selGroup = sel ? groupOf(sel) : "";
  if (selGroup && !open.has(selGroup) && !closedByHand.has(selGroup)) { open.add(selGroup); autoOpened.add(selGroup); }
  const first = searching ? rows : rows.filter((t) => !groupOf(t));
  shown = [...(searching || machine ? [] : [SYSTEM]), ...first.map((t) => t.id)];
  let html = (searching || machine ? "" : system) + first.map(row).join("");
  if (!searching) for (const [id, name] of GROUPS) {
    const members = rows.filter((t) => groupOf(t) === id);
    if (!members.length) continue;
    html += `<button class="group" data-group="${id}" aria-expanded="${open.has(id)}"><span>${name}</span><span class="n">${members.length}</span>${ICON.chevron}</button>`;
    if (open.has(id)) { html += members.map(row).join(""); shown.push(...members.map((t) => t.id)); }
  }
  if (!rows.length) html += `<div class="empty">${searching ? "nič sa nenašlo" : "v kópii nie sú vlákna; keď bude internet, okno si ich stiahne samo"}</div>`;
  const key = chipHtml + html;
  if (key === drawn.list) return;
  drawn.list = key;
  chips.innerHTML = chipHtml;
  const top = list.scrollTop;
  list.innerHTML = html;
  list.scrollTop = top;
};

const drawRadio = () => {
  if (!state) return;
  const s = state;
  const missing = s.copy.missing.map((m) => m.machine).join(", ");
  const copy = s.copy.newest ? `Kópia vlákien ${when(s.copy.newest)}${missing ? ` · bez ${esc(missing)}` : ""}` : "Kópia vlákien: žiadna";
  const heard = s.nodes.list;
  const html = `
    <div class="line" title="${esc(s.radio.name)}"><span class="dot ${s.radio.ok ? "ok" : "warn"}"></span>${s.radio.ok ? `Rádio <b>${esc(s.radio.name)}</b>` : `<b>${esc(s.radio.name)}</b>`}</div>
    <div class="line"><span class="dot ${s.online === undefined ? "" : s.online ? "ok" : "bad"}"></span>Internet ${s.online === undefined ? "?" : s.online ? "áno" : "nie"}</div>
    <div class="line"><span class="dot ${s.delivery ? (s.delivery.ok ? "ok" : "bad") : ""}"></span>${s.delivery ? `asus: ${s.delivery.ok ? "" : "ne"}doručené ${esc(s.delivery.at)}` : "asus: zatiaľ nič neposlané"}</div>
    <div class="line" title="${esc(s.copy.missing.map((m) => `${m.machine}: ${m.error ?? ""}`).join("\n"))}"><span class="dot ${missing ? "warn" : ""}"></span>${copy}</div>
    <div class="actions"><button class="btn small" id="nodesBtn" aria-expanded="${!nodesBox.hidden}">Uzly (${heard.length})</button><button class="btn small" id="syncBtn" ${s.online ? "" : 'disabled title="kópia sa sťahuje cez internet"'}>Obnoviť kópiu</button></div>`;
  const wait = s.nodes.lastAdvert ? s.nodes.lastAdvert + s.nodes.advertEvery - Date.now() : 0;
  const nodes = `<h3>Uzly, ktoré rádio počuje</h3>
    <p>${plural(s.nodes.packets, "paket", "pakety", "paketov")}${s.nodes.lastAdvert ? ` · ohlásené ${ago(s.nodes.lastAdvert)}` : ""}</p>
    ${heard.map((n) => `<div class="node"><span>${esc(n.name)}</span><span>snr ${n.snr}</span><span class="meta">${ago(n.last)} · ${n.count}×${n.rssi ? ` · rssi ${n.rssi}` : ""}${n.heardMe ? ` · <span class="heard">počul ťa ${ago(n.heardMe)}</span>` : ""}</span></div>`).join("") || "<p>zatiaľ nič</p>"}
    <p><button class="btn small" id="advertBtn" ${!s.radio.ok || wait > 0 ? "disabled" : ""}>Ohlásiť sa celou sieťou</button>${wait > 0 ? ` ďalšie o ${Math.ceil(wait / 60_000)} min` : ""}</p>
    <p>Ohlásenie prejde celou sieťou; repeater, ktorý ho zachytí, sa tu ukáže s „počul ťa“.</p>`;
  if (html + nodes === drawn.radio) return;
  drawn.radio = html + nodes;
  radioBox.innerHTML = html;
  nodesBox.innerHTML = nodes;
};

const drawThread = () => {
  if (!state) return;
  const t = selected === "nove" || selected === SYSTEM ? undefined : state.threads.find((x) => x.id === selected);
  let headHtml: string, body: string;
  const back = `<button class="icon-btn back" id="backBtn" title="Späť na vlákna">${ICON.back}</button>`;
  if (selected === "nove") {
    const on = followed()?.machine ?? state.gateway;
    headHtml = `${back}<div class="where"><b>Nové vlákno</b><span class="sep">·</span><span class="proj">na ${esc(on)} cez rádio</span></div>`;
    // What was sent stays in sight until the new thread opens with its first reply.
    const sending = state.newRequest?.state === "posiela sa";
    const nr = waitingNew() ? state.newRequest : undefined;
    const sent = nr ? `<div class="msg user out"><div class="bubble">${esc(nr.text)}</div><div class="meta">${sending ? "posiela sa rádiom…" : "cez rádio"}</div></div>
      ${sending ? "" : `<div class="note">${nr.maybe ? "Odoslané, ale asus príjem nepotvrdil; čakám, či odpoveď príde. Ak príde, vlákno sa tu otvorí samo." : "Doručené na asus. Zakladá sa nové vlákno; otvorí sa tu samo, keď príde prvá odpoveď."} <button type="button" class="btn small" data-nowait title="Keď odpoveď nepríde (asus sa reštartoval, správa sa stratila): uvoľní políčko pre ďalšie nové vlákno">Nečakať</button></div>`}` : "";
    body = `<p class="lead">Správa ide rádiom na asus a ten založí nové vlákno v T3${on === state.gateway ? "" : ` na ${esc(on)}`}. Keď príde prvá odpoveď, vlákno sa tu otvorí samo.</p>
      ${startedMissing === follow && !waitingNew() ? `<div class="note">Vlákno sa založilo, ale v zozname nie je (možno ho medzitým archivovali).</div>` : ""}
      ${newFailed && !waitingNew() && follow === failedLink ? `<div class="note warn">${newFailedHere ? "Nevedno, či sa nové vlákno založilo" : "Nové vlákno sa nezaložilo"}: ${esc(newFailed.replace(/^! /, "").replace(/\.$/, ""))}. Text je späť v políčku.${newFailedHere ? " Asus ho mohol dostať: ak áno, vlákno sa objaví v zozname samo, tak ho neposielaj hneď znova." : " Enter to skúsi znova."}</div>` : ""}
      ${follow ? followNote() : `<div class="projects">${state.projects.map(([alias, name]) => `<button class="chip" data-project="${esc(alias)}" aria-pressed="${project === alias}">${esc(name)}</button>`).join("")}</div>`}${sent}`;
  } else if (selected === SYSTEM) {
    headHtml = `${back}<div class="where"><span class="proj">brána asus</span><span class="sep">/</span><b>Príkazy pre asus</b></div>`;
    body = `<p class="lead">Čo napíšeš sem, ide bráne na asuse tak, ako je: <code>ls</code> ukáže posledné vlákna, <code>?</code> pomoc. Sem prídu aj odpovede, ktoré nepatria žiadnemu vláknu.</p>`
      + (detail?.messages ?? []).map((m) => message(m)).join("");
  } else if (t && detail) {
    headHtml = `${back}<div class="where"><span class="proj">${esc(projectName(t.project))}</span><span class="sep">/</span><b>${esc(t.title)}</b></div>
      <div class="tags"><span class="tag">${ICON.monitor} ${esc(t.machine)}</span><span class="tag ${esc(t.status)}">${esc(t.statusText)}</span></div>
      <div class="acts"><button class="btn small" id="sBtn" ${t.readOnly ? "disabled" : ""} title="Vypýta si poslednú odpoveď vlákna (s)">Posledná odpoveď</button>
        <button class="icon-btn" id="threadMenuBtn" aria-haspopup="menu" aria-expanded="false" ${t.readOnly || t.organizing ? "disabled" : ""} title="Uzavrieť, odložiť, archivovať (Ctrl+Shift+S uzavrie)">${ICON.more}</button></div>`;
    const msgs = detail.messages.map((m, i, all) => message(m, i === all.findLastIndex((o) => o.role === "assistant") ? t : undefined)).join("") || `<p class="lead">V kópii nie sú správy tohto vlákna. „Posledná odpoveď“ si ju vypýta cez rádio.</p>`;
    const outs = detail.outbox.map((o) => `<div class="msg user out${o.state === "nedoručené" ? " failed" : ""}"><div class="bubble">${esc(o.text)}</div>
      <div class="meta">${o.state === "nedoručené" ? `nedoručené: ${esc(o.error ?? "")}<span class="acts"><button class="btn small" data-retry="${o.id}">Skúsiť znova</button><button class="btn small" data-drop="${o.id}">Zahodiť</button></span>` : "posiela sa rádiom…"}</div></div>`).join("");
    const waiting = t.organizing ? `<div class="note">Asus vlákno upravuje (${esc(ORGANIZE_LABEL[t.organizing] ?? t.organizing)}); potvrdenie príde o chvíľu, pomocný beh trvá okolo 10 s.</div>`
      : t.fetchingMore ? "" : t.waitingReply ? `<div class="note">Doručené na asus. Čakám na odpoveď, príde sama (dlhšia práca trvá aj niekoľko minút).</div>`
      : t.status === "running" && !t.readOnly ? `<div class="note">Vlákno beží na ${esc(t.machine)}; odpoveď príde sama.</div>` : "";
    const ro = t.readOnly ? `<div class="note warn">Toto vlákno je na tomto počítači (${esc(t.machine)}). Rádio posiela správy agentom na asus, dell a e540; agent tohto počítača bez internetu nebeží, preto mu napíš priamo v T3.</div>` : "";
    body = msgs + outs + waiting + ro;
  } else {
    headHtml = `${back}<div class="where"><b>Vlákno nie je v kópii</b></div>`;
    body = "";
  }
  const key = headHtml + body;
  if (key === drawn.thread) return;
  const atBottom = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 40;
  const switched = drawnId !== selected;
  drawn.thread = key;
  drawnId = selected;
  head.innerHTML = headHtml;
  timeline.innerHTML = body;
  if (atBottom || switched) scroller.scrollTop = scroller.scrollHeight;
};

// A long reply comes in parts of three radio messages; the window asks for the next part by itself (fetching).
// `last` is the thread when m is its last reply (a message typed after it does not hide its buttons).
const message = (m: Msg, last?: Summary) => {
  const fetching = !!last?.fetchingMore;
  const meta = `${m.via ? "cez rádio" : "z kópie"}${m.at ? ` · ${when(m.at)}` : ""}`;
  if (m.role === "user") return `<div class="msg user"><div class="bubble">${esc(m.text)}</div><div class="meta">${meta}</div></div>`;
  const left = m.more ? `ešte ${plural(m.more, "správa", "správy", "správ")} rádiom` : "";
  const again = `<div class="more"><button class="btn small" data-again>Stiahnuť odznova</button> <span class="meta">časť odpovede sa cestou stratila</span></div>`;
  const more = last?.restLost && !fetching ? again : !m.more ? "" : !last ? `<div class="more meta">zvyšok tejto odpovede sa nestiahol</div>` : fetching
    ? `<div class="more meta">Zvyšok odpovede prichádza sám, ${left} (asi ${Math.ceil(m.more / 3) * 13} s) <button class="btn small" data-stop>Zastaviť</button></div>`
    : `<div class="more"><button class="btn small" data-more>Zobraziť ďalej</button> <span class="meta">${left}</span></div>`;
  return `<div class="msg assistant"><div class="body">${markdown(m.text)}</div>${more}<div class="meta">T3 · ${meta}</div></div>`;
};

// The composer: where it sends, how many radio messages that takes, why it cannot.
const drawComposer = () => {
  if (!state) return;
  const t = state.threads.find((x) => x.id === selected);
  const ro = t?.readOnly;
  text.disabled = !!ro;
  text.placeholder = ro ? "Do vlákna na tomto počítači sa bez internetu písať nedá" :
    selected === "nove" ? "O čom má byť nové vlákno?" : selected === SYSTEM ? "Príkaz pre asus, napríklad ls" : `Napíš správu do ${t?.title ?? "vlákna"}…`;
  const value = text.value.trim();
  const chosen = state.models.find((m) => m.alias === (model || state!.defaultModel));
  const command = selected === "nove" ? ["new", !follow && project, chosen && chosen.alias !== state.defaultModel && `~${chosen.alias}`, follow && `^${follow}`, "%xx", value].filter(Boolean).join(" ")
    : t ? `${t.address} ${value}` : value;
  // The model, where T3 shows it: a new thread picks one, an existing thread says which it runs on.
  const label = selected === "nove" ? chosen?.label : t ? t.model ?? "Model ?" : undefined;
  const btn = selected === SYSTEM || !label ? "" : `${providerIcon(selected === "nove" ? chosen?.provider : t?.provider)}<span>${esc(label)}</span>${ICON.down}`;
  if (modelBtn.innerHTML !== btn) modelBtn.innerHTML = btn;
  modelBtn.hidden = !btn;
  modelBtn.disabled = !!ro;
  modelBtn.classList.toggle("fixed", selected !== "nove");
  modelBtn.title = selected === "nove" ? "Model nového vlákna"
    : "Model tohto vlákna. Cez rádio ho nezmeníš (T3 príkaz, ktorý správu doručí, model nemení); vieš však pokračovať v novom vlákne s iným modelom.";
  if (modelBtn.disabled) { modelMenu.hidden = true; modelBtn.setAttribute("aria-expanded", "false"); }
  const fresh = state.status && Date.now() - statusAt < 15_000;
  hint.className = `hint${fresh && /nedoručené|chyba|nie je pripojené|^new(?:%[0-9a-z]{1,3})?: |^! /.test(state.status!) ? " err" : ""}`;
  hint.textContent = ro ? "len na čítanie" : fresh ? plain(state.status!) : !state.radio.ok ? state.radio.name
    : selected === "nove" && waitingNew() ? "čakám, kým asus založí predošlé vlákno"
    : value ? `ide rádiom na asus · ${bytes(command)} B · ${plural(parts(command), "správa", "správy", "správ")}`
    : "Enter pošle · Shift+Enter nový riadok";
  sendBtn.disabled = !!ro || !value || (selected === "nove" && waitingNew());
  text.style.height = "auto";
  text.style.height = `${Math.min(160, text.scrollHeight)}px`;
};

// The thread menu (… in the header), as T3's: settle, snooze until a time, archive, each over the radio.
const ORGANIZE_LABEL: Record<string, string> = { settle: "uzavrieť", unsettle: "znovu otvoriť", snooze: "odložiť", unsnooze: "zrušiť odloženie", archive: "archivovať" };
const organize = (t: Summary, action: string, until?: string) => void act({ kind: "organize", thread: t.id, action, until });
const snoozeTimes = () => {
  const at = (d: Date) => d.toISOString().slice(0, 19) + "Z";
  const now = new Date(), hour = new Date(now.getTime() + 3_600_000);
  const evening = new Date(now); evening.setHours(18, 0, 0, 0);
  const morning = new Date(now); morning.setDate(now.getDate() + 1); morning.setHours(8, 0, 0, 0);
  const week = new Date(morning); week.setDate(morning.getDate() + 6);
  return [["o hodinu", at(hour)], ...(now.getHours() < 17 ? [["dnes o 18:00", at(evening)]] : []), ["zajtra o 8:00", at(morning)], ["o týždeň", at(week)]] as [string, string][];
};
const threadMenu = $<HTMLDivElement>("threadMenu");
const drawThreadMenu = (t: Summary) => {
  threadMenu.innerHTML = [
    t.settled ? `<button type="button" role="menuitem" data-org="unsettle">Znovu otvoriť</button>` : `<button type="button" role="menuitem" data-org="settle">Uzavrieť <span class="meta">Ctrl+Shift+S</span></button>`,
    ...(t.snoozed ? [`<button type="button" role="menuitem" data-org="unsnooze">Zrušiť odloženie</button>`] : []),
    `<div class="menu-head" role="presentation">Odložiť</div>`,
    ...snoozeTimes().map(([label, until]) => `<button type="button" role="menuitem" data-org="snooze" data-until="${until}">${label}</button>`),
    `<button type="button" role="menuitem" data-org="archive">Archivovať</button>`,
  ].join("");
};
threadMenu.addEventListener("click", (e) => {
  const pick = (e.target as HTMLElement).closest<HTMLElement>("[data-org]");
  const t = state?.threads.find((x) => x.id === selected);
  if (!pick || !t) return;
  threadMenu.hidden = true;
  organize(t, pick.dataset.org!, pick.dataset.until);
});
threadMenu.addEventListener("keydown", (e) => {
  const items = [...threadMenu.querySelectorAll<HTMLButtonElement>("button")];
  const i = items.indexOf(document.activeElement as HTMLButtonElement);
  if (e.key === "Escape") { threadMenu.hidden = true; $<HTMLButtonElement>("threadMenuBtn")?.focus(); }
  else if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); items[(i + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length]?.focus(); }
});
document.addEventListener("click", (e) => {
  const btn = (e.target as HTMLElement).closest("#threadMenuBtn");
  if (btn) {
    const t = state?.threads.find((x) => x.id === selected);
    if (!t) return;
    threadMenu.hidden = !threadMenu.hidden;
    btn.setAttribute("aria-expanded", String(!threadMenu.hidden));
    if (!threadMenu.hidden) { drawThreadMenu(t); threadMenu.querySelector<HTMLButtonElement>("button")?.focus(); }
  } else if (!threadMenu.hidden && !(e.target as HTMLElement).closest("#threadMenu")) threadMenu.hidden = true;
});

// The session logs the gateway command it sends; the window says what it means.
const plain = (status: string) => {
  const refused = status.match(/^new(?:%[0-9a-z]{1,3})?: /);
  if (refused) return `nové vlákno sa nezaložilo: ${status.slice(refused[0].length).replace(/^! /, "")}`;
  const sent = status.match(/^posielam: (\S+)/)?.[1];
  if (!sent) return status;
  return sent === "v" ? "sťahujem zvyšok odpovede…" : sent === "s" ? "pýtam si poslednú odpoveď…" : sent === "new" ? "zakladám nové vlákno…" : "posielam rádiom…";
};

const draw = () => {
  app.classList.toggle("open", selected !== SYSTEM || location.hash !== "");
  drawList();
  drawRadio();
  drawThread();
  drawComposer();
};

// Doing

// Drafts by where they go: a thread, a new thread („nove|“), or a new thread going on from one („nove|<address>“), so
// two continuations never mix and each keeps its source.
const draftKey = (id = selected, link = follow) => id === "nove" ? `nove|${link}` : id;
const draftSetup = new Map<string, { project: string; model: string }>(); // a new-thread draft's project and model
const swapDraft = (id: string, link = "") => {
  if (draftKey(id, link) === draftKey()) return;
  drafts.set(draftKey(), text.value);
  if (selected === "nove") draftSetup.set(draftKey(), { project, model });
  text.value = drafts.get(draftKey(id, link)) ?? "";
  const setup = id === "nove" ? draftSetup.get(draftKey(id, link)) : undefined;
  if (setup) ({ project, model } = setup);
};
// `link`: for a new thread, the address of the thread it goes on from (the model menu of that thread).
const select = (id: string, focus = true, link = "") => {
  swapDraft(id, link);
  selected = id;
  follow = id === "nove" ? link : "";
  // A thread in a group shows there, the group opened, as T3 keeps the open thread in its place; a group opened only
  // for it closes again when another thread is opened.
  const sel = state?.threads.find((t) => t.id === id);
  const group = sel ? groupOf(sel) : "";
  for (const g of autoOpened) if (g !== group) { open.delete(g); autoOpened.delete(g); }
  if (group && !open.has(group)) { open.add(group); autoOpened.add(group); }
  history.replaceState(null, "", `#${encodeURIComponent(id)}`);
  drawn.thread = "";
  void refresh().then(() => {
    list.querySelector(`[data-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: "nearest" });
    if (focus && !text.disabled) text.focus();
  });
};

const send = () => {
  const value = text.value.trim();
  if (!value || text.disabled) return;
  if (selected === "nove" && waitingNew()) return; // one new thread at a time: the window follows only one
  if (selected === "nove") {
    newFailed = ""; startedMissing = undefined;
    // How it went comes back as state.newRequest (refresh). Only a request the session refused outright (no number)
    // is given back here.
    const link = follow; // where it goes on from, as it was sent: a refusal comes back to that draft
    void fetch("akcia", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "new", project, text: value, model: model || state?.defaultModel, from: link || undefined }) })
      .then((res) => res.json() as Promise<{ ok?: boolean; error?: string; req?: string }>).catch((): { ok?: boolean; error?: string; req?: string } => ({ ok: false }))
      .then((res) => {
        if (res.ok || res.req) return; // a request: its end comes as state.newRequest
        newFailed = res.error ?? "rádio správu neposlalo";
        newFailedHere = false;
        failedLink = link; // the note shows with the draft it went from
        drawn.thread = ""; drawThread();
        giveBack(value, link);
      });
  }
  else void act({ kind: "write", thread: selected, text: value });
  text.value = "";
  drafts.delete(draftKey());
  drawComposer();
};

list.addEventListener("click", (e) => {
  const group = (e.target as HTMLElement).closest<HTMLElement>("[data-group]");
  if (group) {
    const id = group.dataset.group!;
    if (open.has(id)) { open.delete(id); closedByHand.add(id); } else { open.add(id); closedByHand.delete(id); }
    autoOpened.delete(id); drawn.list = ""; drawList(); return;
  }
  const row = (e.target as HTMLElement).closest<HTMLElement>("[data-id]");
  if (row) select(row.dataset.id!);
});
chips.addEventListener("click", (e) => {
  const chip = (e.target as HTMLElement).closest<HTMLElement>("[data-machine]");
  if (!chip) return;
  machine = chip.dataset.machine!;
  drawn.list = "";
  drawList();
});
q.addEventListener("input", () => { drawn.list = ""; drawList(); });
q.addEventListener("keydown", (e) => {
  const rows = visible();
  if (e.key === "Escape") { q.value = ""; drawn.list = ""; drawList(); text.focus(); }
  else if (e.key === "Enter" && rows[0]) { e.preventDefault(); select(rows[0].id); }
});
$<HTMLButtonElement>("new").addEventListener("click", () => select("nove"));
document.addEventListener("click", (e) => {
  const el = e.target as HTMLElement;
  const button = el.closest<HTMLElement>("button");
  if (!button) return;
  if (button.id === "sBtn" || button.dataset.again !== undefined) void act({ kind: "s", thread: selected });
  else if (button.dataset.more !== undefined) void act({ kind: "v", thread: selected });
  else if (button.dataset.stop !== undefined) void act({ kind: "stop", thread: selected });
  else if (button.dataset.retry) void act({ kind: "retry", id: Number(button.dataset.retry) });
  else if (button.dataset.drop) void act({ kind: "drop", id: Number(button.dataset.drop) });
  else if (button.dataset.nowait !== undefined) {
    // Asked once more first: the thread may have come meanwhile (then it opens and nothing comes back to send twice).
    // Else the session stops waiting too (a late answer still gets its row) and the text comes back.
    // The session decides: if the thread came meanwhile it opens, else the request ends and its text comes back.
    const req = state?.newRequest?.req;
    if (req) void act({ kind: "nowait", req }).then(() => refresh()).then(() => text.focus());
  }
  else if (button.dataset.unfollow !== undefined) {
    // the continuation's text joins the plain new-thread draft instead of replacing it; its model and project stay
    // (he just picked that model)
    drafts.delete(draftKey()); follow = "";
    const plain = drafts.get(draftKey()) ?? "";
    if (plain.trim()) text.value = text.value.trim() ? `${plain}\n${text.value}` : plain;
    drawn.thread = ""; drawThread(); drawComposer(); text.focus();
  }
  else if (button.dataset.project) { project = button.dataset.project; drawn.thread = ""; drawThread(); drawComposer(); text.focus(); }
  else if (button.id === "nodesBtn") { nodesBox.hidden = !nodesBox.hidden; drawn.radio = ""; drawRadio(); }
  else if (button.id === "syncBtn") void act({ kind: "sync" });
  else if (button.id === "advertBtn") void act({ kind: "advert" });
  else if (button.id === "backBtn") { history.replaceState(null, "", location.pathname); swapDraft(SYSTEM); selected = SYSTEM; app.classList.remove("open"); drawn.thread = ""; draw(); }
});
$<HTMLFormElement>("composer").addEventListener("submit", (e) => { e.preventDefault(); send(); });
// The model menu of a new thread, above the composer as T3's: click or Enter picks, Escape closes.
const drawMenu = () => {
  const current = selected === "nove" ? model || state?.defaultModel : undefined;
  const sel = selected === "nove" ? undefined : state?.threads.find((t) => t.id === selected);
  // by account, model and effort; a copy from before that compares the label
  const isNow = (m: { key: string; label: string }) => !!sel && (sel.modelKey ? m.key === sel.modelKey : m.label === sel.model);
  const head = selected === "nove" ? "" : `<div class="menu-head" id="menuHead" role="presentation">Model tohto vlákna cez rádio nezmeníš. Pokračovať v novom vlákne s iným modelom:</div>`;
  if (head) modelMenu.setAttribute("aria-describedby", "menuHead"); else modelMenu.removeAttribute("aria-describedby");
  modelMenu.innerHTML = head + (state?.models ?? []).map((m) => selected === "nove"
    ? `<button type="button" role="menuitemradio" data-model="${esc(m.alias)}" aria-checked="${m.alias === current}">${providerIcon(m.provider)}<span>${esc(m.label)}</span></button>`
    : `<button type="button" role="menuitem" data-model="${esc(m.alias)}"${isNow(m) ? ' data-current aria-current="true"' : ""}>${providerIcon(m.provider)}<span>${esc(m.label)}</span>${isNow(m) ? `<span class="meta">tento</span>` : ""}</button>`).join("");
};
modelBtn.addEventListener("click", () => {
  modelMenu.hidden = !modelMenu.hidden;
  modelBtn.setAttribute("aria-expanded", String(!modelMenu.hidden));
  if (!modelMenu.hidden) { drawMenu(); (modelMenu.querySelector<HTMLButtonElement>('[aria-checked="true"]') ?? modelMenu.querySelector<HTMLButtonElement>("button:not([data-current])"))?.focus(); }
});
modelMenu.addEventListener("click", (e) => {
  const pick = (e.target as HTMLElement).closest<HTMLElement>("[data-model]");
  if (!pick) return;
  modelMenu.hidden = true; modelBtn.setAttribute("aria-expanded", "false");
  const from = selected !== "nove" ? state?.threads.find((t) => t.id === selected) : undefined;
  if (from && pick.dataset.current !== undefined) { modelBtn.focus(); return; } // the model it already runs on
  model = pick.dataset.model!;
  if (from) {
    // An existing thread keeps its model: the work goes on in a new thread on the picked one. What was typed goes
    // along, and the gateway tells the new agent the old thread's full id (^address, a few bytes on the radio).
    const typed = text.value, picked = model;
    text.value = "";
    drafts.delete(from.id);
    select("nove", true, from.address); // its own draft: a continuation of another thread stays apart
    model = picked; // the model just picked, over what that draft had
    project = state?.projects.find(([, name]) => name === projectName(from.project))?.[0] ?? "scratch";
    if (typed.trim()) text.value = text.value.trim() ? `${typed}\n${text.value}` : typed;
    drawn.thread = ""; drawThread();
  }
  drawComposer();
  text.focus();
  text.setSelectionRange(text.value.length, text.value.length);
});
modelMenu.addEventListener("keydown", (e) => {
  const items = [...modelMenu.querySelectorAll<HTMLButtonElement>("button")];
  const i = items.indexOf(document.activeElement as HTMLButtonElement);
  if (e.key === "Escape") { modelMenu.hidden = true; modelBtn.setAttribute("aria-expanded", "false"); modelBtn.focus(); }
  else if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); items[(i + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length]?.focus(); }
});
document.addEventListener("click", (e) => {
  if (!modelMenu.hidden && !(e.target as HTMLElement).closest("#modelMenu, #modelBtn")) { modelMenu.hidden = true; modelBtn.setAttribute("aria-expanded", "false"); }
});
text.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
});
text.addEventListener("input", drawComposer);
// Ctrl+N a new thread, Ctrl+K the search, Alt+↑/↓ the thread above or below.
document.addEventListener("keydown", (e) => {
  if (e.ctrlKey && e.key.toLowerCase() === "n") { e.preventDefault(); select("nove"); }
  // Ctrl+Shift+S settles the open thread, as in T3 (again: opens it back)
  else if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "s") {
    e.preventDefault();
    const t = state?.threads.find((x) => x.id === selected);
    if (t && !t.readOnly && !t.organizing) organize(t, t.settled ? "unsettle" : "settle");
  }
  else if (e.ctrlKey && e.key.toLowerCase() === "k") { e.preventDefault(); q.focus(); q.select(); }
  else if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
    e.preventDefault();
    const ids = shown;
    const i = ids.indexOf(selected);
    const next = ids[Math.max(0, Math.min(ids.length - 1, i + (e.key === "ArrowUp" ? -1 : 1)))];
    if (next) { select(next); list.querySelector(`[aria-selected="true"]`)?.scrollIntoView({ block: "nearest" }); }
  }
});

addEventListener("hashchange", () => { const id = decodeURIComponent(location.hash.slice(1)); if (id && id !== selected) select(id); });
const events = new EventSource("udalosti");
events.onmessage = () => void refresh();
setInterval(() => { drawn = { list: "", thread: drawn.thread, radio: "" }; draw(); }, 30_000); // "16m", "pred 2 min"
text.focus();
