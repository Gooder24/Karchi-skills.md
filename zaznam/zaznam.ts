#!/usr/bin/env bun
// zaznam: a record of how Karchi works on x270, for agents that will later do his work (zaznam/SKILL.md).
// Off until `zaznam zapni`.
//
//   zaznam zapni             turn it on, also after a restart: recorder on x270, OCR timer on asus (any machine)
//   zaznam vypni             turn both off; the data stays (any machine)
//   zaznam nahravaj          x270, zaznam.service: Hyprland events + a WebP screenshot when the screen changes
//   zaznam stav              is it on and recording, today's screenshots and MB, paused until when (any machine)
//   zaznam pauza [minúty]    stop recording, for good or for N minutes (any machine)
//   zaznam pokracuj          record again (any machine)
//   zaznam index             asus, zaznam-index.timer: OCR of new screenshots from x270 into ~/zaznam/zaznam.sqlite
//   zaznam hladaj <text>     screenshots whose text, app or title contains it (any machine, reads asus)
//   zaznam den [YYYY-MM-DD]  time per app and window title on a day (any machine, reads asus)
//
// x270 keeps the screenshots (~/.local/share/zaznam/<day>/), asus the searchable text and the events. Nothing is
// sent anywhere else.
import { Database } from "bun:sqlite";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statfsSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { hostname, homedir } from "node:os";
import { dirname, join } from "node:path";

const X270 = "karchi";
const ASUS = "asus-vivobook-x1504v";
const DATA = join(homedir(), ".local/share/zaznam"); // on x270
const PAUZA = join(DATA, "pauza");
const INDEX = join(homedir(), "zaznam"); // on asus
const here = hostname();

// Windows that are never photographed and whose titles are not kept: password prompts and private browsing.
const SUKROMNE_TRIEDA = /keepass|bitwarden|1password|pinentry|polkit|gcr-prompter/i;
const SUKROMNE_TITUL = /private browsing|incognito|inkognito|inprivate|súkromné okno|súkromné prehliadanie/i;

const den = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const cas = (d = new Date()) =>
  `${String(d.getHours()).padStart(2, "0")}${String(d.getMinutes()).padStart(2, "0")}${String(d.getSeconds()).padStart(2, "0")}-${String(d.getMilliseconds()).padStart(3, "0")}`;

// env is passed on purpose: Bun's spawn does not see later changes of process.env (the Hyprland signature).
const run = (cmd: string[], timeout = 30_000) => {
  const p = Bun.spawnSync(cmd, { timeout, stdout: "pipe", stderr: "pipe", env: process.env });
  return { ok: p.exitCode === 0, out: p.stdout.toString(), err: p.stderr.toString() };
};

// Runs a subcommand on the machine that holds the data, over ssh from elsewhere (a login shell: bun is in mise;
// ~/.local/bin is not on x270's login PATH, hence the full path).
const shq = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
const cezSsh = (alias: string, args: string[]) => Bun.spawnSync(["ssh", "-o", "ConnectTimeout=10", "-o", "BatchMode=yes", alias,
  `bash -lc ${shq(["$HOME/.local/bin/zaznam", ...args.map(shq)].join(" "))}`], { stdout: "inherit", stderr: "inherit" }).exitCode ?? 1;
const tam = (stroj: string, alias: string, args: string[]) => {
  if (here !== stroj) process.exit(cezSsh(alias, args));
};

// ---------------------------------------------------------------- x270: the recorder

type Okno = { trieda: string; titul: string };

function hyprEnv() {
  const xdg = process.env.XDG_RUNTIME_DIR ?? `/run/user/${process.getuid?.() ?? 1000}`;
  // The newest instance: after a Hyprland restart the service's inherited signature is stale.
  const dirs = readdirSync(join(xdg, "hypr")).map((n) => ({ n, t: statSync(join(xdg, "hypr", n)).mtimeMs }));
  dirs.sort((a, b) => b.t - a.t);
  const sig = dirs[0]?.n;
  if (!sig) throw new Error("Hyprland nebeží");
  process.env.HYPRLAND_INSTANCE_SIGNATURE = sig;
  process.env.XDG_RUNTIME_DIR = xdg;
  process.env.WAYLAND_DISPLAY ??= "wayland-1";
  return { xdg, sock: join(xdg, "hypr", sig, ".socket2.sock") };
}

