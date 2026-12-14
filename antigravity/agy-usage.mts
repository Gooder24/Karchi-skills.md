#!/usr/bin/env bun
// agy-usage: Antigravity limits for T3 Code's usage view, per account (Karchi, 2026-11-30, x270).
//
// Retired (2026-12-14): T3 reads the limits itself again (`agy usage --json` through agy-guard). install.sh turns
// this service off on x270 once the "Antigravity" source is gone from T3's settings.
//
// T3 reads limits from an HTTP quota source (settings.json usageLimitSources.<id> = {kind: "http", url}); since
// pingdotgg/t3code#43026 it no longer reads Antigravity's itself. This serves that format on 127.0.0.1:3779 for every
// enabled Antigravity instance in T3's settings (Môj, Karel) that has a sign-in. The numbers come from Antigravity's
// own CLI (`agy -p /usage`, as agy-limit does), run with a copy of the instance's sign-in in a private temporary home
// under $XDG_RUNTIME_DIR that is deleted right after. A reading is reused for 5 minutes; T3 gets the last one at once.
//
//   systemctl --user status agy-usage        curl -s 127.0.0.1:3779 | jq
// Way out: remove the source in T3 Settings and `systemctl --user disable --now agy-usage` (install.sh starts it on x270).
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

const HOME = homedir();
const AGY = join(HOME, ".local/bin/agy");
const SETTINGS = join(HOME, ".t3/userdata/settings.json");
const PROFILES = join(HOME, ".t3/userdata/providers/antigravity");
const RUNTIME = process.env.XDG_RUNTIME_DIR && existsSync(process.env.XDG_RUNTIME_DIR) ? process.env.XDG_RUNTIME_DIR : tmpdir();
const PORT = Number(process.env.AGY_USAGE_PORT ?? 3779);
const FRESH_MS = 5 * 60_000;

type Window = { id: string; kind: "session" | "weekly" | "other"; label: string; usedPercent: number; resetsAt?: string };
type Account = { id: string; label: string; providerInstanceId: string; windows: Window[] };
type Instance = { driver?: string; displayName?: string; enabled?: boolean };

// Enabled Antigravity instances whose T3 profile (sha256 of the instance id) holds a sign-in.
function instances() {
  const settings = JSON.parse(readFileSync(SETTINGS, "utf8")) as { providerInstances?: Record<string, Instance> };
  return Object.entries(settings.providerInstances ?? {})
    .filter(([, instance]) => instance.driver === "antigravity" && instance.enabled !== false)
    .map(([id, instance]) => ({
      id,
      label: instance.displayName ?? id,
      token: join(PROFILES, createHash("sha256").update(id).digest("hex"), "antigravity-acp/antigravity-oauth-token"),
    }))
    .filter((instance) => existsSync(instance.token));
}

// agy's /usage lines: group <TAB> limit <TAB> remaining % <TAB> reset (ISO; 1970 when the window is not running).
// Only the Gemini group: agy-guard allows no other models (Karchi, 2026-11-30: no Claude and GPT lines in T3).
function windows(out: string): Window[] {
  return out
    .split("\n")
    .map((line) => line.split("\t"))
    .filter((cells) => cells.length === 4 && cells[0].startsWith("Gemini") && /^\d+%$/.test(cells[2]))
    .map(([group, limit, left, reset]): Window => {
      const weekly = limit.startsWith("Weekly");
      const name = group.replace("Gemini Models", "Gemini");
      const at = new Date(reset);
      return {
        id: `${name}-${weekly ? "week" : "5h"}`.toLowerCase().replaceAll(/[^a-z0-9]+/g, "-"),
        kind: weekly ? "weekly" : limit.startsWith("Five Hour") ? "session" : "other",
        label: `${name} · ${weekly ? "týždeň" : limit.startsWith("Five Hour") ? "5 h" : limit}`,
        usedPercent: 100 - Number(left.replace("%", "")),
        ...(at.getTime() > Date.now() ? { resetsAt: at.toISOString() } : {}),
      };
    });
}

// One `agy -p /usage` with this sign-in, in a private home deleted afterwards; [] when agy gives no limits.
function usage(token: string) {
  const home = mkdtempSync(join(RUNTIME, "agy-usage-"));
  try {
    mkdirSync(join(home, ".gemini/antigravity-cli"), { recursive: true, mode: 0o700 });
    copyFileSync(token, join(home, ".gemini/antigravity-cli/antigravity-oauth-token"));
  } catch {
    rmSync(home, { recursive: true, force: true });
    return Promise.resolve<Window[]>([]);
  }
  return new Promise<Window[]>((resolve) => {
    // File storage: on x270 agy would otherwise take the desktop keyring's sign-in (Môj) instead of this copy.
    const env = { ...process.env, HOME: home, AGY_CLI_FORCE_FILE_TOKEN_STORAGE: "1" };
    const agy = spawn(AGY, ["-p", "/usage"], { cwd: home, env });
    let out = "";
    agy.stdout.on("data", (chunk) => (out += chunk));
    agy.stderr.resume();
    const timer = setTimeout(() => agy.kill("SIGTERM"), 60_000);
    const done = (result: Window[]) => {
      clearTimeout(timer);
      rmSync(home, { recursive: true, force: true });
      resolve(result);
    };
    agy.on("error", () => done([]));
    agy.on("close", (code) => done(code === 0 ? windows(out) : []));
  });
}

let reading: { at: number; accounts: Account[] } = { at: 0, accounts: [] };
let running: Promise<void> | undefined;

// T3's settings while they are being rewritten: keep the last reading.
function readInstances() {
  try {
    return instances();
  } catch {
    return undefined;
  }
}

// One account at a time: x270 has two cores. An account whose run failed keeps its last windows.
function refresh() {
  running ??= (async () => {
    const list = readInstances();
    if (!list) return;
    const accounts: Account[] = [];
    for (const instance of list) {
      const found = await usage(instance.token);
      const last = reading.accounts.find((account) => account.id === instance.id)?.windows ?? [];
      accounts.push({ id: instance.id, label: instance.label, providerInstanceId: instance.id, windows: found.length ? found : last });
    }
    reading = { at: Date.now(), accounts };
  })().finally(() => (running = undefined));
  return running;
}

// Copies a run killed with the service left behind; then the first reading, so T3's first ask (10 s) gets an answer.
for (const left of readdirSync(RUNTIME).filter((name) => name.startsWith("agy-usage-"))) {
  rmSync(join(RUNTIME, left), { recursive: true, force: true });
}
void refresh();

Bun.serve({
  hostname: "127.0.0.1",
  port: PORT,
  fetch() {
    if (Date.now() - reading.at > FRESH_MS) void refresh();
    return Response.json({ version: 1, accounts: reading.accounts.filter((account) => account.windows.length > 0) });
  },
});
