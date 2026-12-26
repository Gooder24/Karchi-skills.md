#!/usr/bin/env bun
// Wires the overenie-gate hooks (Stop, and PreToolUse on apply_patch for the plan before the first edit) and domov-hook
// (PostToolUse: nothing new in Karchi's home on x270) into every Codex home on this machine (~/.codex and T3's ~/.codex-t3code/<account>)
// and trusts it, since Codex skips a user hook until it is trusted. install.sh runs this; safe to run again: a home whose
// hooks.json already holds the hook and whose config.toml already trusts it costs one file read.
// Usage: codex-hooks.mts [codex home …]     (default: every home on this machine)
// See it: `codex` → /hooks lists the hook and whether it is trusted. Way out: disable it there (hooks.state enabled =
// false, which this script leaves alone); deleting it from hooks.json does not stick, install.sh adds it back.
// Failures go to stderr with a <4> prefix: the timer's journal keeps them as warnings; a normal run prints nothing there.
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";

const HOME = process.env.HOME ?? "";
const BRANA = `sh ${HOME}/.work/karchi-skills/hooks/brana.sh`;
const OLD_COMMAND = `python3 -I ${HOME}/.work/karchi-skills/hooks/overenie-gate.py`;
const OLD_PLAN = `${OLD_COMMAND} plan`;
const OLD_DOMOV = `node ${HOME}/.work/karchi-skills/hooks/domov-hook.mts`;
const COMMAND = `${BRANA} overenie`;
const HANDLER = { type: "command", command: COMMAND, timeout: 10 };
const PLAN = { type: "command", command: `${BRANA} overenie plan`, timeout: 10 };
const DOMOV = { type: "command", command: `${BRANA} domov-po`, timeout: 10 };
const MIGRATE: Record<string, string> = {
  [OLD_COMMAND]: HANDLER.command,
  [OLD_PLAN]: PLAN.command,
  [OLD_DOMOV]: DOMOV.command,
};
const OURS = [HANDLER.command, PLAN.command, DOMOV.command];
const warn = (msg: string) => console.error(`<4>codex-hooks: ${msg}`);
type Handler = { type: string; command?: string; timeout?: number };
type HookEntry = { key: string; command?: string; currentHash: string; trustStatus: string };
type Reply = { data?: { hooks: HookEntry[] }[]; error?: unknown };
type Hooks = { hooks?: Record<string, { matcher?: string; hooks: Handler[] }[]> };

function homes() {
  const t3 = `${HOME}/.codex-t3code`;
  const accounts = existsSync(t3) ? readdirSync(t3).map((a) => `${t3}/${a}`) : [];
  return [`${HOME}/.codex`, ...accounts].filter((h) => existsSync(`${h}/config.toml`));
}

// Adds the handlers to hooks.json, or brings ours back to them, keeping any other hooks and fields there.
function wire(home: string) {
  const path = `${home}/hooks.json`;
  const config: Hooks = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {};
  let changed = false;
  // Migrate legacy direct python3/node commands in place so hooks never duplicate and config.toml keys stay aligned.
  for (const groups of Object.values(config.hooks ?? {})) {
    for (const g of groups) {
      for (const h of g.hooks ?? []) {
        if (h.command && MIGRATE[h.command]) {
          h.command = MIGRATE[h.command];
          changed = true;
        }
      }
    }
  }
  for (const [event, handler, matcher] of [["Stop", HANDLER, undefined], ["PreToolUse", PLAN, "apply_patch"], ["PostToolUse", DOMOV, "Bash|apply_patch"]] as const) {
    const groups = ((config.hooks ??= {})[event] ??= []);
    const ours = groups.flatMap((g) => g.hooks).find((h) => h.command === handler.command);
    if (ours && ours.type === handler.type && ours.timeout === handler.timeout) continue;
    if (ours) Object.assign(ours, handler);
    else groups.push({ ...(matcher ? { matcher } : {}), hooks: [{ ...handler }] });
    changed = true;
  }
  if (changed) writeFileSync(path, JSON.stringify(config, null, 2) + "\n");
}