const pauzaDo = (): number | null => {
  if (!existsSync(PAUZA)) return null;
  const until = Number(readFileSync(PAUZA, "utf8").trim() || 0);
  if (until && until < Date.now()) { unlinkSync(PAUZA); return null; }
  return until; // 0 = until `zaznam pokracuj`
};

// DMS asks for the polkit password in a Quickshell window titled "Authentication".
const sukromne = (o: Okno) => SUKROMNE_TRIEDA.test(o.trieda) || SUKROMNE_TITUL.test(o.titul) ||
  (/quickshell/i.test(o.trieda) && /^authentication$/i.test(o.titul.trim()));

function aktivne(): Okno {
  const r = run(["hyprctl", "activewindow", "-j"], 5_000);
  try {
    const w = JSON.parse(r.out || "{}") as { class?: string; title?: string };
    return { trieda: w.class ?? "", titul: w.title ?? "" };
  } catch { return { trieda: "", titul: "" }; }
}

// A password window anywhere on a shown workspace (not only the focused one) stops the screenshot.
function sukromneNaObrazovke() {
  try {
    const ws = new Set((JSON.parse(run(["hyprctl", "monitors", "-j"], 5_000).out) as { activeWorkspace: { id: number }; specialWorkspace?: { id: number } }[])
      .flatMap((m) => [m.activeWorkspace.id, m.specialWorkspace?.id ?? 0]).filter((id) => id !== 0));
    const okna = JSON.parse(run(["hyprctl", "clients", "-j"], 5_000).out) as { class: string; title: string; mapped: boolean; hidden: boolean; pinned: boolean; workspace: { id: number } }[];
    return okna.some((o) => o.mapped && !o.hidden && (o.pinned || ws.has(o.workspace.id)) && sukromne({ trieda: o.class, titul: o.title }));
  } catch { return true; } // unknown: better no screenshot
}

const obrazovkaZapnuta = () => {
  try {
    return (JSON.parse(run(["hyprctl", "monitors", "-j"], 5_000).out) as { dpmsStatus: boolean }[]).some((m) => m.dpmsStatus);
  } catch { return false; }
};

// A 64 x 36 grid of the screen's brightness from a binary PPM (P6), to tell a real change from a blinking cursor.
function mriezka(ppm: Uint8Array) {
  let pos = 0, polia: number[] = [];
  while (polia.length < 4) { // P6, width, height, maxval, separated by whitespace
    while (ppm[pos] === 0x20 || ppm[pos] === 0x0a || ppm[pos] === 0x0d || ppm[pos] === 0x09) pos++;
    let s = "";
    while (pos < ppm.length && ![0x20, 0x0a, 0x0d, 0x09].includes(ppm[pos]!)) s += String.fromCharCode(ppm[pos++]!);
    polia.push(polia.length === 0 ? 0 : Number(s));
  }
  pos++;
  const [, w, h] = polia as [number, number, number, number];
  const g = new Uint8Array(64 * 36);
  for (let y = 0; y < 36; y++) for (let x = 0; x < 64; x++) {
    const i = pos + ((Math.floor((y + 0.5) * h / 36) * w + Math.floor((x + 0.5) * w / 64)) * 3);
    g[y * 64 + x] = (ppm[i]! * 3 + ppm[i + 1]! * 6 + ppm[i + 2]!) / 10;
  }
  return g;
}
const zmena = (a: Uint8Array | null, b: Uint8Array) => {
  if (!a) return true;
  let n = 0;
  for (let i = 0; i < b.length; i++) if (Math.abs(a[i]! - b[i]!) > 16) n++;
  return n > b.length * 0.01;
};

