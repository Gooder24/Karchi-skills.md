#!/usr/bin/env bun
// disk-strazca: how much room is left on the root disk and where it goes. It only reports; it never deletes or moves.
//
//   disk-strazca          the daily run (disk-strazca.timer on asus): measures / and the folders in MIESTA, writes
//                         ~/.local/state/disk-strazca/ (posledny.json, posledny.txt, historia.tsv) and on WARN or FAIL
//                         one line in ~/inbox/inbox.md, never a second one while the first is open,
//                         and one message to Karchi in Weft (the Hermes chat; x270 shows only Weft's notifications),
//                         again only when the state gets worse (ok → WARN → FAIL) or after it was ok again
//                         It also looks at the home of each machine in STROJE (on T3 OS its own volume, where e540 reached
//                         98 % unseen on 2026-12-31) and writes to Weft the same way, by the percent limits alone.
//   disk-strazca riadok   the line "disk" for karchi-doctor: / right now, and on WARN or FAIL where the space went at
//                         the last daily run
//
// Sizes are allocated blocks (statfs, du -k), never apparent sizes: a sparse image that looks like 298 G and takes
// 806 MB counts as 806 MB. The thresholds are PRAHY below.
//
// For tests and trials (all optional):
//   DISK_STRAZCA_DF="<size> <used> <available>"  in KiB, like the columns of df -k: replaces the measurement of /
//   DISK_STRAZCA_KOREN=<path>                     measure the filesystem of <path> instead of /
//   DISK_STRAZCA_MIESTA=<dir>:<dir>               folders whose entries are measured (default: MIESTA)
//   DISK_STRAZCA_STAV=<dir>                       where results go (default ~/.local/state/disk-strazca)
//   DISK_STRAZCA_INBOX=<file>                     the inbox; empty: no inbox line
//   DISK_STRAZCA_WEFT=<dir>                       hermes.access_token and hermes.room_id of the Weft message (default
//                                                 ~/matrix-spike/homeserver; empty or missing files: no message)
//   DISK_STRAZCA_STROJE="<machine> <size> <used> <available>;…"  homes in KiB instead of asking the machines; empty: none
//   DISK_STRAZCA_WEFT_URL=<url>                   the homeserver (default http://127.0.0.1:8008)
// Off: systemctl --user disable --now disk-strazca.timer.
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, statfsSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir, hostname } from "node:os";
import { join } from "node:path";

/** WARN below 20 G free or above 90 % used, FAIL below 5 G free or above 95 % used. G = GiB, as in df -h. */
export const PRAHY = {
  FAIL: { volneG: 5, obsadenePct: 95 },
  WARN: { volneG: 20, obsadenePct: 90 },
} as const;

const HOME = homedir();
const env = process.env;
const STAV = env.DISK_STRAZCA_STAV ?? join(HOME, ".local/state/disk-strazca");
const INBOX = env.DISK_STRAZCA_INBOX ?? join(HOME, "inbox/inbox.md");
const KOREN = env.DISK_STRAZCA_KOREN ?? "/";
const WEFT = env.DISK_STRAZCA_WEFT ?? join(HOME, "matrix-spike/homeserver");
const WEFT_URL = env.DISK_STRAZCA_WEFT_URL ?? "http://127.0.0.1:8008";
/** Folders whose entries the daily run measures; ~/.t3/scratch first, so ~/.t3 reuses its sum. Never the whole home.
 * /tmp too: agents' verifier copies piled up 73 G there and filled asus on 2026-12-07 unseen. */
const MIESTA = env.DISK_STRAZCA_MIESTA?.split(":").filter(Boolean) ??
  [...[".t3/scratch", ".t3", ".cache", ".local/share"].map((m) => join(HOME, m)), "/tmp"];
