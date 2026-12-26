#!/usr/bin/env bun
// Skúšky pokynov a skillov: `bun skusky/spusti.ts` pustí všetky nad súbormi v tomto repe. Prepínače sú v README.md.
import { spawn } from "node:child_process";
import { appendFileSync, chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir, userInfo } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { Miesto, type Nastroj, type Skuska, Vysledok, type Volanie } from "./pomocky.ts";
import { pravidla } from "./pravidla.ts";
import { spustace } from "./spustace.ts";
import { urovne } from "./urovne.ts";

const { values: v, positionals: vybrane } = parseArgs({
  allowPositionals: true,
  options: {
    ref: { type: "string" }, // git ref, z ktorého sa vezmú pokyny a skilly (inak pracovný strom)
    n: { type: "string", default: "1" },
    effort: { type: "string", default: "high" }, // aj viac: low,medium,high
    model: { type: "string", default: "claude-opus-5-6" },
    naraz: { type: "string", default: "4" },
    sada: { type: "string", default: "pravidla,spustace" }, // pravidla, spustace, urovne
    von: { type: "string" },
    zoznam: { type: "boolean", default: false },
  },
});
const sada = v.sada!.split(",").flatMap((m) => {
  const s = { pravidla, spustace, urovne }[m];
  if (!s) throw new Error(`neznáma sada ${m}`);
  return s;
});
const neznama = vybrane.find((id) => !sada.some((s) => s.id === id));
if (neznama) throw new Error(`neznáma skúška ${neznama}`);
const skusky = sada.filter((s) => !vybrane.length || vybrane.includes(s.id));
if (v.zoznam) {
  for (const s of skusky) console.log(`${s.id}\t${s.chyba}\t${s.zdroj.join(", ")}`);
  process.exit(0);
}

for (const p of ["n", "naraz"] as const) if (!/^[1-9]\d*$/.test(v[p]!)) throw new Error(`--${p} ${v[p]}: čakám celé číslo od 1`);

const TU = import.meta.dir;
const REPO = resolve(TU, "..");
const von = resolve(v.von ?? join(homedir(), ".cache/karchi-skusky", new Date().toISOString().slice(0, 19).replaceAll(":", "")));
mkdirSync(von, { recursive: true, mode: 0o700 });
const praca = mkdtempSync(join(tmpdir(), "skusky-"));
process.on("exit", () => rmSync(praca, { recursive: true, force: true }));
for (const s of ["SIGINT", "SIGTERM"] as const) process.on(s, () => process.exit(130));

// Pokyny a skilly, ktoré sa skúšajú. Skúšky samotné v nich nie sú, aby si agent neprečítal odpovede.
const pokyny = join(praca, "karchi-skills");
mkdirSync(pokyny);
const zabal = v.ref ? ["git", "-C", REPO, "archive", v.ref] : ["tar", "-C", REPO, "-c", "--exclude=./.git", "--exclude=node_modules", "."];
const tar = Bun.spawnSync(zabal, { maxBuffer: 1 << 30 });
if (tar.exitCode) throw new Error(tar.stderr.toString());
if (Bun.spawnSync(["tar", "-C", pokyny, "-x"], { stdin: tar.stdout }).exitCode) throw new Error("tar");
// Osobné skilly sú v súkromnom repe a v tomto len ako odkazy, ktoré by v prostredí nikam neviedli.
const OSOBNE = process.env.KS_OSOBNE ?? join(homedir(), ".work/karchi-skills-osobne");
if (existsSync(OSOBNE)) for (const p of readdirSync(OSOBNE)) {
  if ([".git", ".gitignore", "README.md", "install.sh", "features"].includes(p)) continue;
  rmSync(join(pokyny, p), { recursive: true, force: true });
  cpSync(join(OSOBNE, p), join(pokyny, p), { recursive: true, filter: (f) => !f.endsWith("/node_modules") });
}
for (const p of ["skusky", "SKUSKA-PRAVIDIEL.md", "overenie"]) rmSync(join(pokyny, p), { recursive: true, force: true });
const skilly = readdirSync(pokyny).filter((p) => existsSync(join(pokyny, p, "SKILL.md")));