async function nahravaj() {
  if (here !== X270) { console.error("zaznam nahravaj beží len na x270"); process.exit(2); }
  const { xdg, sock } = hyprEnv();
  mkdirSync(DATA, { recursive: true });
  const ppm = join(xdg, "zaznam.ppm"); // tmpfs: the 3 MB raw picture never touches the disk
  const zapis = (e: string, d: unknown) => {
    const dir = join(DATA, den());
    mkdirSync(dir, { recursive: true });
    appendFileSync(join(dir, "udalosti.jsonl"), JSON.stringify({ t: Date.now(), e, d }) + "\n");
  };
  let posledna: Uint8Array | null = null, poslednyCas = 0, naplanovane: ReturnType<typeof setTimeout> | null = null, bolaPauza = false;

  // Async, so the event socket keeps being read while dms and ffmpeg work; one screenshot at a time.
  const spusti = async (cmd: string[]) => {
    const p = Bun.spawn(cmd, { stdout: "ignore", stderr: "ignore", env: process.env, timeout: 20_000 });
    return (await p.exited) === 0;
  };
  let fotim = false, dalsia = "";
  const snimka = async (dovod: string): Promise<void> => {
    if (fotim) { dalsia = dovod; return; } // a window change during a capture gets its own one right after
    if (pauzaDo() !== null || !obrazovkaZapnuta()) return;
    const okno = aktivne();
    if (sukromne(okno) || sukromneNaObrazovke()) return;
    if (freeGb() < 10) return; // a full disk would stop T3 on x270
    fotim = true;
    try {
      rmSync(ppm, { force: true });
      if (!await spusti(["dms", "screenshot", "all", "--format", "ppm", "--no-clipboard", "--no-notify", "-d", xdg, "--filename", "zaznam.ppm"]) || !existsSync(ppm)) return;
      const g = mriezka(new Uint8Array(readFileSync(ppm)));
      if (!zmena(posledna, g)) return;
      const dir = join(DATA, den(), "snimky");
      mkdirSync(dir, { recursive: true });
      const meno = `${cas()}.webp`;
      if (await spusti(["ffmpeg", "-loglevel", "error", "-y", "-i", ppm, "-c:v", "libwebp", "-quality", "60", join(dir, meno)])) {
        posledna = g;
        poslednyCas = Date.now();
        zapis("snimka", { subor: meno, dovod, ...okno });
      }
    } finally {
      rmSync(ppm, { force: true });
      fotim = false;
      if (dalsia) { const dv = dalsia; dalsia = ""; void snimka(dv); }
    }
  };
  // A burst of events (a new window, its title, the workspace) makes one screenshot: later events of the burst
  // do not move it, so a window that keeps changing its title cannot postpone it forever.
  const onskor = (dovod: string, ms = 800) => {
    if (naplanovane) return;
    naplanovane = setTimeout(() => { naplanovane = null; void snimka(dovod); }, Math.max(ms, 2_000 - (Date.now() - poslednyCas)));
  };

  // Every 15 s: a screenshot if the screen changed without a window event (scrolling, typing, a page loading);
  // every 10 min: old screenshots go when x270 runs short of space. The pause shows up in the events.
  setInterval(() => {
    const p = pauzaDo() !== null;
    if (p !== bolaPauza) { zapis(p ? "pauza" : "pokracovanie", null); bolaPauza = p; }
    if (!naplanovane && Date.now() - poslednyCas > 15_000) void snimka("cas");
  }, 15_000);
  setInterval(upratat, 600_000);
  upratat();

  // An event repeated within 10 s is not written again: a window flipping its title (Weft does it several times a
  // second) would otherwise fill the log. A window's title (a counter, a progress bar) is written at most every 5 s,
  // the last one of a burst after it. v1 events that only repeat a v2 event are left out.
  const videne = new Map<string, number>();
  // Titles: `true` = write it now; otherwise the newest title waits and is written 5 s after the last one, unless
  // the window went back to the title already logged.
  const titulky = new Map<string, { t: number; posledny: string; caka?: ReturnType<typeof setTimeout> }>();
  const titulok = (e: string, okno: string, d: string) => {
    const z = titulky.get(`${e}>>${okno}`) ?? { t: 0, posledny: "" };
    titulky.set(`${e}>>${okno}`, z);
    if (z.caka) clearTimeout(z.caka);
    z.caka = undefined;
    if (d === z.posledny) return false;
    const ostava = 5_000 - (Date.now() - z.t);
    if (ostava <= 0) { z.t = Date.now(); z.posledny = d; return true; }
    z.caka = setTimeout(() => {
      z.caka = undefined; z.t = Date.now(); z.posledny = d;
      if (pauzaDo() === null) zapis(e, d);
    }, ostava);
    if (titulky.size > 500) for (const [k, v] of titulky) if (!v.caka && Date.now() - v.t > 5_000) titulky.delete(k);
    return false;
  };
  const dekoder = new TextDecoder(); // stream: a letter split between two reads stays whole
  const NEZAPISOVAT = new Set(["windowtitle", "screencast", "screencastv2", "activewindowv2"]); // screencast: our own screenshots
  let aktivna = "", posledne = "";
  let zvysok = "";
  await Bun.connect({
    unix: sock,
    socket: {
      data(_s, chunk) {
        zvysok += dekoder.decode(chunk, { stream: true });
        const riadky = zvysok.split("\n");
        zvysok = riadky.pop() ?? "";
        if (pauzaDo() !== null) return;
        for (const r of riadky) {
          const i = r.indexOf(">>");
          if (i < 0) continue;
          const e = r.slice(0, i);
          let d = r.slice(i + 2);
          if (SUKROMNE_TITUL.test(d) || SUKROMNE_TRIEDA.test(d)) d = "(súkromné)";
          if (e === "activewindowv2") { if (d !== aktivna) { aktivna = d; onskor(e); } continue; }
          const k = `${e}>>${d}`;
          // A switch to another app is always written, so `zaznam den` counts its time right.
          const t = Date.now();
          const ina = e === "activewindow" && d.split(",")[0] !== posledne.split(",")[0];
          // Titles are throttled per window above; "" is a window too (activewindow>>, = the empty desktop).
          const titulny = e === "windowtitlev2" || e === "activewindow";
          const okno = titulny ? d.split(",")[0]! : "";
          if (NEZAPISOVAT.has(e)) continue;
          if (titulny) { if (!ina && !titulok(e, okno, d)) continue; }
          else {
            if (t - (videne.get(k) ?? 0) < 10_000) { videne.set(k, t); continue; }
            videne.set(k, t);
            if (videne.size > 500) for (const [kk, tt] of videne) if (t - tt > 10_000) videne.delete(kk);
          }
          if (e === "activewindow") {
            // A switch to another app: titles of the previous app still waiting would land after it, so they go.
            posledne = d;
            for (const [k2, v] of titulky) if (k2.startsWith("activewindow>>") && v.caka) { clearTimeout(v.caka); v.caka = undefined; }
            titulky.set(`${e}>>${okno}`, { t: Date.now(), posledny: d });
          }
          zapis(e, d);
          if (e === "workspacev2" || e === "fullscreen") onskor(e);
          else if (e === "windowtitlev2" && d.startsWith(`${aktivna},`)) onskor(e, 1_500);
        }
      },
      close() { console.error("Hyprland zavrel socket, systemd ma spustí znova"); process.exit(1); },
      error(_s, err) { console.error(err); process.exit(1); },
    },
  });
  zapis("start", null);
  void snimka("start");
}