// The trust stamp holds the hooks.json it was given for: any change there (ours, a field someone added, a failed earlier
// trust) or a trust entry gone from config.toml means the hook is trusted again; otherwise a run costs two reads.
// It lives outside the Codex homes: T3 links every entry of ~/.codex into its account homes and refuses to start an
// account whose home already holds a file of that name (30. 11. 2026, Codex Môj and Infowork down on every machine).
const STAMPS = `${HOME}/.local/state/codex-hooks`;
const stampOf = (home: string) => `${STAMPS}/${home.replaceAll("/", "_")}.trusted`;
for (const home of homes()) rmSync(`${home}/.overenie-gate-trusted`, { force: true }); // stamps of the old place
const digest = (home: string) => new Bun.CryptoHasher("sha256").update(readFileSync(`${home}/hooks.json`)).digest("hex");

// Trusts the hook through Codex's own app-server, the way its /hooks screen does, so the hash is Codex's own.
// `linkedAccounts` are T3 account homes whose hooks.json and config.toml symlink to `home`: their keys share the exact
// same currentHash and live in the same config.toml, so we trust them in one batchWrite without ever running Codex
// inside an account home (which could create stray sqlite files).
async function trust(home: string, linkedAccounts: string[] = []) {
  const proc = Bun.spawn(["codex", "app-server"], {
    env: { ...process.env, CODEX_HOME: home }, stdin: "pipe", stdout: "pipe", stderr: "ignore",
  });
  const waiting = new Map<number, (result: Reply) => void>();
  const call = (id: number, method: string, params: object) =>
    new Promise<Reply>((resolve) => {
      waiting.set(id, resolve);
      proc.stdin.write(JSON.stringify({ id, method, params }) + "\n");
      proc.stdin.flush();
    });
  void (async () => {
    let buf = "";
    for await (const chunk of proc.stdout) {
      buf += new TextDecoder().decode(chunk);
      const lines = buf.split("\n");
      buf = lines.pop() ?? "";
      for (const line of lines) {
        const msg = JSON.parse(line);
        waiting.get(msg.id)?.(msg.error ? { error: msg.error } : msg.result);
      }
    }
  })();
  // install.sh runs under `timeout 60` with steps after this one, so a stuck app-server must not take it all
  const timer = setTimeout(() => { proc.kill(); warn(`${home}: app-server did not answer`); process.exit(1); }, 15_000);
  try {
    await call(0, "initialize", { clientInfo: { name: "karchi-codex-hooks", version: "1" } });
    proc.stdin.write(JSON.stringify({ method: "initialized" }) + "\n");
    const list = async () => ((await call(Date.now(), "hooks/list", { cwds: [HOME] })).data ?? [])
      .flatMap((e) => e.hooks)
      .filter((h) => OURS.includes(h.command ?? ""));
    const ours = await list();
    const todo = ours.filter((h) => h.trustStatus !== "trusted");
    const value: Record<string, { trusted_hash: string }> = {};
    for (const h of todo) value[h.key] = { trusted_hash: h.currentHash };
    const prefix = `${home}/hooks.json`;
    for (const acc of linkedAccounts) {
      for (const h of ours) {
        if (h.key.startsWith(prefix)) value[`${acc}/hooks.json${h.key.slice(prefix.length)}`] = { trusted_hash: h.currentHash };
      }
    }
    if (Object.keys(value).length) {
      const res = await call(2, "config/batchWrite", {
        edits: [{ keyPath: "hooks.state", value, mergeStrategy: "upsert" }], reloadUserConfig: true,
      });
      if (res?.error) throw new Error(JSON.stringify(res.error));
    }
    const after = await list();
    const stateAfter = parseState(readFileSync(`${home}/config.toml`, "utf8"));
    const linkedOk = linkedAccounts.every((acc) =>
      ours.every((h) => !h.key.startsWith(prefix) || stateAfter[`${acc}/hooks.json${h.key.slice(prefix.length)}`]?.trusted_hash === h.currentHash),
    );
    const ok = after.length > 0 && after.every((h) => h.trustStatus === "trusted") && linkedOk;
    if (ok) console.log(`codex-hooks: ${home}: ${after.length} hooks trusted${linkedAccounts.length ? ` (+${linkedAccounts.length} linked)` : ""}`);
    else warn(`${home}: NOT trusted: ${JSON.stringify({ after, linkedOk })}`);
    return ok;
  } finally {
    clearTimeout(timer);
    proc.kill();
  }
}

// A T3 account home whose hooks.json and config.toml both symlink to ~/.codex's: trusting its keys through ~/.codex's
// app-server updates the shared config.toml without ever spawning Codex inside the account directory.
const sameFile = (a: string, b: string) => {
  try { return lstatSync(a).isSymbolicLink() && realpathSync(a) === realpathSync(b); } catch { return false; }
};
const sharesMain = (home: string) =>
  home !== `${HOME}/.codex` &&
  sameFile(`${home}/hooks.json`, `${HOME}/.codex/hooks.json`) &&
  sameFile(`${home}/config.toml`, `${HOME}/.codex/config.toml`);

