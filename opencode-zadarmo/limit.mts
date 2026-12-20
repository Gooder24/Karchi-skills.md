#!/usr/bin/env bun
// opencode-limit: how much of OpenCode's free daily limit is used, for T3 Code's limits (Karchi, 2026-12-20; on asus).
//
// OpenCode publishes neither the limit nor what is left of it: it only refuses (`provider.free-limit`). The limit is
// one pool for all free models per public IP, so Karchi's four machines at home share it. This counts the model calls
// OpenCode recorded on each of them (its own database, read-only over ssh) since the pool was last refilled, about
// 00:30 UTC. The size of the pool is the median number of calls before the first refusal over the last 14 days that
// had one: an estimate, hence the "~". A refusal with no successful call after it means the pool is empty: 100 %.
// x270 on another network (a hotspot, abroad) has a pool of its own; its calls count here all the same.
//
// Served in T3's HTTP quota format on the Tailscale address; nastav.mts adds it to T3's settings on every machine.
//   systemctl --user status opencode-limit       curl -s http://<asus>:3781 | jq
// Way out: remove the source "OpenCode" in T3's Settings on each machine, and opencode-limit from install.sh.
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, networkInterfaces } from "node:os";
import { join } from "node:path";

const HOSTS = ["asus", "x270", "dell", "e540"]; // ssh aliases; the first is this machine
export const PORT = 3781;
const FRESH_MS = 5 * 60_000;
const DAY = 86_400_000;
const REFILL = 30 * 60_000; // after midnight UTC
const USUAL = 265; // the median on 2026-12-20, until 3 days with a refusal are known
const CACHE = join(homedir(), ".local/state/opencode-limit/volania.json");

/** One model call: when, and whether it was refused for the free limit. Calls that failed otherwise are not here. */
export type Call = [at: number, refused: boolean];

export const poolDay = (at: number) => Math.floor((at - REFILL) / DAY);

/** The pool's state at `now` from the calls of all machines. */
export function pool(calls: Call[], now: number) {
  const days = Map.groupBy(calls.toSorted((a, b) => a[0] - b[0]), ([at]) => poolDay(at));
  const today = days.get(poolDay(now)) ?? [];
  days.delete(poolDay(now));
  const sizes = [...days]
    .sort(([a], [b]) => b - a)
    .map(([, list]) => list.findIndex(([, refused]) => refused))
    .filter((before) => before > 0)
    .slice(0, 14)
    .sort((a, b) => a - b);
  const size = sizes.length < 3 ? USUAL : sizes[Math.floor(sizes.length / 2)];
  const used = today.filter(([, refused]) => !refused).length;
  const empty = today.at(-1)?.[1] ?? false;
  return {
    used,
    size,
    usedPercent: empty ? 100 : Math.min(99, Math.round((100 * used) / size)),
    label: empty ? `Dnes minuté po ${used} volaniach` : `Dnes ${used} z ~${size} volaní`,
    resetsAt: new Date((poolDay(now) + 1) * DAY + REFILL).toISOString(),
  };
}

const SQL = (since: number) => `select time_created, coalesce(json_extract(data,'$.error.type'),'')
from session_message where time_created > ${since} and type = 'assistant' and json_extract(data,'$.model.providerID') = 'opencode'
and coalesce(json_extract(data,'$.error.type'),'') in ('', 'provider.free-limit');`;

/** The calls one machine recorded since `since`; undefined when it does not answer. */
function read(host: string, since: number) {
  const query = `sqlite3 -readonly "$HOME/.local/share/opencode/opencode.db"`;
  const [command, ...args] =
    host === HOSTS[0] ? ["sh", "-c", query] : ["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=5", host, query];
  return new Promise<Call[] | undefined>((resolve) => {
    const child = spawn(command, args, { stdio: ["pipe", "pipe", "ignore"], timeout: 30_000 });
    let out = "";
    child.stdin.on("error", () => {}).end(SQL(since));
    child.stdout.on("data", (chunk) => (out += chunk));
    child.on("error", () => resolve(undefined));
    child.on("close", (code) => {
      const rows = out.split("\n").filter(Boolean).map((line) => line.split("|"));
      resolve(code === 0 ? rows.map(([at, error]): Call => [Number(at), error !== ""]) : undefined);
    });
  });
}

if (import.meta.main) {
  // The last calls known of each machine: one that is off made none since, and they outlive a restart.
  let calls: Record<string, Call[]> = {};
  try {
    calls = JSON.parse(readFileSync(CACHE, "utf8"));
  } catch {}
  mkdirSync(join(CACHE, ".."), { recursive: true });

  let at = 0;
  let running: Promise<void> | undefined;
  const refresh = () =>
    (running ??= (async () => {
      const since = Date.now() - 21 * DAY;
      const read_ = await Promise.all(HOSTS.map((host) => read(host, since)));
      HOSTS.forEach((host, i) => (calls[host] = read_[i] ?? calls[host] ?? []));
      at = Date.now();
      writeFileSync(CACHE, JSON.stringify(calls));
    })().finally(() => (running = undefined)));

  const address = networkInterfaces().tailscale0?.find(({ family }) => family === "IPv4")?.address;
  if (!address) throw new Error("tailscale0 has no address yet"); // systemd tries again
  Bun.serve({
    hostname: address,
    port: PORT,
    async fetch() {
      // T3 waits 10 s: a machine that is slow to answer is left for the next question.
      if (Date.now() - at > FRESH_MS) await Promise.race([refresh(), Bun.sleep(at ? 7_000 : 9_000)]);
      const { label, usedPercent, resetsAt } = pool(Object.values(calls).flat(), Date.now());
      const window = { id: "den", kind: "other", label, usedPercent, resetsAt };
      const account = { id: "zadarmo", label: "Bezplatné modely, spolu všetky stroje", providerInstanceId: "opencode" };
      return Response.json({ version: 1, accounts: [{ ...account, windows: [window] }] });
    },
  });
}
