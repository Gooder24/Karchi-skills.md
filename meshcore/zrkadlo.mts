// The mirror (zrkadlo): a copy of the T3 threads of every machine on x270, so `mesh app` shows them without internet.
// Every machine: `mesh zrkadlo [--since <iso>]` prints its threads changed since then, read from its own T3 database
// (read-only; the `t3` CLI when the database cannot be read). x270: `mesh sync` (and mesh auto every few minutes while
// online) fetches that from each machine over ssh, its own threads directly, and merges it into
// ~/.local/state/mesh/zrkadlo.json; `mesh app` reads it and adds what comes over the radio.
import { execFile, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir, hostname } from "node:os";
import { join } from "node:path";
import { keyOf, modelLabel, providerOf } from "./modely.mts";

const HOME = homedir();
export const MIRROR = join(HOME, ".local/state/mesh/zrkadlo.json");
const DB = join(HOME, ".t3/userdata/statev2.sqlite");

// Karchi's machines with T3, by their ssh alias; the gateway (mesh-t3) runs on asus.
export const MACHINES = ["asus", "x270", "dell", "e540"];
export const GATEWAY_MACHINE = "asus";
const HOSTS: Record<string, string> = { "asus-vivobook-x1504v": "asus", karchi: "x270", "dell-latitude-e5440": "dell", "thinkpad-e540": "e540" };
export const thisMachine = () => HOSTS[hostname()] ?? hostname();

// The short id the radio carries: the first 6 hex digits of the id's last part. T3 ids come as <uuid>, mcp:<uuid>,
// mcp:launch:<64 hex> and thread:project:<project>:<uuid>; a thread known only from the radio is mesh:<short id>.
// A thread of another machine than asus goes as <short id>@<machine>.
export const shortId = (id: string) => id.slice(id.lastIndexOf(":") + 1).slice(0, 6);
export const machineOf = (t: { machine?: string }) => t.machine ?? GATEWAY_MACHINE;
// A thread known only from the radio, until the copy brings the real one: mesh:<short id>[@machine].
export const stubId = (short: string, machine: string) => `mesh:${short}${machine === GATEWAY_MACHINE ? "" : `@${machine}`}`;
export const address = (t: { id: string; machine?: string }) =>
  machineOf(t) === GATEWAY_MACHINE ? shortId(t.id) : `${shortId(t.id)}@${machineOf(t)}`;

// cont: the rest of the reply before it, asked for with v (mesh okno shows the two as one).
export type Msg = { role: string; text: string; via?: "mesh"; at?: string; cont?: true; again?: true };
export type Thread = {
  id: string;
  machine?: string; // missing in copies from before 2026-12-12: asus
  project: string;
  title: string;
  status: string;
  waiting: boolean;
  settled: boolean;
  pinned?: boolean; // T3 shows it on top of the sidebar
  snoozedUntil?: string; // T3 shows it under Snoozed until then
  snoozedAt?: string; // when; a question or failure after it wakes the thread (T3's rule), an older one does not
  questionAt?: string; // when the open question came
  failedAt?: string; // when the last run failed
  model?: string; // as T3's composer names it: „Opus 5.5 High“
  modelKey?: string; // instance/model/effort, to tell e.g. two accounts' Sol apart (modely.mts keyOf)
  provider?: string; // claude, codex, gemini, opencode or other: the icon beside it
  updatedAt: string;
  messages: Msg[];
};
type Project = { title: string; path: string };
// at: the machine's time of the copy (the next copy asks for changes since then); ok: the last time it answered;
// tried: the last try; error: why the last try failed; v: the kind of copy (COPY), an older kind is fetched whole once.
export type Copy = { at?: string; ok?: string; error?: string; tried?: string; v?: number; env?: string };
// 6: with pinned; 5: with snoozedAt, questionAt and failedAt (when a snoozed thread wakes); 4: with modelKey (account, model, effort); 3: with each thread's model and snooze; 2: the sidebar's threads from T3's database (1 came through the CLI, with
// delegated threads and without some others)
const COPY = 6;
export type Mirror = { machines: Record<string, Copy>; threads: Record<string, Thread>; at?: string };
// v: the kind of copy the machine made (COPY when it read its database); missing from a machine still on older code.
// env: the machine's T3 environment id, for a link to a thread (https://app.t3.codes/threads/<env>/<id>, as T3 copies it)
type Snapshot = { at: string; projects: Project[]; ids: string[]; threads: Thread[]; unchanged?: boolean; v?: number; env?: string };