// T3 has linked every entry of ~/.codex into this account home, and ~/.codex has run Codex once (its state is there):
// before that, Codex started there for the trust would make its own files (state_5.sqlite, installation_id) where T3
// puts links. OWN are the entries T3 keeps per account (CodexHomeLayout.ts: PRIVATE_ and SHADOW_LOCAL_ENTRY_NAMES).
const OWN = ["auth.json", "auth.lock", "models_cache.json", "log", "memories", "tmp", ".DS_Store"];
const linked = (home: string) =>
  ["installation_id", "state_5.sqlite"].every((n) => existsSync(`${HOME}/.codex/${n}`)) &&
  readdirSync(`${HOME}/.codex`).every((n) => OWN.includes(n) || lstatSync(`${home}/${n}`, { throwIfNoEntry: false })?.isSymbolicLink());

type TomlState = { hooks?: { state?: Record<string, { trusted_hash?: string }> } };
const parseState = (toml: string): Record<string, { trusted_hash?: string }> => {
  try { return (Bun.TOML.parse(toml) as TomlState)?.hooks?.state ?? {}; } catch { return {}; }
};
const ourSuffixes = (home: string): string[] => {
  const cfg: Hooks = JSON.parse(readFileSync(`${home}/hooks.json`, "utf8"));
  const want = [
    ["Stop", "stop", HANDLER.command],
    ["PreToolUse", "pre_tool_use", PLAN.command],
    ["PostToolUse", "post_tool_use", DOMOV.command],
  ] as const;
  return want.map(([ev, keyEv, cmd]) => {
    const groups = cfg.hooks?.[ev] ?? [];
    for (let gi = 0; gi < groups.length; gi++) {
      const hi = (groups[gi]?.hooks ?? []).findIndex((h) => h.command === cmd);
      if (hi >= 0) return `:${keyEv}:${gi}:${hi}`;
    }
    return "";
  });
};
const hashesOf = (state: Record<string, { trusted_hash?: string }>, home: string, suffixes: string[]) =>
  suffixes.map((suf) => (suf ? state[`${home}/hooks.json${suf}`]?.trusted_hash ?? "" : ""));

if (!Bun.which("codex")) process.exit(0);
let failed = false;
const mainHome = `${HOME}/.codex`;
const targets = process.argv.length > 2 ? process.argv.slice(2) : homes();
const sharedAccounts = targets.filter(sharesMain);
const loopTargets = targets.filter((h) => !sharesMain(h));
if (sharedAccounts.length && !loopTargets.includes(mainHome)) loopTargets.unshift(mainHome);
for (const home of loopTargets) {
  // A T3 account home gets hooks.json only as T3's link to ~/.codex/hooks.json, which this loop wires first: a file of
  // its own would stop the account. Until T3 has made its links, the account waits for the next run.
  if (home !== mainHome && !linked(home)) continue;
  try {
    wire(home);
  } catch (e) {
    warn(`${home}/hooks.json: ${e}`);
    failed = true;
    continue;
  }
  const sum = digest(home);
  const suffixes = ourSuffixes(home);
  const state = parseState(readFileSync(`${home}/config.toml`, "utf8"));
  const isMain = home === mainHome;
  const accountsToTrust = isMain ? sharedAccounts : [];
  const allHomes = [home, ...accountsToTrust];
  const mainHashes = hashesOf(state, home, suffixes);
  const allTrusted = suffixes.every(Boolean) && mainHashes.every(Boolean) && allHomes.every((h) => {
    const hs = hashesOf(state, h, suffixes);
    const sig = hs.join(",");
    return hs.every(Boolean) && (h === home || sig === mainHashes.join(",")) &&
      existsSync(stampOf(h)) && readFileSync(stampOf(h), "utf8") === `${sum}\n${sig}`;
  });
  if (allTrusted) continue;
  if (await trust(home, accountsToTrust)) {
    const stateAfter = parseState(readFileSync(`${home}/config.toml`, "utf8"));
    mkdirSync(STAMPS, { recursive: true });
    for (const h of allHomes) writeFileSync(stampOf(h), `${sum}\n${hashesOf(stateAfter, h, suffixes).join(",")}`);
  }
  else failed = true;
}
process.exit(failed ? 1 : 0);
