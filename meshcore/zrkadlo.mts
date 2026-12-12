// The mirror (zrkadlo): a copy of asus's T3 threads on x270, so `mesh app` shows them without internet.
// asus: `mesh zrkadlo [--since <iso>]` prints the threads changed since then, read through the `t3` CLI.
// x270: `mesh sync` (and mesh auto every few minutes while asus is in reach) fetches that over ssh and merges it into
// ~/.local/state/mesh/zrkadlo.json; `mesh app` reads it and adds what comes over the radio.
import { execFile, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const HOME = homedir();
export const MIRROR = join(HOME, ".local/state/mesh/zrkadlo.json");
const ASUS = process.env.MESH_ASUS ?? "asus";

// The short id the radio carries: the first 6 hex digits of the id's last part. T3 ids come as <uuid>, mcp:<uuid>,
// mcp:launch:<64 hex> and thread:project:<project>:<uuid>; a thread known only from the radio is mesh:<short id>.
export const shortId = (id: string) => id.slice(id.lastIndexOf(":") + 1).slice(0, 6);

export type Msg = { role: string; text: string; via?: "mesh"; at?: string };
export type Thread = {
  id: string;
  project: string;
  title: string;
  status: string;
  waiting: boolean;
  settled: boolean;
  updatedAt: string;
  messages: Msg[];
};
export type Mirror = { at?: string; projects: { title: string; path: string }[]; threads: Record<string, Thread> };
type Snapshot = { at: string; projects: { title: string; path: string }[]; ids: string[]; threads: Thread[]; unchanged?: boolean };

const run = (cmd: string, args: string[], timeoutMs = 60_000) =>
  new Promise<string>((resolve, reject) => {
    execFile(cmd, args, { maxBuffer: 256 << 20, timeout: timeoutMs }, (e, out, err) =>
      e ? reject(new Error(`${cmd} ${args[0]}: ${String(err).trim() || e.message}`)) : resolve(out));
  });

// asus: T3's projects. The `t3` CLI lists threads only per project and has no project list, so the project roots
// come from T3's own database, opened read-only (`fallback` when that fails, e.g. after T3 renames its tables).
export const t3Projects = async (fallback: Record<string, string> = {}) => {
  for (const name of ["statev2.sqlite", "state.sqlite"]) {
    const db = join(HOME, ".t3/userdata", name);
    if (!existsSync(db)) continue;
    try {
      const out = await run("sqlite3", ["-json", `file:${db}?mode=ro`,
        "select title, workspace_root as path from projection_projects where deleted_at is null order by updated_at desc"]);
      const rows = JSON.parse(out || "[]") as { title: string; path: string }[];
      if (rows.length) return rows.filter((r) => existsSync(r.path));
    } catch { /* next */ }
  }
  return Object.entries(fallback).map(([title, path]) => ({ title, path: path.replace(/^~/, HOME) }));
};

// At most `n` at a time: each `t3` call is its own process.
const pool = async <T, R>(items: T[], n: number, fn: (t: T) => Promise<R>) => {
  const out: R[] = [];
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k]!); }
  }));
  return out;
};

type Row = { threadId: string; title: string; status: string; waitingForInput: boolean; settled?: boolean; updatedAt: string; parentThreadId?: string | null };
export const listThreads = async (path: string) =>
  (JSON.parse(await run("t3", ["thread", "list", "--project", path, "--json"])) as Row[]).filter((r) => !r.parentThreadId);

const MAX_TEXT = 6000; // one message in the mirror; the rest is on asus
const MESSAGES = 12; // the latest messages of each thread
const FIRST_DAYS = 30; // the first copy takes threads changed in this many days

// asus: the threads changed since `since` (all of the last FIRST_DAYS days without it) and the ids of all threads,
// so the copy drops the ones archived or deleted since.
// Has any thread changed since then? One read-only query instead of a `t3` process per project (each costs about
// a second of CPU); undefined when the database cannot say.
const changedSince = async (since: string) => {
  try {
    const db = join(HOME, ".t3/userdata/statev2.sqlite");
    const out = await run("sqlite3", [`file:${db}?mode=ro`,
      `select count(*) from orchestration_v2_projection_threads where updated_at > '${since.replace(/'/g, "")}'`]);
    return Number(out.trim()) > 0;
  } catch { return undefined; }
};

