#!/usr/bin/env node
// stroj: is a machine of Karchi's up, and if not, why. Agents ask this before calling a machine asleep or offline.
//
//   stroj [x270|asus|dell|e540|hp]...  (no argument: all five)
//
// One line per machine. A single ssh timeout is not proof: a Tailscale path that sat idle can take tens of
// seconds to come back, so stroj first wakes it with `tailscale ping`, then tries ssh twice.
// Exit 0: every machine asked answers over ssh. 1: at least one does not.
import { spawn, spawnSync } from "node:child_process";
import { hostname } from "node:os";

// Tailscale host names: the addresses come from `tailscale status`, so none is written in this public repo.
const MACHINES = { x270: "karchi", asus: "asus-vivobook-x1504v", dell: "dell-latitude-e5440", e540: "thinkpad-e540", hp: "hp-620" } as const;
type Alias = keyof typeof MACHINES;
const isAlias = (a: string): a is Alias => a in MACHINES;

type RunResult = { ok: boolean; out: string; s: string };
type Running = { promise: Promise<RunResult>; output: () => string; stop: () => Promise<void> };

const runAsync = (cmd: string, args: string[], timeoutMs: number): Running => {
  const t0 = Date.now();
  let out = "";
  const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
  child.stdout.setEncoding("utf8").on("data", (d: string) => { out += d; });
  child.stderr.setEncoding("utf8").on("data", (d: string) => { out += d; });
  let done = false;
  const timer = setTimeout(() => { if (!done) child.kill("SIGKILL"); }, timeoutMs);
  const promise = new Promise<RunResult>((resolve) => {
    const finish = (code: number | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve({ ok: code === 0, out: out.trim(), s: ((Date.now() - t0) / 1000).toFixed(1) });
    };
    child.on("error", (err) => { out += err.message; finish(1); });
    child.on("close", finish);
  });
  const stop = async () => {
    if (done) return;
    child.kill("SIGTERM");
    const escalated = await Promise.race([promise.then(() => false), new Promise<boolean>((r) => setTimeout(() => r(true), 250))]);
    if (escalated && !done) {
      child.kill("SIGKILL");
      await Promise.race([promise, new Promise<void>((r) => setTimeout(r, 250))]);
    }
  };
  return { promise, output: () => out, stop };
};

type Peer = { HostName?: string; Online?: boolean; LastSeen?: string; TailscaleIPs?: string[] };
const peers = (): Peer[] => {
  const r = spawnSync("tailscale", ["status", "--json"], { encoding: "utf8", timeout: 10_000 });
  if (r.status !== 0) return [];
  const d = JSON.parse(`${r.stdout ?? ""}`.trim()) as { Self?: Peer; Peer?: Record<string, Peer> };
  return [...(d.Self ? [d.Self] : []), ...Object.values(d.Peer ?? {})];
};

const ago = (iso: string) => {
  const min = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  return min < 120 ? `${min} min` : min < 2880 ? `${Math.round(min / 60)} h` : `${Math.round(min / 1440)} d`;
};

// Always test a fresh connection (ControlMaster=no), never a cached mux socket.
const sshProbe = (alias: Alias) =>
  runAsync("ssh", ["-o", "BatchMode=yes", "-o", "ConnectTimeout=15", "-o", "ControlMaster=no", "-o", "ControlPath=none", alias, "true"], 30_000).promise;

const check = async (alias: Alias, all: Peer[]) => {
  if (hostname().startsWith({ x270: "karchi", asus: "asus", dell: "dell", e540: "thinkpad-e540", hp: "hp-620" }[alias])) return `${alias}: online (toto je on)`;
  const peer = all.find((p) => p.HostName === MACHINES[alias]);
  const ip = peer?.TailscaleIPs?.[0] ?? MACHINES[alias];
  // Run tailscale ping and the first ssh attempt concurrently: an awake host answers ssh right away without waiting
  // 15 s for ping retries, while an idle path still gets woken by ping before the second ssh attempt.
  const ping = runAsync("tailscale", ["ping", "-c", "3", "--timeout", "5s", ip], 25_000);
  const first = await sshProbe(alias);
  if (first.ok) {
    const pong = ping.output().match(/pong from .* via (\S+) in (\S+)/);
    await ping.stop();
    return `${alias}: online (ssh ${first.s} s${pong ? `, ${pong[1]} ${pong[2]}` : ""})`;
  }
  const pingRes = await ping.promise;
  const pong = pingRes.out.match(/pong from .* via (\S+) in (\S+)/);
  const second = await sshProbe(alias);
  if (second.ok) return `${alias}: online (ssh ${second.s} s${pong ? `, ${pong[1]} ${pong[2]}` : ""})`;
  const why = second.out.split("\n").pop() || "timeout";
  if (pong) return `${alias}: Tailscale odpovedá (${pong[1]}), ale ssh nie: ${why}`;
  // LastSeen is only fresh once Tailscale has marked the peer offline; while it still says online, the machine just dropped.
  const state = peer?.Online === false
    ? peer.LastSeen && !peer.LastSeen.startsWith("0001") ? `, Tailscale ho vedie ako offline, naposledy videný pred ${ago(peer.LastSeen)}` : ", Tailscale ho vedie ako offline"
    : ", práve zmizol (Tailscale ho ešte vedie ako online: uspatý, zavretý alebo bez siete)";
  return `${alias}: nedostupný – neodpovedá na Tailscale ping ani ssh${state}`;
};

const asked = process.argv.slice(2);
const bad = asked.filter((a) => !isAlias(a));
if (bad.length) {
  console.error(`neznámy stroj: ${bad.join(", ")} (pozná ${Object.keys(MACHINES).join(", ")})`);
  process.exit(2);
}
const all = peers();
const targets = asked.length ? asked.filter(isAlias) : (Object.keys(MACHINES) as Alias[]);
const lines = await Promise.all(targets.map((alias) => check(alias, all)));
let down = false;
for (const line of lines) {
  if (!line.includes(": online")) down = true;
  console.log(line);
}
process.exit(down ? 1 : 0);