/** ssh names of the machines whose home is checked; one that sleeps is left out that day. */
const STROJE = ["asus", "x270", "dell", "e540"];
/** Entries smaller than this are left out of the report. */
const MIN_POLOZKA_B = 2 ** 30;
/** A folder entry untouched this long counts as old (its mtime; only reported, never acted on). */
const STARY_DNI = 14;
/** The doctor warns when the last daily run is older than this. */
const ZASTARANY_H = 48;
const JOB = "disk-strazca";
const TIMER = join(HOME, ".config/systemd/user/disk-strazca.timer");

export type Stav = "ok" | "WARN" | "FAIL";
export type Koren = { cesta: string; celkomB: number; obsadeneB: number; volneB: number; obsadenePct: number; stav: Stav };
export type Polozka = { cesta: string; b: number; vekDni: number };
export type Miesto = { cesta: string; spoluB: number; vsetkych: number; starych: number; starychB: number; polozky: Polozka[] };
export type Vysledok = { cas: string; stroj: string; koren: Koren; miesta: Miesto[]; trvanieS: number };

const G = 2 ** 30;
export const gb = (b: number) => {
  const g = b / G;
  return `${g < 100 ? g.toFixed(1) : Math.round(g)} G`;
};
const pct = (p: number) => `${p < 10 ? p.toFixed(1) : Math.round(p)} %`;
const kratko = (p: string) => (p.startsWith(HOME + "/") ? "~" + p.slice(HOME.length) : p);
/** For the inbox's 300 characters: ~/.t3/scratch/2026-11-15-https-github-com-martasskv5-atlas-a9115650 → ~/.t3/scratch/…atlas-a9115650 */
const meno = (p: string) => {
  const k = kratko(p);
  const i = k.lastIndexOf("/");
  return k.length - i > 31 ? `${k.slice(0, i + 1)}…${k.slice(-14)}` : k;
};
/** 2026-12-07 14:41 in the machine's own time zone. */
const miestny = (iso: string) => {
  const d = new Date(iso);
  const n = (x: number) => String(x).padStart(2, "0");
  return `${d.getFullYear()}-${n(d.getMonth() + 1)}-${n(d.getDate())} ${n(d.getHours())}:${n(d.getMinutes())}`;
};

export function stav(volneB: number, obsadenePct: number): Stav {
  const pod = (p: { volneG: number; obsadenePct: number }) => volneB < p.volneG * G || obsadenePct > p.obsadenePct;
  return pod(PRAHY.FAIL) ? "FAIL" : pod(PRAHY.WARN) ? "WARN" : "ok";
}

/** / (or KOREN) from statfs: used and free as df counts them; free is what a user may still write. */
export function zmerajKoren(): Koren {
  let celkomB: number, obsadeneB: number, volneB: number;
  const fake = env.DISK_STRAZCA_DF?.trim();
  if (fake !== undefined) {
    const n = fake.split(/\s+/).map(Number);
    if (n.length !== 3 || n.some((x) => !Number.isFinite(x) || x < 0)) {
      throw new Error(`DISK_STRAZCA_DF="${fake}": expected "<size> <used> <available>" in KiB`);
    }
    [celkomB, obsadeneB, volneB] = n.map((k) => k * 1024);
  } else {
    const s = statfsSync(KOREN);
    celkomB = s.blocks * s.bsize;
    obsadeneB = (s.blocks - s.bfree) * s.bsize;
    volneB = s.bavail * s.bsize;
  }
  const obsadenePct = obsadeneB + volneB > 0 ? (obsadeneB / (obsadeneB + volneB)) * 100 : 100;
  return { cesta: KOREN, celkomB, obsadeneB, volneB, obsadenePct, stav: stav(volneB, obsadenePct) };
}

/** Allocated size of each path, one du for all of them; a path du cannot read fully still counts what it read.
 *  No -x: btrfs subvolumes (containers, sandboxes) have a device of their own but are on the same disk. */