export const snapshot = async (since?: string): Promise<Snapshot> => {
  if (since && (await changedSince(since)) === false) return { at: since, projects: [], ids: [], threads: [], unchanged: true };
  const at = new Date().toISOString();
  const from = since ?? new Date(Date.now() - FIRST_DAYS * 86400_000).toISOString();
  const projects = await t3Projects();
  const lists = await pool(projects, 4, (p) => listThreads(p.path).catch(() => [] as Row[]));
  const rows = lists.flatMap((l, i) => l.map((r) => ({ ...r, project: projects[i]!.title })));
  const changed = rows.filter((r) => r.updatedAt > from);
  const threads = await pool(changed, 4, async (r): Promise<Thread> => {
    let messages: Msg[] = [];
    try {
      const shown = JSON.parse(await run("t3", ["thread", "show", r.threadId, "--messages", String(MESSAGES), "--json"])) as { messages?: Msg[] };
      messages = (shown.messages ?? []).map((m) => ({
        role: m.role,
        text: m.text.length > MAX_TEXT ? `${m.text.slice(0, MAX_TEXT)}…` : m.text,
      }));
    } catch { /* the thread went away meanwhile */ }
    return {
      id: r.threadId, project: r.project, title: r.title, status: r.status, waiting: r.waitingForInput,
      settled: r.settled ?? false, updatedAt: r.updatedAt, messages,
    };
  });
  return { at, projects, ids: rows.filter((r) => r.updatedAt > new Date(Date.now() - FIRST_DAYS * 86400_000).toISOString()).map((r) => r.threadId), threads };
};

// x270

export const loadMirror = (): Mirror => {
  try { return JSON.parse(readFileSync(MIRROR, "utf8")) as Mirror; } catch { return { projects: [], threads: {} }; }
};

export const saveMirror = (m: Mirror) => {
  mkdirSync(join(HOME, ".local/state/mesh"), { recursive: true });
  writeFileSync(`${MIRROR}.tmp`, JSON.stringify(m));
  renameSync(`${MIRROR}.tmp`, MIRROR); // mesh app and mesh auto both write it: never half a file
};

// What came over the radio, kept until the next copy from asus (which has it too).
export const addMessage = (threadId: string, msg: Msg, stub?: Partial<Thread>) => {
  const m = loadMirror();
  const t = (m.threads[threadId] ??= {
    id: threadId, project: "", title: "", status: "?", waiting: false, settled: false, messages: [], ...stub,
    updatedAt: new Date().toISOString(),
  });
  t.messages.push({ ...msg, at: new Date().toISOString() });
  t.updatedAt = new Date().toISOString();
  if (stub?.status) t.status = stub.status;
  saveMirror(m);
  return m;
};

// Fetches the changes from asus over ssh and merges them. Threads that came only over the radio (`mesh:<short id>`)
// give way to the real ones.
export const sync = async () => {
  const before = loadMirror();
  const since = before.at && Object.keys(before.threads).length ? before.at : undefined;
  const out = await new Promise<string>((resolve, reject) => {
    const p = spawn("ssh", ["-o", "BatchMode=yes", "-o", "ConnectTimeout=10", ASUS,
      `$HOME/.local/bin/mesh zrkadlo${since ? ` --since ${since}` : ""}`], { stdio: ["ignore", "pipe", "pipe"] });
    let o = "", e = "";
    p.stdout.on("data", (d: Buffer) => (o += d));
    p.stderr.on("data", (d: Buffer) => (e += d));
    const timer = setTimeout(() => p.kill(), 10 * 60_000);
    p.on("close", (code) => { clearTimeout(timer); code === 0 ? resolve(o) : reject(new Error(e.trim() || `ssh exit ${code}`)); });
  });
  const snap = JSON.parse(out) as Snapshot;
  const m = loadMirror(); // again: mesh app may have added a message meanwhile
  if (!snap.unchanged) {
    const keep = new Set(snap.ids);
    for (const id of Object.keys(m.threads)) if (!id.startsWith("mesh:") && !keep.has(id)) delete m.threads[id];
    for (const t of snap.threads) m.threads[t.id] = t;
    m.at = snap.at;
    m.projects = snap.projects;
  }
  const stubs = Object.keys(m.threads).filter((id) => id.startsWith("mesh:"));
  for (const id of Object.keys(m.threads)) if (!id.startsWith("mesh:")) delete m.threads[`mesh:${shortId(id)}`];
  if (!snap.unchanged || stubs.some((id) => !m.threads[id])) saveMirror(m);
  return { changed: snap.threads.length, total: Object.keys(m.threads).length };
};
