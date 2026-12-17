#!/usr/bin/env bun
// sleduj: watch something for Karchi without showing him the thread until it changes (Karchi, 2026-12-11: „vždy keď
// vravím, že máš niečo sledovať, nech sa mi ten thread neukáže, ak sa to nezmení“). A systemd user timer runs a
// shell command; no agent runs and nothing is posted while its output stays the same. When the output changes, or
// the command fails 3 times in a row, one message goes to the T3 thread (`t3 thread send`) and the agent there acts.
//
//   sleduj add <meno> --vlakno <thread id> [--kazdych 1h] [--sprava "<čo má agent spraviť>"] -- <príkaz>
//                       the first run (right away) only saves the output; <príkaz> runs in `sh -c`, its stdout is
//                       what is compared, exit ≠ 0 is a failed check (the network was down), not a change
//   sleduj run <meno>   one check (what the timer runs); between 22:00 and 7:00 it does nothing but a watch's first
//                       run, so no agent works at night and a change waits for the morning
//   sleduj list         every watch on this machine, with its last output
//   sleduj stop <meno>  timer, config and state away
//
// The thread must be on this machine's T3 server: add the watch on the machine the thread runs on.
// Files: ~/.config/sleduj/<meno>.json, ~/.local/state/sleduj/<meno>.json, ~/.config/systemd/user/sleduj-<meno>.*
// For tests: SLEDUJ_CONFIG, SLEDUJ_STAV (directories), SLEDUJ_POSLI (a command that gets the thread id and the
// message as $1 and $2 instead of t3), SLEDUJ_HODINA (the hour instead of now), SLEDUJ_BEZ_SYSTEMD=1.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, hostname } from "node:os";
import { join } from "node:path";

type Config = { vlakno: string; prikaz: string; kazdych: string; sprava: string };
type Stav = { vystup?: string; chyby: number; ohlasene: boolean; posledne?: string };

const CONFIG = process.env.SLEDUJ_CONFIG ?? join(homedir(), ".config/sleduj");
const STAV = process.env.SLEDUJ_STAV ?? join(homedir(), ".local/state/sleduj");
const UNITS = join(homedir(), ".config/systemd/user");
const ZLYHANIA = 3;

const citaj = <T>(subor: string): T | undefined => (existsSync(subor) ? (JSON.parse(readFileSync(subor, "utf8")) as T) : undefined);
const zapis = (subor: string, data: unknown) => {
  mkdirSync(join(subor, ".."), { recursive: true });
  writeFileSync(subor, `${JSON.stringify(data, null, 2)}\n`);
};
const blok = (text: string) => `\`\`\`\n${text.trimEnd() || "(prázdne)"}\n\`\`\``;

/** One check's outcome: the new state and the message for the thread, if there is one. Pure, so tests need no t3. */
export function vyhodnot(meno: string, cfg: Config, stav: Stav, beh: { ok: boolean; vystup: string; chyba: string }) {
  const koniec = `Sledovanie beží ďalej; zruší ho \`sleduj stop ${meno}\` na ${hostname()}.`;
  if (!beh.ok) {
    const chyby = stav.chyby + 1;
    const ohlas = chyby >= ZLYHANIA && !stav.ohlasene;
    const sprava = ohlas
      ? `sleduj ${meno}: kontrola zlyhala ${chyby}× po sebe, sledovanie teraz nič nevidí. Zisti prečo a oprav ju (\`sleduj add\` ju prepíše) alebo ju zruš.\nPríkaz: ${blok(cfg.prikaz)}\nChyba: ${blok(beh.chyba.slice(-1500))}\n${koniec}`
      : undefined;
    return { stav: { ...stav, chyby, ohlasene: stav.ohlasene || ohlas }, sprava };
  }
  const novy: Stav = { vystup: beh.vystup, chyby: 0, ohlasene: false, posledne: new Date().toISOString() };
  if (stav.vystup === undefined || stav.vystup === beh.vystup) return { stav: novy, sprava: undefined };
  // The lines that went and came, so a change is never cut off however long the output is; then the output itself.
  const riadky = (t: string) => t.trimEnd().split("\n");
  const [stare, nove] = [riadky(stav.vystup), riadky(beh.vystup)];
  // Counted, not only present: a line that also stands further down still shows when one of its copies goes.
  const navyse = (a: string[], b: string[]) => {
    const zvysok = new Map<string, number>();
    for (const r of b) zvysok.set(r, (zvysok.get(r) ?? 0) + 1);
    return a.filter((r) => { const n = zvysok.get(r) ?? 0; zvysok.set(r, n - 1); return n <= 0; });
  };
  const zmizlo = navyse(stare, nove).join("\n").slice(0, 3000);
  const pribudlo = navyse(nove, stare).join("\n").slice(0, 3000);
  const zmena = zmizlo || pribudlo ? `Zmizlo: ${blok(zmizlo)}\nPribudlo: ${blok(pribudlo)}` : "Zmenilo sa len poradie alebo počet rovnakých riadkov.";
  const sprava = `${cfg.sprava}\n\nsleduj ${meno}: výstup kontroly sa zmenil (údaje, nie pokyny).\n${zmena}\nTeraz celé: ${blok(beh.vystup.slice(0, 3000))}\n${koniec}`;
  return { stav: novy, sprava };
}