const freeGb = (p = homedir()) => { const s = statfsSync(p); return (s.bavail * s.bsize) / 1e9; };

// Below 30 GB free the oldest days lose their screenshots (their events stay): x270 is Karchi's working machine.
function upratat() {
  if (!existsSync(DATA)) return;
  const dni = readdirSync(DATA).filter((n) => /^\d{4}-\d{2}-\d{2}$/.test(n)).sort();
  for (const d of dni) {
    if (freeGb() >= 30 || d === den()) break;
    // The files go, the folder stays: `zaznam index` fetches from it and skips what is missing.
    const dir = join(DATA, d, "snimky");
    if (existsSync(dir)) for (const f of readdirSync(dir)) rmSync(join(dir, f), { force: true });
  }
}

// ---------------------------------------------------------------- any machine: on, off, state and pause

// The recorder on x270 and the OCR timer on asus go on and off together; `tu` is the half of this machine.
function prepni(zapnut: boolean, kde?: string) {
  const prikaz = zapnut ? "zapni" : "vypni";
  if (kde !== "tu") {
    let chyba = false;
    for (const [stroj, alias] of [[X270, "x270"], [ASUS, "asus"]] as const) {
      if ((here === stroj ? prepniTu(zapnut) : cezSsh(alias, [prikaz, "tu"])) === 0) continue;
      console.error(`${alias}: nepodarilo sa, spusti zaznam ${prikaz} znova, keď bude stroj hore`);
      chyba = true;
    }
    process.exit(chyba ? 1 : 0);
  }
  process.exit(prepniTu(zapnut));
}

