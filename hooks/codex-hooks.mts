#!/usr/bin/env bun
// Wires the overenie-gate hooks (Stop, and PreToolUse on apply_patch for the plan before the first edit) and domov-hook
// (PostToolUse: nothing new in Karchi's home on x270) into every Codex home on this machine (~/.codex and T3's ~/.codex-t3code/<account>)
// and trusts it, since Codex skips a user hook until it is trusted. install.sh runs this; safe to run again: a home whose
// hooks.json already holds the hook and whose config.toml already trusts it costs one file read.
// Usage: codex-hooks.mts [codex home …]     (default: every home on this machine)
// See it: `codex` → /hooks lists the hook and whether it is trusted. Way out: disable it there (hooks.state enabled =
// false, which this script leaves alone); deleting it from hooks.json does not stick, install.sh adds it back.
// Failures go to stderr with a <4> prefix: the timer's journal keeps them as warnings; a normal run prints nothing there.
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";

const HOME = process.env.HOME ?? "";
const COMMAND = `python3 -I ${HOME}/.work/karchi-skills/hooks/overenie-gate.py`;
const HANDLER = { type: "command", command: COMMAND, timeout: 10 };
const PLAN = { type: "command", command: `${COMMAND} plan`, timeout: 10 };
const DOMOV = { type: "command", command: `node ${HOME}/.work/karchi-skills/hooks/domov-hook.mts`, timeout: 10 };
const OURS = [COMMAND, PLAN.command, DOMOV.command];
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
async function trust(home: string) {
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
    if (todo.length) {
      const value = Object.fromEntries(todo.map((h) => [h.key, { trusted_hash: h.currentHash }]));
      const res = await call(2, "config/batchWrite", {
        edits: [{ keyPath: "hooks.state", value, mergeStrategy: "upsert" }], reloadUserConfig: true,
      });
      if (res?.error) throw new Error(JSON.stringify(res.error));
    }
    const after = await list();
    const ok = after.length > 0 && after.every((h) => h.trustStatus === "trusted");
    if (ok) console.log(`codex-hooks: ${home}: ${after.length} hooks trusted`);
    else warn(`${home}: NOT trusted: ${JSON.stringify(after)}`);
    return ok;
  } finally {
    clearTimeout(timer);
    proc.kill();
  }
}

// T3 has linked every entry of ~/.codex into this account home, and ~/.codex has run Codex once (its state is there):
// before that, Codex started there for the trust would make its own files (state_5.sqlite, installation_id) where T3
// puts links. OWN are the entries T3 keeps per account (CodexHomeLayout.ts: PRIVATE_ and SHADOW_LOCAL_ENTRY_NAMES).
const OWN = ["auth.json", "auth.lock", "models_cache.json", "log", "memories", "tmp", ".DS_Store"];
const linked = (home: string) =>
  ["installation_id", "state_5.sqlite"].every((n) => existsSync(`${HOME}/.codex/${n}`)) &&
  readdirSync(`${HOME}/.codex`).every((n) => OWN.includes(n) || lstatSync(`${home}/${n}`, { throwIfNoEntry: false })?.isSymbolicLink());

if (!Bun.which("codex")) process.exit(0);
let failed = false;
for (const home of process.argv.length > 2 ? process.argv.slice(2) : homes()) {
  // A T3 account home gets hooks.json only as T3's link to ~/.codex/hooks.json, which this loop wires first: a file of
  // its own would stop the account. Until T3 has made its links, the account waits for the next run.
  if (home !== `${HOME}/.codex` && !linked(home)) continue;
  try {
    wire(home);
  } catch (e) {
    warn(`${home}/hooks.json: ${e}`);
    failed = true;
    continue;
  }
  const sum = digest(home);
  const config = readFileSync(`${home}/config.toml`, "utf8");
  const trusted = ["pre_tool_use", "post_tool_use"].every((e) => config.includes(`"${home}/hooks.json:${e}:`));
  if (trusted && existsSync(stampOf(home)) && readFileSync(stampOf(home), "utf8") === sum) continue;
  if (await trust(home)) {
    mkdirSync(STAMPS, { recursive: true });
    writeFileSync(stampOf(home), sum);
  }
  else failed = true;
}
process.exit(failed ? 1 : 0);