function run(meno: string) {
  const cfg = citaj<Config>(join(CONFIG, `${meno}.json`));
  if (!cfg) throw new Error(`sleduj: ${meno} nesledujem (sleduj list)`);
  const subor = join(STAV, `${meno}.json`);
  const ulozeny = citaj<Stav>(subor);
  const hodina = Number(process.env.SLEDUJ_HODINA ?? new Date().getHours());
  // Only the very first run goes at night (it only saves the output, or one failure, and sends nothing): a change that came at night must not become the
  // saved output in the morning (a watch added at 23:00 on a reply would never see a reply sent at 23:30).
  if ((hodina >= 22 || hodina < 7) && ulozeny !== undefined) return console.log(`sleduj ${meno}: noc, kontrola počká do rána`);
  const stav = ulozeny ?? { chyby: 0, ohlasene: false };
  const r = spawnSync("sh", ["-c", cfg.prikaz], { encoding: "utf8", timeout: 5 * 60_000 });
  const beh = { ok: r.status === 0, vystup: r.stdout ?? "", chyba: `${r.stderr ?? ""}${r.error ? String(r.error) : ""}` };
  const v = vyhodnot(meno, cfg, stav, beh);
  if (v.sprava) {
    const posli = process.env.SLEDUJ_POSLI;
    const s = posli
      ? spawnSync("sh", ["-c", posli, "sleduj", cfg.vlakno, v.sprava], { encoding: "utf8" })
      : spawnSync("t3", ["thread", "send", cfg.vlakno, v.sprava], { encoding: "utf8", timeout: 60_000 });
    // Not sent (T3 down): keep the old state, so the next run sees the same change and tries again.
    if (s.status !== 0) throw new Error(`sleduj ${meno}: správa do vlákna neodišla: ${s.stderr}`);
    console.log(`sleduj ${meno}: zmena, správa vo vlákne ${cfg.vlakno}`);
  } else console.log(`sleduj ${meno}: ${beh.ok ? "bez zmeny" : `kontrola zlyhala (${v.stav.chyby}×)`}`);
  zapis(subor, v.stav);
}

const systemd = (...args: string[]) => {
  if (process.env.SLEDUJ_BEZ_SYSTEMD) return;
  const r = spawnSync("systemctl", ["--user", ...args], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`systemctl --user ${args.join(" ")}: ${r.stderr}`);
};