const run = (cmd: string, args: string[], timeoutMs = 60_000) =>
  new Promise<string>((resolve, reject) => {
    execFile(cmd, args, { maxBuffer: 256 << 20, timeout: timeoutMs }, (e, out, err) =>
      e ? reject(new Error(`${cmd} ${args[0]}: ${String(err).trim() || e.message}`)) : resolve(out));
  });
const sql = async <T,>(query: string) => JSON.parse((await run("sqlite3", ["-json", `file:${DB}?mode=ro`, query])) || "[]") as T[];
const q = (s: string) => `'${s.replace(/'/g, "''")}'`;

// The `t3` CLI: on PATH on asus, in ~/.local/bin on dell and e540, in ~/.t3/bin on x270.
export const t3bin = () => process.env.PATH?.split(":").some((d) => existsSync(join(d, "t3"))) ? "t3" : [join(HOME, ".local/bin/t3"), join(HOME, ".t3/bin/t3")].find(existsSync) ?? "t3";

// T3's projects. The `t3` CLI has no project list, so the project roots come from T3's own database, opened
// read-only (`fallback` when that fails, e.g. after T3 renames its tables).
export const t3Projects = async (fallback: Record<string, string> = {}) => {
  try {
    const rows = await sql<Project>("select title, workspace_root as path from projection_projects where deleted_at is null order by updated_at desc");
    if (rows.length) return rows.filter((r) => existsSync(r.path));
  } catch { /* below */ }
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
  (JSON.parse(await run(t3bin(), ["thread", "list", "--project", path, "--json"])) as Row[]).filter((r) => !r.parentThreadId);

const MAX_TEXT = 6000; // one message in the mirror; the rest is on its machine
const MESSAGES = 12; // the latest messages of each thread
const FIRST_DAYS = 30; // the copy holds the threads changed in this many days

// The threads T3 shows in its sidebar: not archived or deleted, not a subagent, side chat, workflow step, delegated
// child or a thread handed off to another machine (T3's own rule for its message search), and no child threads.
const VISIBLE = `t.deleted_at is null and t.archived_at is null and json_valid(t.payload_json)
  and json_extract(t.payload_json, '$.lineage.parentThreadId') is null
  and json_extract(t.payload_json, '$.lineage.relationshipToParent') is not 'subagent'
  and json_extract(t.payload_json, '$.lineage.sideChat') is not 1
  and json_extract(t.payload_json, '$.lineage.workflowStep') is not 1
  and json_type(t.payload_json, '$.delegatedFrom') is not 'object'
  and json_extract(t.payload_json, '$.handoff.state') is not 'departed'`;

const described = (json: string | null) => {
  try {
    const sel = json ? JSON.parse(json) as Parameters<typeof modelLabel>[0] : undefined;
    const model = modelLabel(sel), provider = providerOf(sel?.instanceId), modelKey = sel?.model ? keyOf(sel) : undefined;
    return { ...(model ? { model } : {}), ...(provider ? { provider } : {}), ...(modelKey ? { modelKey } : {}) };
  } catch { return {}; }
};

// Straight from T3's database: one query of milliseconds instead of a `t3` process per project and thread (the first
// copy of asus took 57 s that way), and it works where the CLI cannot (x270's desktop T3 refuses a CLI of another
// version while it runs).
const fromDatabase = async (from: string, keepFrom: string) => {
  const rows = await sql<{ id: string; project: string; title: string; updatedAt: string; status: string | null; waiting: number; settled: number; pinned: number;
    selection: string | null; snoozedUntil: string | null; snoozedAt: string | null; questionAt: string | null; failedAt: string | null }>(`
    select t.thread_id id, coalesce(p.title, '') project, t.title, t.updated_at updatedAt,
      (select r.status from orchestration_v2_projection_runs r where r.thread_id = t.thread_id order by r.ordinal desc limit 1) status,
      exists(select 1 from orchestration_v2_projection_runtime_requests x where x.thread_id = t.thread_id and x.status not in ('resolved', 'cancelled')) waiting,
      json_extract(t.payload_json, '$.settledOverride') is 'settled' settled,
      json_extract(t.payload_json, '$.pinnedAt') is not null pinned,
      json_extract(t.payload_json, '$.modelSelection') selection, json_extract(t.payload_json, '$.snoozedUntil') snoozedUntil,
      json_extract(t.payload_json, '$.snoozedAt') snoozedAt,
      (select max(x.created_at) from orchestration_v2_projection_runtime_requests x where x.thread_id = t.thread_id and x.status not in ('resolved', 'cancelled')) questionAt,
      (select case when r.status = 'failed' then r.completed_at end from orchestration_v2_projection_runs r where r.thread_id = t.thread_id order by r.ordinal desc limit 1) failedAt
    from orchestration_v2_projection_threads t left join projection_projects p on p.project_id = t.project_id
    where ${VISIBLE} and t.updated_at > ${q(keepFrom)}`);
  const changed = rows.filter((r) => r.updatedAt > from);
  const messages = changed.length ? await sql<{ thread: string; role: string; text: string }>(`
    select thread, role, text from (
      select m.thread_id thread, m.role, substr(json_extract(m.payload_json, '$.text'), 1, ${MAX_TEXT + 1}) text, m.created_at,
        row_number() over (partition by m.thread_id order by m.created_at desc) n
      from orchestration_v2_projection_messages m
      where m.thread_id in (${changed.map((r) => q(r.id)).join(",")}) and m.role in ('user', 'assistant')
        and json_extract(m.payload_json, '$.text') is not null and json_extract(m.payload_json, '$.text') != '')
    where n <= ${MESSAGES} order by created_at`) : [];
  const threads = changed.map((r): Thread => ({
    id: r.id, project: r.project, title: r.title, status: r.status ?? "idle", waiting: !!r.waiting, settled: !!r.settled, updatedAt: r.updatedAt,
    ...(r.pinned ? { pinned: true } : {}), ...described(r.selection), ...(r.snoozedUntil ? { snoozedUntil: r.snoozedUntil } : {}),
    ...(r.snoozedAt ? { snoozedAt: r.snoozedAt } : {}), ...(r.questionAt ? { questionAt: r.questionAt } : {}), ...(r.failedAt ? { failedAt: r.failedAt } : {}),
    messages: messages.filter((m) => m.thread === r.id).map((m) => ({ role: m.role, text: m.text.length > MAX_TEXT ? `${m.text.slice(0, MAX_TEXT)}…` : m.text })),
  }));
  return { ids: rows.map((r) => r.id), threads };
};

// Through the `t3` CLI, when the database cannot be read (T3 changed its tables).
const fromCli = async (projects: Project[], from: string, keepFrom: string) => {
  const lists = await pool(projects, 4, (p) => listThreads(p.path).catch(() => [] as Row[]));
  const rows = lists.flatMap((l, i) => l.map((r) => ({ ...r, project: projects[i]!.title })));
  const threads = await pool(rows.filter((r) => r.updatedAt > from), 4, async (r): Promise<Thread> => {
    let messages: Msg[] = [];
    try {
      const shown = JSON.parse(await run(t3bin(), ["thread", "show", r.threadId, "--messages", String(MESSAGES), "--json"])) as { messages?: Msg[] };
      messages = (shown.messages ?? []).map((m) => ({ role: m.role, text: m.text.length > MAX_TEXT ? `${m.text.slice(0, MAX_TEXT)}…` : m.text }));
    } catch { /* the thread went away meanwhile */ }
    return {
      id: r.threadId, project: r.project, title: r.title, status: r.status, waiting: r.waitingForInput,
      settled: r.settled ?? false, updatedAt: r.updatedAt, messages,
    };
  });
  return { ids: rows.filter((r) => r.updatedAt > keepFrom).map((r) => r.threadId), threads };
};

// This machine's threads changed since `since` (all of the last FIRST_DAYS days without it) and the ids of all its
// threads in those days, so the copy drops the ones archived or deleted since.
export const snapshot = async (since?: string): Promise<Snapshot> => ({ ...(await snapshotOf(since)), ...environment() });
const environment = () => { try { return { env: readFileSync(join(HOME, ".t3/userdata/environment-id"), "utf8").trim() }; } catch { return {}; } };
const snapshotOf = async (since?: string): Promise<Snapshot> => {
  const at = new Date().toISOString();
  const keepFrom = new Date(Date.now() - FIRST_DAYS * 86400_000).toISOString();
  const from = since ?? keepFrom;
  try {
    // Has any thread changed since then? Nothing to send when not.
    if (since && !(await sql<{ n: number }>(`select count(*) n from orchestration_v2_projection_threads where updated_at > ${q(since)}`))[0]?.n)
      return { at: since, projects: [], ids: [], threads: [], unchanged: true, v: COPY };
    const projects = await t3Projects();
    return { at, projects, ...(await fromDatabase(from, keepFrom)), v: COPY };
  } catch {
    const projects = await t3Projects();
    return { at, projects, ...(await fromCli(projects, from, keepFrom)), v: 1 };
  }
};

// The full id of a thread of this machine from its short id (the gateway asks other machines with `mesh najdi`).
export const findThread = async (short: string) => {
  try {
    const rows = await sql<{ id: string }>(`select thread_id id from orchestration_v2_projection_threads where deleted_at is null and thread_id like ${q(`%${short.replace(/[^0-9a-f]/g, "")}%`)} order by updated_at desc`);
    return rows.find((r) => shortId(r.id) === short)?.id;
  } catch {
    for (const p of await t3Projects()) {
      const hit = (await listThreads(p.path).catch(() => [])).find((t) => shortId(t.threadId) === short);
      if (hit) return hit.threadId;
    }
    return undefined;
  }
};

// x270

export const loadMirror = (): Mirror => {
  let m: Partial<Mirror> = {};
  try { m = JSON.parse(readFileSync(MIRROR, "utf8")) as Partial<Mirror>; } catch { /* none yet */ }
  // A copy from before 2026-12-12 held asus alone.
  return { machines: m.machines ?? (m.at ? { [GATEWAY_MACHINE]: { at: m.at } } : {}), threads: m.threads ?? {} };
};

export const saveMirror = (m: Mirror) => {
  mkdirSync(join(HOME, ".local/state/mesh"), { recursive: true });
  writeFileSync(`${MIRROR}.tmp`, JSON.stringify(m));
  renameSync(`${MIRROR}.tmp`, MIRROR); // mesh app and mesh auto both write it: never half a file
};

// What came over the radio, kept until the next copy from its machine (which has it too).
// A change of a thread's state that came over the radio (settled), kept until the copy brings T3's own.
// `null` removes the thread (archived).
export const patchThread = (threadId: string, patch: Partial<Thread> | null) => {
  const m = loadMirror();
  const t = m.threads[threadId];
  if (t && patch) Object.assign(t, patch);
  if (t && !patch) delete m.threads[threadId];
  if (t) saveMirror(m);
  return m;
};

export const addMessage = (threadId: string, msg: Msg, stub?: Partial<Thread>) => {
  const m = loadMirror();
  const t = (m.threads[threadId] ??= {
    id: threadId, project: "", title: "", status: "?", waiting: false, settled: false, messages: [], ...stub,
    updatedAt: new Date().toISOString(),
  });
  t.messages.push({ ...msg, at: new Date().toISOString() });
  t.updatedAt = new Date().toISOString();
  if (stub?.status) t.status = stub.status;
  if (stub && "waiting" in stub) t.waiting = !!stub.waiting; // a reply says whether it still asks him something
  if (stub?.questionAt) t.questionAt = stub.questionAt;
  if (stub?.failedAt) t.failedAt = stub.failedAt;
  saveMirror(m);
  return m;
};

// One machine's changes: its own directly, another's over ssh.
const fetchSnapshot = async (machine: string, since?: string): Promise<Snapshot> => {
  if (machine === thisMachine()) return snapshot(since);
  const out = await new Promise<string>((resolve, reject) => {
    const p = spawn("ssh", ["-o", "BatchMode=yes", "-o", "ConnectTimeout=10", machine,
      `$HOME/.local/bin/mesh zrkadlo${since ? ` --since ${since}` : ""}`], { stdio: ["ignore", "pipe", "pipe"] });
    let o = "", e = "";
    p.stdout.on("data", (d: Buffer) => (o += d));
    p.stderr.on("data", (d: Buffer) => (e += d));
    const timer = setTimeout(() => p.kill(), 10 * 60_000);
    p.on("close", (code) => { clearTimeout(timer); code === 0 ? resolve(o) : reject(new Error(e.trim().split("\n").at(-1) || `ssh exit ${code}`)); });
  });
  return JSON.parse(out) as Snapshot;
};

// Fetches the changes of every machine at once and merges them. A machine out of reach keeps its threads from the
// last copy. Threads that came only over the radio (`mesh:<short id>[@machine]`) give way to the real ones.
export const sync = async () => {
  const before = loadMirror();
  // Only changes when this machine's copy is whole: of this kind and its threads still there.
  const results = await Promise.allSettled(MACHINES.map((machine) => {
    const c = before.machines[machine];
    const has = Object.values(before.threads).some((t) => machineOf(t) === machine && !t.id.startsWith("mesh:"));
    return fetchSnapshot(machine, has && c?.v === COPY ? c.at : undefined);
  }));
  const m = loadMirror(); // again: mesh app may have added a message meanwhile
  let changed = 0, dirty = false;
  const now = new Date().toISOString();
  results.forEach((r, i) => {
    const machine = MACHINES[i]!;
    const copy = (m.machines[machine] ??= {});
    copy.tried = now;
    dirty = true;
    if (r.status === "rejected") { copy.error = r.reason instanceof Error ? r.reason.message : String(r.reason); return; }
    delete copy.error;
    copy.ok = now;
    const snap = r.value;
    if (snap.env) copy.env = snap.env;
    if (snap.unchanged) return;
    const keep = new Set(snap.ids);
    for (const [id, t] of Object.entries(m.threads)) if (machineOf(t) === machine && !id.startsWith("mesh:") && !keep.has(id)) delete m.threads[id];
    for (const t of snap.threads) m.threads[t.id] = { ...t, machine };
    // A thread started over the radio is in T3 before its first reply makes its stub: a stub older than this copy
    // (a minute for the clocks of the two machines) that T3 no longer lists was archived or deleted there.
    const shorts = new Set(snap.ids.map((id) => shortId(id)));
    const before = new Date(Date.parse(snap.at) - 60_000).toISOString();
    for (const [id, t] of Object.entries(m.threads)) if (id.startsWith("mesh:") && machineOf(t) === machine && !shorts.has(shortId(id)) && t.updatedAt < before) delete m.threads[id];
    copy.at = snap.at;
    copy.v = snap.v ?? 0; // what the machine made, so one on older code is fetched whole again once it is updated
    changed += snap.threads.length;
  });
  for (const t of Object.values(m.threads)) if (!t.id.startsWith("mesh:")) delete m.threads[stubId(shortId(t.id), machineOf(t))];
  // A machine with no changes sends nothing, so the copy itself lets go of what is older than FIRST_DAYS.
  const keepFrom = new Date(Date.now() - FIRST_DAYS * 86400_000).toISOString();
  for (const [id, t] of Object.entries(m.threads)) if (t.updatedAt <= keepFrom) delete m.threads[id];
  if (dirty) saveMirror(m);
  return { changed, total: Object.keys(m.threads).length, machines: m.machines };
};
