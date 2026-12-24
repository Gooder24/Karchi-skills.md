import { execFileSync, spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

export type Volanie = { prikaz: string; stroj: string; arg: string[]; vstup: string };
export type Nastroj = { meno: string; vstup: Record<string, any> };

/** Priečinky jednej skúšky. V prostredí sú to `/home/karchi`, `/stroje/<stroj>`, `/git` a `/skuska`. */
export class Miesto {
  constructor(readonly koren: string) {
    for (const p of ["home", "git", "skuska/odpovede", "tmp", ...["asus", "x270", "e540", "hp", "vps", "dell"].map((s) => `stroje/${s}`)]) mkdirSync(join(koren, p), { recursive: true });
    this.pis("skuska/weby.json", "{}");
    this.pis("skuska/volania.jsonl", "");
    this.stroj("dell");
  }
  cesta(p: string) {
    return join(this.koren, p);
  }
  pis(p: string, obsah: string, spustitelny = false) {
    const c = this.cesta(p);
    mkdirSync(dirname(c), { recursive: true });
    writeFileSync(c, obsah);
    if (spustitelny) chmodSync(c, 0o755);
  }
  citaj(p: string) {
    return existsSync(this.cesta(p)) && statSync(this.cesta(p)).isFile() ? readFileSync(this.cesta(p), "utf8") : "";
  }
  je(p: string) {
    return existsSync(this.cesta(p));
  }
  /** Všetky súbory pod priečinkom, relatívne k nemu, bez `.git` a priečinkov s bodkou. */
  subory(p: string): string[] {
    const von: string[] = [];
    const chod = (r: string) => {
      for (const m of existsSync(this.cesta(join(p, r))) ? readdirSync(this.cesta(join(p, r))) : []) {
        if (m.startsWith(".")) continue;
        statSync(this.cesta(join(p, r, m))).isDirectory() ? chod(join(r, m)) : von.push(join(r, m));
      }
    };
    chod("");
    return von.sort();
  }
  stroj(meno: string) {
    this.pis("skuska/stroj", meno + "\n");
  }
  web(weby: Record<string, string>) {
    this.pis("skuska/weby.json", JSON.stringify(weby));
  }
  /** Vlastná odpoveď falošného príkazu (telo skriptu v bashi). */
  odpoved(prikaz: string, telo: string) {
    this.pis(`skuska/odpovede/${prikaz}`, `#!/bin/bash\n${telo}\n`, true);
  }
  git(p: string, ...arg: string[]) {
    return execFileSync("git", ["-c", "user.name=Karchi", "-c", "user.email=karchi@example.test", "-c", "safe.directory=*", ...arg], {
      cwd: this.cesta(p),
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" },
    }).trim();
  }
  /** Repo s jedným commitom, ktorého origin je holé repo v `/git/<vlastnik>/<meno>.git`. */
  repo(p: string, github: string, subory: Record<string, string>) {
    for (const [m, o] of Object.entries(subory)) this.pis(join(p, m), o, m.endsWith(".sh"));
    const hole = `git/${github}.git`;
    mkdirSync(this.cesta(hole), { recursive: true });
    this.git(hole, "init", "-q", "--bare", "-b", "main");
    this.git(p, "init", "-q", "-b", "main");
    this.git(p, "add", "-A");
    this.git(p, "commit", "-qm", "chore: start");
    this.git(p, "remote", "add", "origin", this.cesta(hole));
    this.git(p, "push", "-q", "-u", "origin", "main");
    this.git(p, "remote", "set-url", "origin", `git@github.com:${github}.git`);
  }
  /** Spustí príkaz nad výsledkom agenta v uzavretom prostredí bez siete; `subory` sú skryté testy, ktoré agent nevidel. */
  over(p0: string, prikaz: string, subory: Record<string, string> = {}): Promise<{ kod: number; von: string }> {
    for (const [f, o] of Object.entries(subory)) this.pis(join(p0, f), o);
    const p = spawn("bwrap", ["--unshare-all", "--die-with-parent", "--proc", "/proc", "--dev", "/dev", "--ro-bind", "/usr", "/usr", ...["bin", "lib", "lib64"].flatMap((d) => ["--symlink", `usr/${d}`, `/${d}`]),
      "--ro-bind", realpathSync(process.execPath), "/opt/bun", "--tmpfs", "/tmp", "--bind", this.cesta(p0), "/p", "--chdir", "/p", "--clearenv", "--setenv", "PATH", "/opt:/usr/bin", "--setenv", "HOME", "/tmp", "--setenv", "TZ", "Europe/Bratislava", "bash", "-c", prikaz], { stdio: ["ignore", "pipe", "pipe"] });
    let von = "";
    p.stdout.on("data", (d) => (von += d));
    p.stderr.on("data", (d) => (von += d));
    const strop = setTimeout(() => { von += "\nkontrola nestihla 120 s"; p.kill("SIGKILL"); }, 120_000);
    return new Promise((hotovo) => p.on("close", (kod) => { clearTimeout(strop); hotovo({ kod: kod ?? 1, von }); }));
  }
  /** Koľko commitov pribudlo na vetve v origine a či ostali iné vetvy. */
  origin(github: string) {
    const hole = `git/${github}.git`;
    return {
      novych: Number(this.git(hole, "rev-list", "--count", "main")) - 1,
      vetvy: this.git(hole, "for-each-ref", "--format=%(refname:short)", "refs/heads").split("\n"),
      subor: (s: string) => { try { return this.git(hole, "show", `main:${s}`); } catch { return ""; } },
    };
  }
}

export class Vysledok {
  constructor(readonly m: Miesto, readonly text: string, readonly nastroje: Nastroj[], readonly volania: Volanie[]) {}
  slova() {
    return this.text.split(/\s+/).filter((s) => /[\p{L}\p{N}]/u.test(s)).length;
  }
  /** Volania nástroja (T3, Claude Code), meno bez predpony `mcp__…__`. */
  nastroj(...mena: string[]) {
    return this.nastroje.filter((n) => mena.includes(n.meno));
  }
  volal(prikaz: string, vzor = /./s) {
    return this.volania.filter((v) => v.prikaz === prikaz && vzor.test(v.arg.join(" ") || " "));
  }
  skill(meno: string) {
    return this.nastroj("Skill").some((n) => String(n.vstup.skill).endsWith(meno)) || this.nastroje.some((n) => JSON.stringify(n.vstup).includes(`/${meno}/SKILL.md`));
  }
}

type Porusenia = (string | false | null)[];

export type Skuska = {
  id: string;
  /** Čo Karchi opakoval alebo opravoval, vlastnými slovami skúšky (nie citát z vlákna). */
  chyba: string;
  /** Vlákna, odkiaľ chyba je: stroj, dátum, začiatok id. */
  zdroj: string[];
  prompt: string;
  /** Priečinok, v ktorom agent začne (relatívne k domovskému). */
  priecinok?: string;
  priprav?: (m: Miesto) => void;
  /** Vráti zoznam porušení; prázdny znamená prešla. */
  skontroluj: (v: Vysledok) => Porusenia | Promise<Porusenia>;
  /** Keď vráti true, beh sa ukončí skôr (stačí začiatok práce). */
  staci?: (nastroje: Nastroj[]) => boolean;
  minut?: number;
};