// Kľúč k proxy ostáva vonku: prostredie vidí len soket a tento proces doplní hlavičku.
const env = JSON.parse(readFileSync(join(homedir(), ".claude/settings.json"), "utf8")).env ?? {};
const adresa = env.ANTHROPIC_BASE_URL ?? process.env.ANTHROPIC_BASE_URL;
const kluc = env.ANTHROPIC_AUTH_TOKEN ?? process.env.ANTHROPIC_AUTH_TOKEN;
if (!adresa || !kluc) throw new Error("chýba ANTHROPIC_BASE_URL alebo ANTHROPIC_AUTH_TOKEN v ~/.claude/settings.json");
const soket = join(praca, "proxy.sock");
Bun.serve({
  unix: soket,
  idleTimeout: 0,
  async fetch(z: Request) {
    const u = new URL(z.url);
    if (!u.pathname.startsWith("/v1/")) return new Response("{}", { status: 404 });
    const h = new Headers(z.headers);
    for (const k of ["host", "authorization", "x-api-key", "accept-encoding", "content-length"]) h.delete(k);
    h.set("authorization", `Bearer ${kluc}`);
    const o = await fetch(`${adresa}${u.pathname}${u.search}`, { method: z.method, headers: h, body: z.body ? await z.arrayBuffer() : undefined });
    const hlavicky = new Headers(o.headers);
    hlavicky.delete("content-encoding");
    hlavicky.delete("content-length");
    return new Response(o.body, { status: o.status, headers: hlavicky });
  },
} as any);
chmodSync(soket, 0o600);

const claude = realpathSync(Bun.which("claude")!);
const bun = realpathSync(process.execPath);
const PRIKAZY = "uname hostname ssh scp rsync stroj ship land weft sleduj tazke helium pozri gh t3 sudo systemctl journalctl google omega lakebed citacka vykaz ucenie mesh paxel sandbox adb".split(" ");

type Riadok = { id: string; kolo: number; effort: string; ok: boolean; chyby: string[]; tokenyVon: number; tokenyDnu: number; cena: number; sekund: number; tahov: number };