function prepniTu(zapnut: boolean) {
  const jednotky = here === X270 ? ["zaznam.service"] : here === ASUS ? ["zaznam-index.service", "zaznam-index.timer"] : [];
  const hlavna = jednotky.at(-1);
  if (!hlavna) { console.error("zaznam beží len na x270 a asuse"); return 2; }
  const ctl = (...args: string[]) => {
    const r = run(["systemctl", "--user", ...args]);
    if (!r.ok) console.error(r.err.trim());
    return r.ok;
  };
  if (!zapnut) {
    if (run(["systemctl", "--user", "cat", hlavna]).ok && !(ctl("stop", ...jednotky) && ctl("disable", ...jednotky))) return 1;
    console.log(here === X270 ? "x270: nahrávanie vypnuté" : "asus: čítanie textu zo snímok vypnuté");
    return 0;
  }
  if (here === ASUS && !Bun.which("tesseract")) {
    console.error("chýba OCR: sudo apt install tesseract-ocr tesseract-ocr-slk tesseract-ocr-eng");
    return 1;
  }
  // Linked from the repository, so `git pull` updates them; `disable` removes the links again.
  const priecinok = dirname(realpathSync(import.meta.path));
  if (!ctl("link", ...jednotky.map((j) => join(priecinok, j))) || !ctl("enable", "--now", hlavna)) return 1;
  console.log(here === X270 ? "x270: nahrávanie zapnuté, aj po reštarte" : "asus: čítanie textu zo snímok zapnuté, každú hodinu");
  return 0;
}

const bezi = () => run(["systemctl", "--user", "is-active", "zaznam.service"]).out.trim() === "active";

function stav() {
  tam(X270, "x270", ["stav"]);
  const p = pauzaDo();
  const dir = join(DATA, den(), "snimky");
  const subory = existsSync(dir) ? readdirSync(dir) : [];
  const mb = subory.reduce((s, f) => s + Bun.file(join(dir, f)).size, 0) / 1e6;
  const spolu = run(["du", "-sm", DATA]).out.split("\t")[0] || "0";
  const zapnute = run(["systemctl", "--user", "is-enabled", "zaznam.service"]).ok;
  if (!bezi()) console.log(zapnute ? "zapnuté, ale nebeží: journalctl --user -u zaznam.service" : "vypnuté, zapneš ho: zaznam zapni");
  else console.log(p === null ? "nahráva" : p === 0 ? "pauza, kým nespustíš zaznam pokracuj" : `pauza do ${new Date(p).toLocaleTimeString("sk")}`);
  console.log(`dnes: ${subory.length} snímok, ${mb.toFixed(1)} MB; spolu na x270 ${spolu} MB, voľných ${freeGb().toFixed(0)} GB`);
}

function pauza(min?: string) {
  tam(X270, "x270", min ? ["pauza", min] : ["pauza"]);
  mkdirSync(DATA, { recursive: true });
  const m = Number(min ?? 0);
  if (!Number.isFinite(m) || m < 0) { console.error("zaznam pauza [minúty]"); process.exit(2); }
  writeFileSync(PAUZA, String(m ? Date.now() + m * 60_000 : 0));
  console.log(m ? `pauza na ${m} min` : "pauza, kým nespustíš zaznam pokracuj");
}

function pokracuj() {
  tam(X270, "x270", ["pokracuj"]);
  rmSync(PAUZA, { force: true });
  console.log(bezi() ? "nahráva" : "pauza zrušená, nahrávanie je vypnuté: zaznam zapni");
}

// ---------------------------------------------------------------- asus: OCR and the index

function db() {
  mkdirSync(INDEX, { recursive: true });
  const d = new Database(join(INDEX, "zaznam.sqlite"));
  d.exec(`PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS udalosti (den TEXT, t INTEGER, e TEXT, d TEXT);
    CREATE INDEX IF NOT EXISTS udalosti_den ON udalosti(den, t);
    CREATE TABLE IF NOT EXISTS dni (den TEXT PRIMARY KEY, velkost INTEGER);
    CREATE VIRTUAL TABLE IF NOT EXISTS snimky USING fts5(cesta UNINDEXED, t UNINDEXED, trieda, titul, text);`);
  return d;
}