export function du(cesty: string[]): Map<string, number> {
  const out = new Map<string, number>();
  if (!cesty.length) return out;
  const r = spawnSync("du", ["-sk", "--null", "--", ...cesty], { encoding: "utf8", maxBuffer: 64 << 20 });
  for (const zaznam of (r.stdout ?? "").split("\0")) {
    const tab = zaznam.indexOf("\t");
    if (tab > 0) out.set(zaznam.slice(tab + 1), Number(zaznam.slice(0, tab)) * 1024);
  }
  return out;
}

/** Every entry of one folder; an entry that is itself a folder of MIESTA already measured reuses that sum. */
function zmerajMiesto(cesta: string, hotove: Map<string, Miesto>): Miesto | null {
  let mena: string[];
  try {
    mena = readdirSync(cesta);
  } catch {
    return null;
  }
  const deti = mena.map((m) => join(cesta, m));
  const velkosti = du(deti.filter((d) => !hotove.has(d)));
  for (const d of deti) {
    const m = hotove.get(d);
    if (m) velkosti.set(d, m.spoluB);
  }
  const teraz = Date.now();
  const vek = (p: string) => {
    try {
      return Math.floor((teraz - statSync(p).mtimeMs) / 86_400_000);
    } catch {
      return 0;
    }
  };
  const vsetky: Polozka[] = [...velkosti].map(([p, b]) => ({ cesta: p, b, vekDni: vek(p) }));
  const stare = vsetky.filter((p) => p.vekDni > STARY_DNI);
  return {
    cesta,
    spoluB: vsetky.reduce((s, p) => s + p.b, 0),
    vsetkych: vsetky.length,
    starych: stare.length,
    starychB: stare.reduce((s, p) => s + p.b, 0),
    polozky: vsetky.filter((p) => p.b >= MIN_POLOZKA_B).sort((a, b) => b.b - a.b),
  };
}

/** The biggest entries across all folders, without counting a folder of MIESTA and its own entries twice. */
export function najvacsie(v: Vysledok, n: number): Polozka[] {
  const korene = new Set(v.miesta.map((m) => m.cesta));
  return v.miesta
    .flatMap((m) => m.polozky)
    .filter((p) => !korene.has(p.cesta))
    .sort((a, b) => b.b - a.b)
    .slice(0, n);
}

export function riadokKorena(k: Koren): string {
  const volnePct = 100 - k.obsadenePct;
  const w = PRAHY.WARN, f = PRAHY.FAIL;
  return `${k.stav.padEnd(6)}disk ${k.cesta}: ${gb(k.volneB)} free (${pct(volnePct)}) of ${gb(k.celkomB)}` +
    (k.stav === "ok" ? "" : `; WARN below ${w.volneG} G or ${100 - w.obsadenePct} %, FAIL below ${f.volneG} G or ${100 - f.obsadenePct} %`);
}

function text(v: Vysledok): string {
  const r = [`${miestny(v.cas)} ${v.stroj}`, riadokKorena(v.koren), "", "Where the space goes (allocated blocks, entries of 1 G and more):"];
  for (const m of v.miesta) {
    r.push(`${kratko(m.cesta)}: ${gb(m.spoluB)} in ${m.vsetkych} entries, ${m.starych} untouched for over ${STARY_DNI} days (${gb(m.starychB)})`);
    for (const p of m.polozky) r.push(`  ${gb(p.b).padStart(7)}  ${kratko(p.cesta)}  (${p.vekDni} d)`);
  }
  r.push("", `Measured in ${v.trvanieS} s. disk-strazca only reports; it deletes nothing.`);
  return r.join("\n") + "\n";
}

