#!/usr/bin/env bun
// upratovac: empties the folders of T3 threads (~/.t3/scratch/<thread>) nobody worked in for 3 days (Karchi, 2026-12-31).
// The conversation stays in T3; worktrees and old tool calls are T3's own cleanup (Settings, storageCleanup).
//
//   upratovac          shows what the next run empties and what stays and why; deletes nothing
//   upratovac zmaz     the daily run (upratovac.timer on asus, x270, dell, e540)
//
// A folder is emptied only when all of this holds: it has a thread, no thread in it had a message, run or changed file
// for 3 days, none is snoozed, pinned or working, and the whole machine was backed up to Google Drive (zaloha-stroja)
// in the last 2 days, so after the last change. It stays for a long-term reason: a service, command, link, container,
// scheduled task, mount or running process uses it, or it holds a file named .nechaj.
// The empty folder stays with a note how to get the files back, so the thread can go on in it.
// Results: ~/.local/state/upratovac/posledny.txt. Off: systemctl --user disable --now upratovac.timer.
import { Database } from "bun:sqlite";
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const DNI = 3;
const DEN = 86_400_000;
const ZALOHA_DNI = 2;
const POZNAMKA = "SUBORY-VYMAZANE.md";
const HOME = process.env.UPRATOVAC_HOME ?? homedir();
const ZALOHA = process.env.UPRATOVAC_ZALOHA ?? "/var/lib/zaloha-stroja/posledna";
const SCRATCH = join(HOME, ".t3/scratch");
const STAV = join(HOME, ".local/state/upratovac");
const MENO = /\.t3\/scratch\/([A-Za-z0-9._-]+)/g;

type Vlakno = { titul: string; zmena: number; snoozed: number; pripnute: boolean; pracuje: boolean };
type Priecinok = { meno: string; b: number; dovod: string | null };

const cas = (x: unknown) => (typeof x === "string" && Date.parse(x)) || 0;
const mena = (text: string) => [...text.matchAll(MENO)].map((m) => m[1]!);
/** As the user; what a container left behind as another user, with sudo where it needs no password. */
function prikaz(...a: string[]): string {
  const o = { encoding: "utf8", maxBuffer: 1 << 30 } as const;
  let r = spawnSync(a[0]!, a.slice(1), o);
  if (r.status !== 0) { const s = spawnSync("sudo", ["-n", ...a], o); if (s.status === 0) r = s; }
  if (r.error || r.status !== 0) throw new Error((r.error?.message ?? r.stderr).trim().split("\n")[0]!.slice(0, 200));
  return r.stdout;
}
const vystup = (...a: string[]) => spawnSync(a[0]!, a.slice(1), { encoding: "utf8", maxBuffer: 64 << 20 }).stdout ?? "";

/** Every thread by the scratch folder it works in. Throws when T3's database cannot be read: then nothing is deleted. */
function vlakna(): Map<string, Vlakno[]> {
  const db = new Database(join(HOME, ".t3/userdata/statev2.sqlite"), { readonly: true });
  db.exec("pragma busy_timeout = 15000");
  const out = new Map<string, Vlakno[]>();
  const q = db.query(`select t.title, t.updated_at u, t.payload_json p, w.workspace_root r,
      (select max(max(requested_at, coalesce(completed_at, ''))) from orchestration_v2_projection_runs where thread_id = t.thread_id) b,
      (select count(*) from orchestration_v2_projection_runs where thread_id = t.thread_id
        and status not in ('completed', 'cancelled', 'failed', 'interrupted', 'rolled_back')) n,
      (select count(*) from scheduled_tasks where thread_id = t.thread_id and enabled = 1) s
    from orchestration_v2_projection_threads t left join projection_projects w on w.project_id = t.project_id`);
  for (const t of q.all() as { title: string; u: string; p: string; r: string | null; b: string | null; n: number; s: number }[]) {
    const d = JSON.parse(t.p);
    for (const m of new Set(mena(`${d.worktreePath ?? ""}\n${t.r ?? ""}`))) {
      const v = { titul: t.title, zmena: Math.max(cas(t.u), cas(t.b)), snoozed: cas(d.snoozedUntil), pripnute: !!d.pinnedAt, pracuje: t.n + t.s > 0 };
      out.set(m, [...(out.get(m) ?? []), v]);
    }
  }
  db.close();
  return out;
}