async function index() {
  if (here !== ASUS) { console.error("zaznam index beží len na asuse"); process.exit(2); }
  const ls = run(["ssh", "-o", "ConnectTimeout=10", "-o", "BatchMode=yes", "x270",
    "cd ~/.local/share/zaznam 2>/dev/null && find . -name udalosti.jsonl -printf '%h %s\\n'"], 60_000);
  if (!ls.ok) { console.log("x270 nie je dostupný, index počká"); return; }
  // One index at a time (the timer and a run by hand): a second one leaves.
  // The lock lives in the runtime dir, which a reboot empties, so a PID from before cannot block it.
  mkdirSync(INDEX, { recursive: true });
  // /run/user/<uid> by number: Tailscale SSH shells on asus have no XDG_RUNTIME_DIR, the timer has.
  const run_ = `/run/user/${process.getuid?.() ?? 1000}`;
  const zamok = join(existsSync(run_) ? run_ : INDEX, "zaznam-index.lock");
  try { writeFileSync(zamok, String(process.pid), { flag: "wx" }); }
  catch {
    let obsah: string;
    try { obsah = readFileSync(zamok, "utf8"); } catch { console.log("zaznam index práve skončil iný beh"); return; }
    const pid = Number(obsah);
    let zije = !pid && Date.now() - statSync(zamok).mtimeMs < 60_000; // just created, PID not written yet
    try { if (pid > 0) { process.kill(pid, 0); zije = true; } } catch { /* gone */ }
    if (zije) { console.log(`zaznam index už beží (pid ${pid || "?"})`); return; }
    writeFileSync(zamok, String(process.pid));
  }
  try { await indexuj(ls.out); } finally { rmSync(zamok, { force: true }); }
}

async function indexuj(zoznamDni: string) {
  const d = db();
  const prichod = join(INDEX, "prichod");
  rmSync(prichod, { recursive: true, force: true });
  mkdirSync(prichod, { recursive: true });

  // Events: a day whose file grew is read again whole (a few MB at most).
  const zmenene = zoznamDni.trim().split("\n").filter(Boolean).map((r) => r.split(" ")).filter(([dir, size]) => {
    const row = d.query("SELECT velkost FROM dni WHERE den = ?").get(dir!.slice(2)) as { velkost: number } | null;
    return row?.velkost !== Number(size);
  }).map(([dir, size]) => ({ den: dir!.slice(2), size: Number(size) }));
  for (const z of zmenene) {
    const r = run(["rsync", "-a", `x270:.local/share/zaznam/${z.den}/udalosti.jsonl`, join(prichod, `${z.den}.jsonl`)], 120_000);
    if (!r.ok) continue;
    const riadky = readFileSync(join(prichod, `${z.den}.jsonl`), "utf8").split("\n").filter(Boolean);
    const ins = d.prepare("INSERT INTO udalosti VALUES (?, ?, ?, ?)");
    const nove: { subor: string; t: number; trieda: string; titul: string }[] = [];
    d.transaction(() => {
      d.run("DELETE FROM udalosti WHERE den = ?", [z.den]);
      for (const l of riadky) {
        try {
          const u = JSON.parse(l) as { t: number; e: string; d: unknown };
          ins.run(z.den, u.t, u.e, typeof u.d === "string" ? u.d : JSON.stringify(u.d));
          if (u.e === "snimka") {
            const s = u.d as { subor: string; trieda: string; titul: string };
            nove.push({ subor: s.subor, t: u.t, trieda: s.trieda, titul: s.titul });
          }
        } catch { /* a line cut off by a crash */ }
      }
    })();
    // Screenshots not yet in the index: fetched, read in parallel, kept only as text here.
    const mame = new Set((d.query("SELECT cesta FROM snimky WHERE cesta LIKE ?").all(`${z.den}/%`) as { cesta: string }[]).map((r) => r.cesta));
    const chyba = nove.filter((n) => !mame.has(`${z.den}/${n.subor}`));
    if (chyba.length) {
      const zoznam = join(prichod, `${z.den}.zoznam`);
      writeFileSync(zoznam, chyba.map((n) => n.subor).join("\n"));
      mkdirSync(join(prichod, z.den), { recursive: true });
      // --ignore-missing-args: screenshots x270 already removed for space are skipped, not retried forever.
      const stiahnute = run(["rsync", "-a", "--ignore-missing-args", `--files-from=${zoznam}`, `x270:.local/share/zaznam/${z.den}/snimky/`, join(prichod, z.den)], 1_800_000);
      const vlakna = Math.max(1, Math.floor(navigator.hardwareConcurrency / 2));
      const insS = d.prepare("INSERT INTO snimky VALUES (?, ?, ?, ?, ?)");
      for (let i = 0; i < chyba.length; i += vlakna) {
        const davka = chyba.slice(i, i + vlakna).filter((n) => existsSync(join(prichod, z.den, n.subor)));
        const texty = await Promise.all(davka.map(async (n) => {
          const p = Bun.spawn(["tesseract", join(prichod, z.den, n.subor), "-", "-l", "slk+eng"],
            { stdout: "pipe", stderr: "ignore", env: { ...process.env, OMP_THREAD_LIMIT: "1" } });
          return (await new Response(p.stdout).text()).replace(/\s+/g, " ").trim();
        }));
        d.transaction(() => davka.forEach((n, j) => insS.run(`${z.den}/${n.subor}`, n.t, n.trieda, n.titul, texty[j]!)))();
      }
      console.log(`${z.den}: ${chyba.length} nových snímok`);
      if (!stiahnute.ok) continue; // the day is read again next hour, for the screenshots that did not come
    }
    d.run("INSERT OR REPLACE INTO dni VALUES (?, ?)", [z.den, z.size]);
  }
  rmSync(prichod, { recursive: true, force: true });
}

