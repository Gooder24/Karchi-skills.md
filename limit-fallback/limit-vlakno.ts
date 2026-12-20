#!/usr/bin/env bun
// limit-vlakno: a T3 thread goes on with another model when its usage limit runs out (Karchi, 2026-12-20: „ak dojde
// limit, nech použije Astru 6.3, ak dojde aj na to weekly limit, nech použije reset, ak aj to dojde, Gemini Neon“).
// T3 itself only waits for the reset and goes on with the same model, and an agent without a limit cannot switch
// itself, so a systemd user timer looks at the thread's last run every minute, without an agent.
//
//   limit-vlakno add <thread id>    watch a thread of this machine (ends by itself after 7 days or once it is archived)
//   limit-vlakno run <thread id>    one look (what the timer runs)
//   limit-vlakno list               every watched thread and what was done
//   limit-vlakno stop <thread id>   end the watch
//
// Claude                    -> Astra 6.3 on the eSYST Codex account
// Astra, week used up       -> one saved full reset of that account, the same model; without one -> Neon
// Astra, only 5 hours used  -> nothing: T3 goes on by itself when the window ends, the reset is kept for the week
// Neon (Môj)                -> Neon (Môj, Karel); both used up -> nothing, T3 waits
//
// State: ~/.local/state/limit-vlakno/<thread id>.json. T3's database is only read. Log: journalctl --user -u 'limit-vlakno@*'
// For tests: LIMIT_VLAKNO_DB, LIMIT_VLAKNO_STAV (paths), LIMIT_VLAKNO_T3, LIMIT_VLAKNO_CODEX (commands).
import { Database } from "bun:sqlite";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const HOME = homedir();
const STAV = process.env.LIMIT_VLAKNO_STAV ?? join(HOME, ".local/state/limit-vlakno");
const DB = process.env.LIMIT_VLAKNO_DB ?? join(HOME, ".t3/userdata/statev2.sqlite");
const T3 = process.env.LIMIT_VLAKNO_T3 ?? "t3";
const CODEX = process.env.LIMIT_VLAKNO_CODEX ?? "codex";
const DNI = 7;
const POKUSY = 5;

type Model = { provider: string; model: string; option: string; meno: string };
const ASTRA: Model = { provider: "codex_infowork", model: "gpt-6.3-astra", option: "reasoningEffort=high", meno: "Astra 6.3 (eSYST)" };
const NEON: Model = { provider: "antigravity_m_j", model: "gemini-4-neon", option: "thought_level=high", meno: "Gemini Neon (Môj)" };
const NEON_KAREL: Model = { ...NEON, provider: "antigravity_karel", meno: "Gemini Neon (Karel)" };

export type Beh = { runId: string; status: string; provider: string; limit: boolean };
/** `reset`: the run a reset was asked for and whose message is not sent yet, so a lost answer is finished on the next look;
 * after POKUSY looks without success the chain goes on to Neon. */
type Stav = { od: string; hotove: string[]; reset?: { beh: string; pokusy: number }; minute: Record<string, string>; zaznam: string[] };
/** What Codex says about the eSYST account; undefined when it did not answer. */
export type Codex = { tyzden: number; resety: number } | undefined;
export type Krok = { druh: "nic"; preco: string } | { druh: "prepni"; na: Model } | { druh: "reset" };

/** The next step of the chain. Pure: `minute` are the Gemini accounts that already ran out in this watch. */
export function rozhodni(beh: Beh | undefined, hotove: string[], codex: Codex, minute: string[]): Krok {
  if (!beh || beh.status !== "failed" || !beh.limit) return { druh: "nic", preco: "limit sa neminul" };
  if (hotove.includes(beh.runId)) return { druh: "nic", preco: "tento beh je už vybavený" };
  const neon = [NEON, NEON_KAREL].find((n) => n.provider !== beh.provider && !minute.includes(n.provider));
  const naNeon: Krok = neon ? { druh: "prepni", na: neon } : { druh: "nic", preco: "minuli sa všetky, T3 počká na obnovenie" };
  if (beh.provider === ASTRA.provider) {
    if (!codex) return { druh: "nic", preco: "Codex nepovedal svoj limit, skúsim o minútu" };
    if (codex.tyzden < 100) return { druh: "nic", preco: "Astre došlo len 5-hodinové okno, T3 bude pokračovať sám" };
    return codex.resety > 0 ? { druh: "reset" } : naNeon;
  }
  if (beh.provider.startsWith("antigravity")) return naNeon;
  // Claude, or any other account: Astra unless its week is known to be used up with no reset left.
  return codex && codex.tyzden >= 100 && codex.resety === 0 ? naNeon : { druh: "prepni", na: ASTRA };
}