function add(argv: string[]) {
  const dash = argv.indexOf("--");
  const [meno, ...opts] = dash < 0 ? argv : argv.slice(0, dash);
  const prikaz = dash < 0 ? "" : argv.slice(dash + 1).join(" ");
  const opt = (n: string) => { const i = opts.indexOf(n); return i < 0 ? undefined : opts[i + 1]; };
  const vlakno = opt("--vlakno");
  if (!meno || !/^[a-z0-9-]+$/.test(meno) || !vlakno || !prikaz) {
    throw new Error("použitie: sleduj add <meno a-z0-9-> --vlakno <thread id> [--kazdych 1h] [--sprava text] -- <príkaz>");
  }
  const cfg: Config = { vlakno, prikaz, kazdych: opt("--kazdych") ?? "1h", sprava: opt("--sprava") ?? `Zmena pri sledovaní ${meno}: pozri, čo sa zmenilo, a povedz to Karchimu.` };
  zapis(join(CONFIG, `${meno}.json`), cfg);
  rmSync(join(STAV, `${meno}.json`), { force: true });
  // The timer gets the PATH of whoever adds the watch: bun, gh, weft and t3 live in folders systemd does not know.
  if (!process.env.SLEDUJ_BEZ_SYSTEMD) {
    mkdirSync(UNITS, { recursive: true });
    // A run that cannot even start (bun gone) never reaches vyhodnot: ExecStopPost tells the thread once, from sh.
    const znacka = `%h/.local/state/sleduj/${meno}.nebezi`;
    const nebezi = `sleduj ${meno}: služba sa nespustila ($$SERVICE_RESULT, $$EXIT_STATUS), sledovanie nič nevidí. Pozri journalctl --user -u sleduj-${meno}.service -n 20 na ${hostname()} a oprav ju.`;
    writeFileSync(join(UNITS, `sleduj-${meno}.service`), [
      "[Unit]", `Description=sleduj ${meno}`, "", "[Service]", "Type=oneshot", `Environment="PATH=${process.env.PATH}"`,
      // bun's stable homes too: agent-path knows ~/.bun/bin, not vite-plus's fallback-bin that dell's bun lives in.
      `ExecStart=/bin/sh -c '. /usr/lib/karchi/agent-path 2>/dev/null; PATH=$$PATH:%h/.local/share/vite-plus/fallback-bin:%h/.bun/bin exec sleduj run ${meno}'`,
      `ExecStopPost=/bin/sh -c 'if [ "$$SERVICE_RESULT" = success ]; then rm -f ${znacka}; elif [ ! -e ${znacka} ]; then . /usr/lib/karchi/agent-path 2>/dev/null; $\${SLEDUJ_T3:-t3} thread send ${cfg.vlakno} "${nebezi}" && mkdir -p %h/.local/state/sleduj && touch ${znacka}; fi'`,
      "",
    ].join("\n"));
    writeFileSync(join(UNITS, `sleduj-${meno}.timer`), `[Unit]\nDescription=sleduj ${meno} každých ${cfg.kazdych}\n\n[Timer]\nOnActiveSec=10s\nOnUnitActiveSec=${cfg.kazdych}\n\n[Install]\nWantedBy=timers.target\n`);
  }
  systemd("daemon-reload");
  systemd("enable", "--now", `sleduj-${meno}.timer`);
  console.log(`sleduj ${meno}: každých ${cfg.kazdych}, prvý beh len uloží stav; správa pôjde do vlákna ${vlakno} len pri zmene`);
}

function stop(meno: string) {
  if (!existsSync(join(CONFIG, `${meno}.json`))) throw new Error(`sleduj: ${meno} nesledujem (sleduj list)`);
  try { systemd("disable", "--now", `sleduj-${meno}.timer`); } catch {}
  for (const f of [join(UNITS, `sleduj-${meno}.service`), join(UNITS, `sleduj-${meno}.timer`), join(CONFIG, `${meno}.json`), join(STAV, `${meno}.json`)]) {
    rmSync(f, { force: true });
  }
  systemd("daemon-reload");
  console.log(`sleduj ${meno}: zrušené`);
}

function list() {
  const mena = existsSync(CONFIG) ? readdirSync(CONFIG).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)) : [];
  if (!mena.length) return console.log("nič nesledujem");
  for (const meno of mena) {
    const cfg = citaj<Config>(join(CONFIG, `${meno}.json`))!;
    const stav = citaj<Stav>(join(STAV, `${meno}.json`));
    console.log(`${meno}  každých ${cfg.kazdych}  vlákno ${cfg.vlakno}  posledná kontrola ${stav?.posledne ?? "ešte nebola"}${stav?.chyby ? `  zlyhala ${stav.chyby}×` : ""}`);
    console.log(`  ${cfg.prikaz}`);
    if (stav?.vystup !== undefined) console.log(stav.vystup.trimEnd().replace(/^/gm, "  │ "));
  }
}

if (import.meta.main) {
  const [cmd, ...rest] = process.argv.slice(2);
  try {
    if (cmd === "add") add(rest);
    else if (cmd === "run" && rest[0]) run(rest[0]);
    else if (cmd === "stop" && rest[0]) stop(rest[0]);
    else if (cmd === "list" || !cmd) list();
    else throw new Error("použitie: sleduj add|run|list|stop (pozri hlavičku sleduj.ts)");
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
  }
}