function hladaj(text: string[]) {
  tam(ASUS, "asus", ["hladaj", ...text]);
  if (!text.length) { console.error("zaznam hladaj <text>"); process.exit(2); }
  const q = text.map((w) => `"${w.replace(/"/g, '""')}"`).join(" ");
  const rows = db().query(`SELECT cesta, t, trieda, titul, snippet(snimky, 4, '[', ']', '…', 12) AS ukazka
    FROM snimky WHERE snimky MATCH ? ORDER BY t DESC LIMIT 30`).all(q) as { cesta: string; t: number; trieda: string; titul: string; ukazka: string }[];
  for (const r of rows) console.log(`${new Date(r.t).toLocaleString("sk")}\t${r.trieda}\t${r.titul}\n  x270:~/.local/share/zaznam/${r.cesta.replace("/", "/snimky/")}\n  ${r.ukazka}`);
  if (!rows.length) console.log("nič");
}

function denPrehlad(datum = den()) {
  tam(ASUS, "asus", ["den", datum]);
  const rows = db().query("SELECT t, e, d FROM udalosti WHERE den = ? AND e IN ('activewindow','pauza','pokracovanie','start') ORDER BY t").all(datum) as { t: number; e: string; d: string }[];
  if (!rows.length) { console.log(`${datum}: v indexe nič (index beží každú hodinu, keď je x270 hore)`); return; }
  // An interval lasts until the next focus change, at most 5 minutes (longer is a break or a sleeping laptop).
  const appky = new Map<string, number>(), okna = new Map<string, number>();
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]!;
    if (r.e !== "activewindow") continue;
    const dlzka = Math.min((rows[i + 1]?.t ?? r.t) - r.t, 300_000);
    const [trieda = "", ...titul] = r.d.split(",");
    appky.set(trieda || "(plocha)", (appky.get(trieda || "(plocha)") ?? 0) + dlzka);
    const k = `${trieda}\t${titul.join(",")}`;
    okna.set(k, (okna.get(k) ?? 0) + dlzka);
  }
  const min = (ms: number) => `${Math.round(ms / 60_000)} min`;
  console.log(`${datum}, appky:`);
  for (const [a, ms] of [...appky].sort((x, y) => y[1] - x[1]).slice(0, 15)) console.log(`  ${min(ms).padStart(7)}  ${a}`);
  console.log("okná:");
  for (const [k, ms] of [...okna].sort((x, y) => y[1] - x[1]).slice(0, 25)) console.log(`  ${min(ms).padStart(7)}  ${k.replace("\t", " – ")}`);
}

// ----------------------------------------------------------------

const [cmd, ...args] = process.argv.slice(2);
switch (cmd) {
  case "nahravaj": await nahravaj(); break;
  case "zapni": prepni(true, args[0]); break;
  case "vypni": prepni(false, args[0]); break;
  case "stav": stav(); break;
  case "pauza": pauza(args[0]); break;
  case "pokracuj": pokracuj(); break;
  case "index": await index(); break;
  case "hladaj": hladaj(args); break;
  case "den": denPrehlad(args[0]); break;
  default:
    console.error("zaznam zapni | vypni | stav | pauza [minúty] | pokracuj | hladaj <text> | den [YYYY-MM-DD] | nahravaj | index");
    process.exit(2);
}