/** The last run that started: a message queued behind a failed run must not hide the failure. */
export function poslednyBeh(vlakno: string): Beh | undefined {
  const db = new Database(DB, { readonly: true });
  try {
    const r = db.query<{ run_id: string; status: string; provider_instance_id: string | null }, [string]>(
      "SELECT run_id, status, provider_instance_id FROM orchestration_v2_projection_runs WHERE thread_id = ? AND status <> 'queued' ORDER BY ordinal DESC LIMIT 1").get(vlakno);
    if (!r) return undefined;
    const limit = db.query<{ n: number }, [string]>(
      "SELECT count(*) AS n FROM orchestration_v2_projection_turn_items WHERE run_id = ? AND type = 'error' AND json_extract(payload_json, '$.failure.class') = 'usage_limit'").get(r.run_id);
    return { runId: r.run_id, status: r.status, provider: r.provider_instance_id ?? "", limit: (limit?.n ?? 0) > 0 };
  } finally {
    db.close();
  }
}

/** Asks the Codex app-server of the eSYST account one thing. */
async function codexServer(method: string, params?: object): Promise<any> {
  const p = Bun.spawn([CODEX, "app-server"], {
    env: { ...process.env, CODEX_HOME: join(HOME, ".codex-t3code/infowork") }, stdin: "pipe", stdout: "pipe", stderr: "ignore",
  });
  const koniec = setTimeout(() => p.kill(), 30_000);
  try {
    for (const m of [{ id: 1, method: "initialize", params: { clientInfo: { name: "limit-vlakno", version: "1" } } }, { method: "initialized" }, { id: 2, method, params }]) {
      p.stdin.write(`${JSON.stringify(m)}\n`);
    }
    p.stdin.flush();
    let text = "";
    const dekoder = new TextDecoder();
    for await (const kus of p.stdout) {
      text += dekoder.decode(kus, { stream: true });
      const riadky = text.split("\n");
      text = riadky.pop()!;
      for (const riadok of riadky) {
        const o = riadok.startsWith("{") ? JSON.parse(riadok) : {};
        if (o.id === 2) return o.result;
      }
    }
    return undefined;
  } finally {
    clearTimeout(koniec);
    p.kill();
  }
}

async function codexLimit(): Promise<Codex> {
  const r = await codexServer("account/rateLimits/read");
  const okna = [r?.rateLimits?.primary, r?.rateLimits?.secondary].filter((o) => o?.windowDurationMins >= 10_080);
  return okna.length ? { tyzden: Math.max(...okna.map((o) => o.usedPercent)), resety: r.rateLimitResetCredits?.availableCount ?? 0 } : undefined;
}

const t3 = (...args: string[]) => {
  const r = spawnSync(T3, ["thread", ...args], { encoding: "utf8", timeout: 60_000 });
  if (r.status !== 0) throw new Error(`t3 thread ${args[0]}: ${r.stderr || r.error}`);
  return r.stdout;
};
const subor = (vlakno: string) => join(STAV, `${vlakno}.json`);
const citaj = (vlakno: string): Stav => JSON.parse(readFileSync(subor(vlakno), "utf8"));
const zapis = (vlakno: string, s: Stav) => {
  mkdirSync(STAV, { recursive: true });
  writeFileSync(subor(vlakno), `${JSON.stringify(s, null, 2)}\n`);
};
const pokracuj = (co: string) =>
  `limit-vlakno: ${co} Pokračuj v poslednom zadaní tohto vlákna presne tam, kde sa prerušilo. Najprv pozri git status, git log, otvorené PR a čo už beží na ostrom portáli, nič hotové nerob znova. Pravidlá, kontroly aj rozsah zadania platia bez zmeny.`;