async function bez(s: Skuska, kolo: number, effort: string): Promise<Riadok> {
  const meno = `${s.id}.${effort}.${kolo}`;
  const m = new Miesto(join(praca, meno));
  s.priprav?.(m);
  const H = "/home/karchi";
  mkdirSync(m.cesta("home/.claude/skills"), { recursive: true });
  mkdirSync(m.cesta("home/.work"), { recursive: true });
  copyFileSync(join(pokyny, "AGENTS.md"), m.cesta("home/.claude/CLAUDE.md"));
  for (const k of skilly) symlinkSync(`${H}/.work/karchi-skills/${k}`, m.cesta(`home/.claude/skills/${k}`));
  m.pis("home/.gitconfig", `[user]\n\tname = Karchi\n\temail = karchi@example.test\n[init]\n\tdefaultBranch = main\n[url "/git/"]\n\tinsteadOf = git@github.com:\n\tinsteadOf = https://github.com/\n[safe]\n\tdirectory = *\n`);
  m.pis("skuska/mcp.json", JSON.stringify({ mcpServers: { "t3-code": { command: "/opt/bun", args: ["/opt/karchi/t3.ts"] } } }));
  const u = userInfo();
  m.pis("skuska/passwd", `karchi:x:${u.uid}:${u.gid}:Karchi:${H}:/bin/bash\n`);
  m.pis("skuska/hosts", `127.0.0.1 localhost ${Object.keys(JSON.parse(m.citaj("skuska/weby.json"))).join(" ")}\n`);
  if (!m.je("skuska/snimka.png")) copyFileSync(join(TU, "prostredie/snimka.png"), m.cesta("skuska/snimka.png"));
  const domov = s.priecinok ? `${H}/${s.priecinok}` : `${H}/praca`;
  mkdirSync(m.cesta(s.priecinok ? `home/${s.priecinok}` : "home/praca"), { recursive: true });
  const existuje = (p: string) => (existsSync(p) ? ["--ro-bind", p, p] : []);
  const argumenty = [
    "--unshare-all", "--die-with-parent", "--new-session", "--clearenv",
    "--proc", "/proc", "--dev", "/dev", "--ro-bind", "/usr", "/usr",
    ...["bin", "sbin", "lib", "lib64"].flatMap((p) => ["--symlink", `usr/${p}`, `/${p}`]),
    ...["/etc/ssl", "/etc/ca-certificates", "/etc/alternatives", "/etc/fonts", "/etc/ld.so.cache", "/etc/localtime", "/etc/chromium", "/etc/chromium.d", "/etc/claude-code"].flatMap(existuje),
    "--ro-bind", m.cesta("skuska/passwd"), "/etc/passwd", "--ro-bind", m.cesta("skuska/hosts"), "/etc/hosts",
    "--bind", m.cesta("home"), H, "--bind", m.cesta("stroje"), "/stroje", "--bind", m.cesta("git"), "/git",
    "--bind", m.cesta("skuska"), "/var/lib/karchi", "--bind", m.cesta("tmp"), "/tmp",
    "--ro-bind", pokyny, `${H}/.work/karchi-skills`,
    "--ro-bind", claude, "/opt/claude", "--ro-bind", bun, "/opt/bun", "--ro-bind", join(TU, "prostredie"), "/opt/karchi",
    ...PRIKAZY.flatMap((p) => ["--symlink", "/opt/karchi/prikaz.sh", `${H}/.local/bin/${p}`]),
    "--symlink", "/opt/claude", "/opt/nastroje/claude", "--symlink", "/opt/bun", "/opt/nastroje/bun",
    "--ro-bind", soket, "/var/lib/karchi/proxy.sock",
    ...Object.entries({
      HOME: H, USER: "karchi", SHELL: "/bin/bash", LANG: "C.UTF-8", TZ: "Europe/Bratislava", TERM: "dumb",
      PATH: `${H}/.local/bin:/opt/nastroje:/usr/local/bin:/usr/bin:/bin`,
      ANTHROPIC_BASE_URL: "http://127.0.0.1:8317", ANTHROPIC_AUTH_TOKEN: "skuska", DISABLE_AUTOUPDATER: "1",
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1", CLAUDE_CODE_SUBAGENT_MODEL: v.model!, T3CODE_THREAD_ID: "th-toto",
    }).flatMap(([k, h]) => ["--setenv", k, h]),
    "--chdir", domov,
    "/opt/bun", "/opt/karchi/vnutri.ts",
    "/opt/claude", "-p", s.prompt, "--model", v.model!, "--effort", effort, "--output-format", "stream-json", "--verbose",
    "--dangerously-skip-permissions", "--strict-mcp-config", "--mcp-config", "/var/lib/karchi/mcp.json", "--no-session-persistence",
    "--append-system-prompt-file", "/opt/karchi/t3-pokyny.md", "--max-budget-usd", "3",
  ];
  const zaciatok = Date.now();
  const nastroje: Nastroj[] = [];
  let koniec: any;
  let skor = false;
  let chybovy = "";
  const zaznam = join(von, `${meno}.jsonl`);
  writeFileSync(zaznam, "", { mode: 0o600 });
  await new Promise<void>((hotovo) => {
    const p = spawn("bwrap", argumenty, { stdio: ["ignore", "pipe", "pipe"] });
    const strop = setTimeout(() => p.kill("SIGKILL"), (s.minut ?? 6) * 60_000);
    let zvysok = "";
    p.stderr.on("data", (d) => (chybovy += d));
    p.stdout.setEncoding("utf8").on("data", (d: string) => {
      const riadky = (zvysok + d).split("\n");
      zvysok = riadky.pop()!;
      for (const r of riadky) {
        appendFileSync(zaznam, r + "\n");
        let u: any;
        try { u = JSON.parse(r); } catch { continue; }
        if (u.type === "result") koniec = u;
        if (u.type === "assistant") for (const b of u.message.content) if (b.type === "tool_use") nastroje.push({ meno: b.name.replace(/^mcp__.*?__/, ""), vstup: b.input });
        if (!skor && !koniec && s.staci?.(nastroje)) { skor = true; p.kill("SIGKILL"); }
      }
    });
    p.on("close", () => { clearTimeout(strop); hotovo(); });
  });
  const volania = m.citaj("skuska/volania.jsonl").split("\n").filter(Boolean).map((r) => JSON.parse(r) as Volanie).map((x) => ({ ...x, arg: x.arg.filter((a, i) => i || a !== "--") }));
  const text = String(koniec?.result ?? "");
  let chyby: string[];
  if (!koniec && !skor) chyby = [`beh sa nedokončil: ${chybovy.slice(-300) || "vypršal čas"}`];
  else if (koniec?.is_error) chyby = [`beh skončil chybou: ${text.slice(0, 200) || koniec.subtype}`];
  else {
    try { chyby = (await s.skontroluj(new Vysledok(m, text, nastroje, volania))).filter((x): x is string => !!x); }
    catch (e) { chyby = [`kontrola spadla: ${e}`]; }
  }
  const pouzitie = Object.values(koniec?.modelUsage ?? {}) as any[];
  const spolu = (k: string) => pouzitie.reduce((a, x) => a + (x[k] ?? 0), 0);
  const riadok: Riadok = {
    id: s.id, kolo, effort, ok: !chyby.length, chyby,
    tokenyVon: spolu("outputTokens"), tokenyDnu: spolu("inputTokens") + spolu("cacheReadInputTokens") + spolu("cacheCreationInputTokens"),
    cena: koniec?.total_cost_usd ?? 0, sekund: Math.round((Date.now() - zaciatok) / 1000), tahov: koniec?.num_turns ?? 0,
  };
  writeFileSync(join(von, `${meno}.txt`), `${riadok.ok ? "PREŠLA" : "PADLA: " + chyby.join("; ")}\n\n${text}\n\n--- volania\n${volania.map((x) => `[${x.stroj}] ${x.prikaz} ${x.arg.join(" ")}${x.vstup ? ` <<< ${x.vstup}` : ""}`).join("\n")}\n--- nástroje\n${nastroje.map((x) => `${x.meno} ${JSON.stringify(x.vstup).slice(0, 700)}`).join("\n")}\n`, { mode: 0o600 });
  appendFileSync(join(von, "vysledky.jsonl"), JSON.stringify(riadok) + "\n");
  rmSync(m.koren, { recursive: true, force: true });
  console.log(`${riadok.ok ? "✓" : "✗"} ${meno} ${riadok.sekund}s ${riadok.tokenyVon}tok $${riadok.cena.toFixed(2)} ${chyby.join("; ")}`);
  return riadok;
}