/** One open inbox line per job: P1 on FAIL, P2 on WARN; nothing when one is open already. */
function doInboxu(v: Vysledok): string | null {
  if (!INBOX || !existsSync(INBOX)) return null;
  // agents edit the inbox too and nothing locks it: write only when it did not change meanwhile.
  for (let pokus = 0; pokus < 5; pokus++) {
    const pred = readFileSync(INBOX, "utf8");
    const nove = upravInbox(pred, v);
    if (!nove) return null;
    const tmp = `${INBOX}.${JOB}.${process.pid}.tmp`;
    writeFileSync(tmp, nove.text);
    if (readFileSync(INBOX, "utf8") !== pred) {
      rmTmp(tmp);
      continue;
    }
    renameSync(tmp, INBOX);
    return nove.riadok;
  }
  return null;
}

function rmTmp(tmp: string) {
  try {
    unlinkSync(tmp);
  } catch {}
}

/** The inbox with this run's line, or null when nothing changes: one open line per job. */
export function upravInbox(text: string, v: Vysledok): { text: string; riadok: string } | null {
  const riadky = text.split("\n");
  const znacka = `úloha „${JOB}“`;
  const sekcia = v.koren.stav === "FAIL" ? "## P1 teraz" : "## P2 ďalej";
  const otvoreny = riadky.findIndex((r) => r.startsWith("- [ ]") && r.includes(znacka));
  if (otvoreny >= 0) {
    // Already there: only a WARN line under P2 moves up to P1 when the disk reaches FAIL.
    const p1 = riadky.indexOf("## P1 teraz");
    const p2 = riadky.indexOf("## P2 ďalej");
    if (v.koren.stav !== "FAIL" || p1 < 0 || p2 < 0 || otvoreny < p2) return null;
    riadky.splice(otvoreny, 1);
  }
  const k = v.koren;
  const kde = najvacsie(v, 3).map((p) => `${meno(p.cesta)} ${gb(p.b)}`).join(", ");
  const den = miestny(v.cas).slice(0, 10);
  let riadok = `- [ ] ${den} · ${v.stroj.split("-")[0]}: na disku ${k.cesta} ostáva ${gb(k.volneB)} (${pct(100 - k.obsadenePct)}), uvoľni miesto; ` +
    `${kde ? `najviac ${kde} ` : ""}(prehľad ~/.local/state/disk-strazca/posledny.txt) · ${znacka}`;
  if (riadok.length > 300) riadok = riadok.replace(`najviac ${kde} `, "");
  const i = riadky.indexOf(sekcia);
  if (i < 0) return null;
  riadky.splice(i + 1, 0, riadok);
  return { text: riadky.join("\n"), riadok };
}

/** The Weft message: once per state that got worse, so a disk that stays full does not write every day. The state
 *  it was sent for is kept in weft-stav; a failed send (homeserver down, often because the disk is full) is retried
 *  by the next run. */
async function doWeftu(v: Vysledok): Promise<string | null> {
  const subor = join(STAV, "weft-stav");
  const bol = existsSync(subor) ? readFileSync(subor, "utf8").trim() : "ok";
  const k = v.koren;
  if (k.stav === "ok") {
    if (bol !== "ok") writeFileSync(subor, "ok\n");
    return null;
  }
  if (bol === k.stav || (bol === "FAIL" && k.stav === "WARN") || !WEFT) return null;
  const token = join(WEFT, "hermes.access_token");
  const room = join(WEFT, "hermes.room_id");
  if (!existsSync(token) || !existsSync(room)) return null;
  const kde = najvacsie(v, 3).map((p) => `${kratko(p.cesta)} ${gb(p.b)}`).join(", ");
  // A trial with made-up numbers says so, so nobody frees space because of it.
  const sprava = `${env.DISK_STRAZCA_DF ? "Skúška, čísla sú vymyslené. " : ""}${k.stav === "FAIL" ? "Disk je skoro plný" : "Na disku ubúda miesta"}: ${v.stroj.split("-")[0]} má na ${k.cesta} voľných ` +
    `${gb(k.volneB)} (${pct(100 - k.obsadenePct)}).${kde ? ` Najviac zaberá ${kde}.` : ""} Prehľad je v ~/.local/state/disk-strazca/posledny.txt; ` +
    `nič sa nemaže samo.`;
  if (!(await posli(sprava))) return null;
  writeFileSync(subor, `${k.stav}\n`);
  return sprava;
}