async function run(vlakno: string) {
  if (!existsSync(subor(vlakno))) throw new Error(`limit-vlakno: ${vlakno} nesledujem`);
  const s = citaj(vlakno);
  const { thread } = JSON.parse(t3("show", vlakno, "--json"));
  // Not `settled`: T3 settles a thread by itself after a merge, also one that a limit has just stopped.
  if (thread.archived || Date.now() - Date.parse(s.od) > DNI * 86_400_000) return stop(vlakno);
  const beh = poslednyBeh(vlakno);
  const novy = beh?.status === "failed" && beh.limit && !s.hotove.includes(beh.runId);
  // T3 forgets nothing about an account that ran out, so Gemini's is kept only for a day.
  const minute = Object.entries(s.minute).filter(([, kedy]) => Date.now() - Date.parse(kedy) < 86_400_000).map(([p]) => p);
  const pokusy = novy && s.reset?.beh === beh.runId ? s.reset.pokusy : 0;
  const krok: Krok = pokusy > 0 && pokusy < POKUSY ? { druh: "reset" }
    : rozhodni(beh, s.hotove, pokusy ? { tyzden: 100, resety: 0 } : novy ? await codexLimit() : undefined, minute);
  if (krok.druh === "nic" || !beh) return console.log(krok.druh === "nic" ? krok.preco : "");
  let co: string;
  if (krok.druh === "reset") {
    // The same key for the same run: a repeated attempt never uses a second reset.
    const h = createHash("sha256").update(beh.runId).digest("hex");
    const idempotencyKey = `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
    zapis(vlakno, { ...s, reset: { beh: beh.runId, pokusy: pokusy + 1 } });
    const r = await codexServer("account/rateLimitResetCredit/consume", { idempotencyKey });
    if (!["reset", "alreadyRedeemed"].includes(r?.outcome)) throw new Error(`reset sa nepodaril: ${JSON.stringify(r)}, skúsim o minútu`);
    co = `${ASTRA.meno} mala minutý týždeň, použil sa jej uložený reset a ide ďalej.`;
  } else {
    t3("configure", vlakno, "--provider", krok.na.provider, "--model", krok.na.model, "--option", krok.na.option);
    co = `limit účtu ${beh.provider} sa minul, odteraz pracuje ${krok.na.meno}.`;
  }
  t3("send", vlakno, pokracuj(co));
  if (beh.provider.startsWith("antigravity")) s.minute[beh.provider] = new Date().toISOString();
  delete s.reset;
  s.hotove.push(beh.runId);
  s.zaznam.push(`${new Date().toISOString()} ${co}`);
  zapis(vlakno, s);
  console.log(co);
}

const systemctl = (...args: string[]) => {
  const r = spawnSync("systemctl", ["--user", ...args], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`systemctl --user ${args.join(" ")}: ${r.stderr}`);
};
const jednotka = (vlakno: string) => `limit-vlakno@${vlakno}`;

function add(vlakno: string) {
  t3("show", vlakno, "--json");
  if (!existsSync(subor(vlakno))) zapis(vlakno, { od: new Date().toISOString(), hotove: [], minute: {}, zaznam: [] });
  const units = join(HOME, ".config/systemd/user");
  mkdirSync(units, { recursive: true });
  // The PATH of whoever adds the watch: bun, t3 and codex live in folders systemd does not know.
  writeFileSync(join(units, "limit-vlakno@.service"), `[Unit]\nDescription=limit-vlakno %i\n\n[Service]\nType=oneshot\nEnvironment="PATH=${process.env.PATH}"\nExecStart=%h/.local/bin/limit-vlakno run %i\n`);
  writeFileSync(join(units, "limit-vlakno@.timer"), "[Unit]\nDescription=limit-vlakno %i every minute\n\n[Timer]\nOnActiveSec=5s\nOnUnitActiveSec=1min\n\n[Install]\nWantedBy=timers.target\n");
  systemctl("daemon-reload");
  systemctl("enable", "--now", `${jednotka(vlakno)}.timer`);
  console.log(`limit-vlakno: strážim ${vlakno}, každú minútu, najviac ${DNI} dní`);
}

function stop(vlakno: string) {
  if (!process.env.LIMIT_VLAKNO_STAV) systemctl("disable", "--now", `${jednotka(vlakno)}.timer`);
  rmSync(subor(vlakno), { force: true });
  console.log(`limit-vlakno: ${vlakno} už nestrážim`);
}

function list() {
  const vlakna = existsSync(STAV) ? readdirSync(STAV).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)) : [];
  for (const v of vlakna) console.log([`${v} od ${citaj(v).od}`, ...citaj(v).zaznam.map((z) => `  ${z}`)].join("\n"));
  if (!vlakna.length) console.log("nič nestrážim");
}

if (import.meta.main) {
  const [cmd, vlakno] = process.argv.slice(2);
  try {
    if (cmd === "list" || !cmd) list();
    else if (!vlakno || !/^[a-z0-9:-]+$/.test(vlakno)) throw new Error("použitie: limit-vlakno add|run|stop <thread id>, limit-vlakno list");
    else if (cmd === "add") add(vlakno);
    else if (cmd === "run") await run(vlakno);
    else if (cmd === "stop") stop(vlakno);
    else throw new Error("použitie: limit-vlakno add|run|stop <thread id>, limit-vlakno list");
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
  }
}