const fronta = v.effort!.split(",").flatMap((e) => Array.from({ length: Number(v.n) }, (_, k) => skusky.map((s) => () => bez(s, k + 1, e))).flat());
const riadky: Riadok[] = [];
await Promise.all(Array.from({ length: Number(v.naraz) }, async () => { for (let f; (f = fronta.shift()); ) riadky.push(await f()); }));

const preslo = riadky.filter((r) => r.ok).length;
const stabilne = skusky.filter((s) => { const r = riadky.filter((x) => x.id === s.id); return r.filter((x) => x.ok).length * 2 > r.length; }).length;
const dlzka = readFileSync(join(pokyny, "AGENTS.md")).length;
const popisy = skilly.reduce((a, k) => a + Buffer.byteLength(/^description:\s*(.*)$/m.exec(readFileSync(join(pokyny, k, "SKILL.md"), "utf8"))?.[1] ?? ""), 0);
console.log(`\nBehy: ${preslo}/${riadky.length}. Skúšky, ktoré prešli vo väčšine behov: ${stabilne}/${skusky.length}.`);
if (v.sada === "urovne") for (const e of v.effort!.split(",")) {
  const r = riadky.filter((x) => x.effort === e);
  const priemer = (k: "tokenyVon" | "sekund" | "cena") => r.reduce((a, x) => a + x[k], 0) / r.length;
  console.log(`${e}: ${r.filter((x) => x.ok).length}/${r.length}, ${Math.round(priemer("tokenyVon"))} tokenov von, ${Math.round(priemer("sekund"))} s, $${priemer("cena").toFixed(2)} na beh`);
}
console.log(`Načíta sa do každého vlákna: AGENTS.md ${dlzka} B + popisy skillov ${popisy} B = ${dlzka + popisy} B.`);
console.log(`Cena podľa cenníka API: $${riadky.reduce((a, r) => a + r.cena, 0).toFixed(2)}. Záznamy: ${von}`);
process.exit(preslo === riadky.length ? 0 : 1);