/** Folders something outside the thread uses, with what uses them. */
function pouzivane(): Map<string, string> {
  const out = new Map<string, string>();
  const pridaj = (text: string, kto: string) => { for (const m of mena(text)) if (!out.has(m)) out.set(m, kto); };
  const miesta = [".config/systemd/user", ".config/autostart", ".config/hypr", ".local/bin", ".local/share/applications", ".local/state/sleduj",
    ".config/sleduj", ".bashrc", ".profile", ".claude/settings.json"].map((m) => join(HOME, m)).filter(existsSync);
  pridaj(vystup("grep", "-rIhoE", String.raw`\.t3/scratch/[A-Za-z0-9._-]+`, ...miesta, "/etc/systemd/system"), "služba alebo príkaz");
  pridaj(vystup("find", join(HOME, ".local"), join(HOME, ".config"), join(HOME, ".claude"), join(HOME, "projects"), "-maxdepth", "4", "-type", "l", "-printf", "%l\n"), "odkaz");
  // A worktree elsewhere whose repository is in the folder.
  pridaj(vystup("find", join(HOME, ".t3/worktrees"), "-maxdepth", "3", "-name", ".git", "-type", "f", "-exec", "cat", "{}", "+"), "pracovná kópia");
  pridaj(vystup("crontab", "-l"), "cron");
  pridaj(vystup("cat", "/proc/mounts"), "pripojený disk");
  const kontajnery = vystup("docker", "ps", "-aq").split("\n").filter(Boolean);
  if (kontajnery.length) pridaj(vystup("docker", "inspect", "-f", "{{json .Mounts}} {{json .Config.Labels}}", ...kontajnery), "kontajner");
  for (const p of readdirSync("/proc").filter((x) => /^\d+$/.test(x) && +x !== process.pid)) {
    try {
      pridaj(`${readlinkSync(`/proc/${p}/cwd`)}\n${readFileSync(`/proc/${p}/cmdline`, "utf8").replaceAll("\0", "\n")}`, "bežiaci proces");
    } catch {} // another user's, or gone meanwhile
  }
  // What a used folder itself points to is used too.
  for (const nove = [...out.keys()]; nove.length; ) {
    const m = nove.pop()!;
    if (!existsSync(join(SCRATCH, m))) continue;
    for (const d of mena(vystup("grep", "-rIhoE", "--exclude-dir=node_modules", "--exclude-dir=.git", "--include=*.sh", "--include=*.ts", "--include=*.mts",
      "--include=*.js", "--include=*.py", "--include=*.service", "--include=*.env", String.raw`\.t3/scratch/[A-Za-z0-9._-]+`, join(SCRATCH, m)))) {
      if (!out.has(d)) { out.set(d, `používa ho ${m}`); nove.push(d); }
    }
  }
  return out;
}

/** Allocated bytes and the last change (also of a file unpacked with an old date: ctime). */
function zmeraj(p: string): { b: number; zmena: number } {
  const out = { b: 0, zmena: 0 };
  for (const l of prikaz("find", p, "-mindepth", "1", "-printf", "%y %b %T@ %C@\\n").split("\n")) {
    if (!l) continue;
    const [typ, bloky, m, c] = l.split(" ");
    out.b += +bloky! * 512;
    if (typ !== "d") out.zmena = Math.max(out.zmena, +m! * 1000, +c! * 1000);
  }
  return out;
}

/** Why the folder stays, or null when it may be emptied. */
export function dovod(t: number, vl: Vlakno[] | undefined, zmena: number, kto: string | undefined, nechaj: boolean, zaloha: number): string | null {
  if (!vl?.length) return "nemá vlákno";
  if (nechaj) return ".nechaj";
  if (kto) return kto;
  if (vl.some((v) => v.snoozed > t)) return "snoozed";
  if (vl.some((v) => v.pripnute)) return "pripnuté";
  if (vl.some((v) => v.pracuje)) return "pracuje alebo má naplánovanú úlohu";
  if (Math.max(zmena, ...vl.map((v) => v.zmena)) > t - DNI * DEN) return `pracovalo sa v ňom za posledné ${DNI} dni`;
  if (zaloha < t - ZALOHA_DNI * DEN) return "stroj nemá čerstvú zálohu";
  return null;
}