async function posli(sprava: string): Promise<boolean> {
  const txn = `disk-strazca-${Date.now()}`;
  const token = join(WEFT, "hermes.access_token");
  const room = join(WEFT, "hermes.room_id");
  if (!WEFT || !existsSync(token) || !existsSync(room)) return false;
  const url = `${WEFT_URL}/_matrix/client/v3/rooms/${encodeURIComponent(readFileSync(room, "utf8").trim())}/send/m.room.message/${txn}`;
  try {
    const r = await fetch(url, {
      method: "PUT",
      headers: { authorization: `Bearer ${readFileSync(token, "utf8").trim()}`, "content-type": "application/json" },
      body: JSON.stringify({ msgtype: "m.text", body: sprava }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
  } catch (e) {
    process.stderr.write(`disk-strazca: the Weft message did not go out (${(e as Error).message}); the next run tries again\n`);
    return false;
  }
  return true;
}

/** The homes of all machines: one message when one got worse; the last state of each is in stroje-stav.json. */
async function domovy(): Promise<string> {
  const fake = env.DISK_STRAZCA_STROJE;
  const DF = 'df -kP "$HOME" | tail -1';
  const riadky = fake !== undefined ? fake.split(";") : await Promise.all(STROJE.map(async (s) => {
    const p = Bun.spawn(s === "asus" ? ["sh", "-c", DF] : ["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=15", s, DF], { stdout: "pipe", stderr: "ignore" });
    return `${s} ${(await new Response(p.stdout).text()).trim().split(/\s+/).slice(1, 4).join(" ")}`;
  }));
  const subor = join(STAV, "stroje-stav.json");
  const bol: Record<string, Stav> = existsSync(subor) ? JSON.parse(readFileSync(subor, "utf8")) : {};
  const vaha = { ok: 0, WARN: 1, FAIL: 2 };
  const nove = { ...bol }, horsie: string[] = [], out: string[] = [];
  for (const r of riadky) {
    const [s, ...c] = r.trim().split(/\s+/);
    const [celkom, obsadene, volne] = c.map(Number);
    if (!s || c.length !== 3 || ![celkom, obsadene, volne].every((x) => Number.isFinite(x))) { if (s) out.push(`      home on ${s}: not reachable`); continue; }
    const obsadenePct = (obsadene! / (obsadene! + volne!)) * 100;
    // Percent only: 20 G free is a lot on e540's 52 G.
    const st: Stav = obsadenePct > PRAHY.FAIL.obsadenePct ? "FAIL" : obsadenePct > PRAHY.WARN.obsadenePct ? "WARN" : "ok";
    out.push(`${st.padEnd(6)}home on ${s}: ${gb(volne! * 1024)} free (${pct(100 - obsadenePct)}) of ${gb(celkom! * 1024)}`);
    if (vaha[st] > vaha[bol[s] ?? "ok"]) horsie.push(`${s} má voľných ${gb(volne! * 1024)} (${pct(100 - obsadenePct)})`);
    if (st === "ok" || vaha[st] > vaha[bol[s] ?? "ok"]) nove[s] = st;
  }
  const sprava = `${fake !== undefined ? "Skúška, čísla sú vymyslené. " : ""}Dochádza miesto na disku: ${horsie.join(", ")}.`;
  // Not sent: the old state stays and the next run tries again.
  const poslane = !horsie.length || await posli(sprava);
  if (poslane) writeFileSync(subor, JSON.stringify(nove));
  return [...out, ...(horsie.length ? [`Weft: ${poslane ? sprava : "the message did not go out"}`] : [])].join("\n") + "\n";
}

async function behDenny() {
  const zaciatok = Date.now();
  const koren = zmerajKoren();
  const hotove = new Map<string, Miesto>();
  for (const cesta of MIESTA) {
    const m = zmerajMiesto(cesta, hotove);
    if (m) hotove.set(cesta, m);
  }
  const v: Vysledok = {
    cas: new Date().toISOString(),
    stroj: hostname(),
    koren,
    miesta: [...hotove.values()],
    trvanieS: Math.round((Date.now() - zaciatok) / 1000),
  };
  mkdirSync(STAV, { recursive: true });
  const tmp = join(STAV, `posledny.json.${process.pid}.tmp`);
  writeFileSync(tmp, JSON.stringify(v, null, 1));
  renameSync(tmp, join(STAV, "posledny.json"));
  writeFileSync(join(STAV, "posledny.txt"), text(v));
  appendFileSync(join(STAV, "historia.tsv"), [v.cas, koren.stav, koren.volneB, koren.obsadenePct.toFixed(1)].join("\t") + "\n");
  const inbox = koren.stav === "ok" ? null : doInboxu(v);
  const weft = await doWeftu(v);
  process.stdout.write(text(v) + (inbox ? `Inbox: ${inbox}\n` : "") + (weft ? `Weft: ${weft}\n` : ""));
  process.stdout.write(await domovy());
}

/** The last daily result; "zly" when it exists but is not one (hand-edited, cut short, an older shape). */
function citajPosledny(): Vysledok | "ziadny" | "zly" {
  let text: string;
  try {
    text = readFileSync(join(STAV, "posledny.json"), "utf8");
  } catch {
    return "ziadny";
  }
  try {
    const v: unknown = JSON.parse(text);
    if (typeof v !== "object" || v === null) return "zly";
    const o = v as Partial<Vysledok>;
    const polozkaOk = (p: Partial<Polozka>) => typeof p?.cesta === "string" && typeof p?.b === "number";
    const ok = typeof o.cas === "string" && !Number.isNaN(Date.parse(o.cas)) && Array.isArray(o.miesta) &&
      o.miesta.every((m) => typeof m?.cesta === "string" && Array.isArray(m.polozky) && m.polozky.every(polozkaOk));
    return ok ? (o as Vysledok) : "zly";
  } catch {
    return "zly";
  }
}

/** For karchi-doctor: the line "disk" (live), detail lines indented by 8, and a WARN of its own when the daily run is stale. */
function behRiadok() {
  const k = zmerajKoren();
  const out = [riadokKorena(k)];
  const posledny = citajPosledny();
  const v = typeof posledny === "string" ? null : posledny;
  if (k.stav !== "ok" && v) {
    out.push(`        where it went at ${miestny(v.cas)} (nothing is deleted by itself; ~/.local/state/disk-strazca/posledny.txt):`);
    for (const p of najvacsie(v, 5)) out.push(`        ${gb(p.b).padStart(7)}  ${kratko(p.cesta)}`);
  }
  if (existsSync(TIMER) || env.DISK_STRAZCA_STAV) {
    if (posledny === "ziadny") out.push("WARN  the daily space report has not run yet: systemctl --user start disk-strazca.service");
    else if (!v) out.push(`WARN  the daily space report cannot be read: systemctl --user start disk-strazca.service writes ${kratko(join(STAV, "posledny.json"))} again`);
    else if (Date.now() - Date.parse(v.cas) > ZASTARANY_H * 3_600_000) {
      out.push(`WARN  the daily space report is from ${miestny(v.cas)}: systemctl --user status disk-strazca.timer`);
    }
  }
  process.stdout.write(out.join("\n") + "\n");
}

if (import.meta.main) {
  const prikaz = process.argv[2] ?? "";
  if (prikaz === "riadok") behRiadok();
  else if (prikaz === "") await behDenny();
  else {
    process.stderr.write("usage: disk-strazca            the daily run (measure, write ~/.local/state/disk-strazca)\n" +
      "       disk-strazca riadok     the line \"disk\" for karchi-doctor\n");
    process.exit(2);
  }
}