function poznamka(p: string, b: number) {
  const den = new Date().toISOString().slice(0, 10);
  writeFileSync(join(p, POZNAMKA), `# Súbory tohto vlákna sú vymazané (${den}, ${(b / 2 ** 20).toFixed(0)} MB)

Vymazal ich \`upratovac\`: ${DNI} dni sa vo vlákne nepracovalo. Konverzácia ostala v T3. Súbory sú v zálohe stroja na Google Disku
(7 denných, 5 týždenných a 12 mesačných kópií). Vráť ich z kópie spred ${den}:

    sudo zaloha-stroja restic snapshots --tag stroj
    sudo zaloha-stroja restic restore <id> --target /var/tmp/obnova --include '/run/zaloha-koren${realpathSync(p)}'

Čo má ostať natrvalo, patrí do projektu alebo repa. Priečinok, ktorý má ostať tu, chráni prázdny súbor \`.nechaj\`.
`);
}

function beh(maz: boolean): number {
  const t = Date.now();
  const zaloha = existsSync(ZALOHA) ? statSync(ZALOHA).mtimeMs : 0;
  const vl = vlakna(), kto = pouzivane();
  const von: Priecinok[] = [], ostava: Priecinok[] = [], chyby: string[] = [];
  for (const meno of readdirSync(SCRATCH)) {
    const p = join(SCRATCH, meno);
    if (!lstatSync(p).isDirectory()) continue;
    try {
      const obsah = readdirSync(p);
      if (!obsah.length || (obsah.length === 1 && obsah[0] === POZNAMKA)) continue;
      const z = zmeraj(p);
      const d = dovod(t, vl.get(meno), z.zmena, kto.get(meno), existsSync(join(p, ".nechaj")), zaloha);
      if (d) { ostava.push({ meno, b: z.b, dovod: d }); continue; }
      if (maz) {
        // Someone may have come back while the other folders were measured.
        if (dovod(t, vlakna().get(meno), z.zmena, undefined, false, zaloha)) continue;
        const deti = obsah.map((x) => join(p, x));
        spawnSync("chmod", ["-R", "u+rwX", "--", ...deti.filter((x) => !lstatSync(x).isSymbolicLink())]); // read-only caches
        prikaz("rm", "-rf", "--one-file-system", "--", ...deti);
        poznamka(p, z.b);
      }
      von.push({ meno, b: z.b, dovod: null });
    } catch (e) {
      chyby.push(`${meno}: ${(e as Error).message}`);
    }
  }
  const g = (x: Priecinok[]) => `${(x.reduce((s, y) => s + y.b, 0) / 2 ** 30).toFixed(2)} G`;
  const riadky = (x: Priecinok[]) => x.sort((a, b) => b.b - a.b).map((y) => `  ${(y.b / 2 ** 20).toFixed(0).padStart(6)} M  ${y.meno}${y.dovod ? `  (${y.dovod})` : ""}`);
  const text = [`${new Date().toISOString()} ${maz ? "vyprázdnené" : "vyprázdnilo by sa"}: ${von.length} priečinkov, ${g(von)}`, ...riadky(von),
    `ostáva: ${ostava.length} priečinkov, ${g(ostava)}`, ...riadky(ostava), ...chyby.map((c) => `CHYBA ${c}`)].join("\n") + "\n";
  process.stdout.write(text);
  if (maz) { mkdirSync(STAV, { recursive: true }); writeFileSync(join(STAV, "posledny.txt"), text); }
  return chyby.length ? 1 : 0;
}

if (import.meta.main) {
  const co = process.argv[2] ?? "";
  if (co !== "" && co !== "zmaz") { process.stderr.write("usage: upratovac [zmaz]\n"); process.exit(2); }
  process.exit(beh(co === "zmaz"));
}
