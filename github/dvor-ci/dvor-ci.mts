#!/usr/bin/env bun
// dvor-ci: CI jobs of Karchi's repos run on whichever of e540, dell and asus has room, not always on asus.
//
//   dvor-ci sluzba   the dispatcher (user service dvor-ci on dell): every 15 s it looks in every repo of Gooder24 for
//                    queued jobs with `runs-on: dvor` and starts a one-job (JIT) runner for each on the least loaded
//                    machine; `runs-on: dvor-<stroj>` pins a job to that machine
//   dvor-ci [stav]   each machine's load, free memory, running jobs, and where the next job would go
//
// A machine takes jobs once `github/dvor-ci/dvor-runner.sh <stroj>` has set it up. A job no machine has room for
// waits in GitHub's queue until one does. A job from a fork's pull request never comes here: the workflows send it to
// GitHub's machines, the dispatcher skips it, and the runner's hook reject-forks.sh would fail it.
import { spawn, spawnSync } from "node:child_process";
import { lstatSync, mkdirSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { MIN_MB, preco, type Stav, vyber } from "./vyber";

const sshMuxOpts = (): string[] => {
  const base = process.env.XDG_RUNTIME_DIR;
  const uid = process.getuid?.();
  if (!base && uid === undefined) return [];
  const dir = base ? `${base}/ssh-cm` : `${tmpdir()}/ssh-cm-${uid}`;
  try {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const st = lstatSync(dir);
    if (!st.isDirectory() || (uid !== undefined && st.uid !== uid) || (st.mode & 0o077) !== 0) return [];
  } catch {
    return [];
  }
  return [
    "-o", "ControlMaster=auto", "-o", `ControlPath=${dir}/%C`, "-o", "ControlPersist=120",
    "-o", "ServerAliveInterval=5", "-o", "ServerAliveCountMax=2",
  ];
};
const SSH_OPTS = ["-o", "BatchMode=yes", "-o", "ConnectTimeout=10", ...sshMuxOpts()];

async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (let i = next++; i < items.length; i = next++) out[i] = await fn(items[i]!);
  }));
  return out;
}

const OWNER = "Gooder24";
// Every repo of his own takes part (a new one too, once its jobs say runs-on: dvor), except forks, archived ones and
// the eSYST work repos, which keep their own runners.
const VYNECHAT = ["enex-crz-email-mvp"];
const LABEL = "dvor";
// Order is the preference on a tie: the idle machines before asus, which runs the services and heavy builds.
const STROJE = [
  { stroj: "e540", max: 1 },
  { stroj: "dell", max: 1 },
  { stroj: "asus", max: 2 },
] as const;
const JOB = "/usr/local/lib/github-runner/dvor-job";
const IDLE_MS = 10 * 60_000; // a runner that took no job by then is removed, and the job gets a new one

const local = (stroj: string) => hostname().startsWith(stroj === "e540" ? "thinkpad-e540" : stroj);
const sh = (stroj: string, cmd: string, input?: string) => {
  const r = local(stroj)
    ? spawnSync("sh", ["-c", cmd], { encoding: "utf8", input, timeout: 60_000 })
    : spawnSync("ssh", [...SSH_OPTS, stroj, cmd], { encoding: "utf8", input, timeout: 60_000 });
  return { ok: r.status === 0, out: `${r.stdout ?? ""}`.trim(), err: `${r.stderr ?? ""}`.trim() };
};
const shAsync = (stroj: string, cmd: string): Promise<{ ok: boolean; out: string; err: string }> =>
  new Promise((resolve) => {
    const [bin, args] = local(stroj) ? ["sh", ["-c", cmd]] : ["ssh", [...SSH_OPTS, stroj, cmd]];
    const child = spawn(bin, args, { stdio: ["ignore", "pipe", "pipe"] });
    let out = "", err = "", done = false;
    child.stdout.setEncoding("utf8").on("data", (d: string) => { out += d; });
    child.stderr.setEncoding("utf8").on("data", (d: string) => { err += d; });
    const timer = setTimeout(() => { if (!done) child.kill("SIGKILL"); }, 60_000);
    const finish = (code: number | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve({ ok: code === 0, out: out.trim(), err: err.trim() });
    };
    child.on("error", (e) => { err += e.message; finish(1); });
    child.on("close", finish);
  });

const PROBE = `nproc; cut -d' ' -f1 /proc/loadavg; awk '/MemAvailable/{print int($2/1024)}' /proc/meminfo;
systemctl list-units 'dvor-ci-*' --no-legend --plain --state=active | wc -l; test -x ${JOB} && echo ok`;
const stav = async (stroj: string, max: number): Promise<Stav> => {
  const r = await shAsync(stroj, PROBE);
  const [vlakna, load, volneMB, joby, ok] = r.out.split("\n");
  return { stroj, max, vlakna: Number(vlakna), load: Number(load), volneMB: Number(volneMB), joby: Number(joby), pripraveny: r.ok && ok === "ok" };
};
// A machine whose launcher failed (full disk, broken runner) gets no job for a while, so the job goes to another one.
const PAUZA_MS = 5 * 60_000;
const pauza = new Map<string, number>(); // machine → until when
const stavy = async () =>
  Promise.all(STROJE.map(async ({ stroj, max }) => ({ ...(await stav(stroj, max)), ...((pauza.get(stroj) ?? 0) > Date.now() ? { pripraveny: false, pauza: true } : {}) })));

// GitHub REST with ETags: an unchanged list answers 304, which does not count against the hourly limit. A request
// that fails on the way (no network, cut body) is status 0 or no body, so one repo's outage holds back only its own work.
const token = spawnSync("gh", ["auth", "token"], { encoding: "utf8" }).stdout.trim();
const cache = new Map<string, { etag: string; body: unknown }>();
const gh = async <T,>(path: string, init: { method?: string; body?: unknown; fresh?: boolean } = {}): Promise<{ status: number; body: T }> => {
  const url = `https://api.github.com/${path}`;
  const cached = !init.method && !init.fresh;
  const hit = cached ? cache.get(url) : undefined;
  const res = await fetch(url, {
    method: init.method ?? "GET",
    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", ...(hit ? { "If-None-Match": hit.etag } : {}) },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    signal: AbortSignal.timeout(30_000), // a request that hangs would stop every repo's round
  }).catch(() => undefined);
  if (!res) return { status: 0, body: undefined as T };
  if (res.status === 304 && hit) return { status: 200, body: hit.body as T };
  const body = (res.status === 204 ? undefined : await res.json().catch(() => undefined)) as T;
  const etag = res.headers.get("etag");
  if (cached && etag && res.ok && body !== undefined) cache.set(url, { etag, body });
  return { status: res.status, body };
};

type Repo = { name: string; fork: boolean; archived: boolean };
let poslednyZoznam: string[] = [];
const repos = async () => {
  const mena: string[] = [];
  for (let page = 1; ; page++) {
    const r = await gh<Repo[]>(`user/repos?affiliation=owner&per_page=100&page=${page}`);
    if (r.status !== 200 || !Array.isArray(r.body)) return poslednyZoznam; // GitHub did not answer: the last list stands
    mena.push(...r.body.filter((x) => !x.fork && !x.archived && !VYNECHAT.includes(x.name)).map((x) => x.name));
    if (r.body.length < 100) return (poslednyZoznam = mena);
  }
};

type Run = { id: number; head_repository: { full_name: string } | null };
type Job = { id: number; status: string; labels: string[]; name: string };
type Jit = { runner: { id: number }; encoded_jit_config: string };

// Where a job may run: a machine's name when pinned (dvor-asus, also next to dvor), "" anywhere (runs-on: dvor),
// undefined when it is not ours.
const kam = (j: Job) =>
  STROJE.find((m) => j.labels.includes(`${LABEL}-${m.stroj}`))?.stroj ?? (j.labels.includes(LABEL) ? "" : undefined);

// The repo's queued jobs for us; `uplne` is false when a read failed or a full page may have more behind it (more than
// 50 runs waiting: the newer ones get runners as the first go), so a job missing from the list may still be queued.
const queuedJobs = async (repo: string) => {
  const runs: Run[] = [];
  let uplne = true;
  for (const status of ["queued", "in_progress"]) {
    const r = await gh<{ workflow_runs: Run[] }>(`repos/${OWNER}/${repo}/actions/runs?status=${status}&per_page=50`);
    if (r.status === 200 && Array.isArray(r.body?.workflow_runs)) runs.push(...r.body.workflow_runs);
    if (!(r.status === 200 && Array.isArray(r.body?.workflow_runs) && r.body.workflow_runs.length < 50)) uplne = false;
  }
  // GitHub's status filter sometimes leaves out a run that is queued (partsheet PR #8, 2026-12-07: the run and its job
  // queued for minutes, `?status=queued` empty), so the newest runs are read without it too
  const r = await gh<{ workflow_runs: (Run & { status: string })[] }>(`repos/${OWNER}/${repo}/actions/runs?per_page=10`);
  if (r.status === 200 && Array.isArray(r.body?.workflow_runs))
    runs.push(...r.body.workflow_runs.filter((x) => (x.status === "queued" || x.status === "in_progress") && !runs.some((y) => y.id === x.id)));
  const jobs: Job[] = [];
  for (const run of runs.filter((r) => r.head_repository?.full_name === `${OWNER}/${repo}`)) {
    const r = await gh<{ jobs: Job[] }>(`repos/${OWNER}/${repo}/actions/runs/${run.id}/jobs?filter=latest&per_page=100`);
    if (r.status === 200 && Array.isArray(r.body?.jobs)) jobs.push(...r.body.jobs.filter((j) => j.status === "queued" && kam(j) !== undefined));
    if (!(r.status === 200 && Array.isArray(r.body?.jobs) && r.body.jobs.length < 100)) uplne = false;
  }
  return { jobs, uplne };
};

const log = (msg: string) => console.log(msg);
// by job id; a runner found busy after a restart, by minus its runner id
const started = new Map<number, { repo: string; runner: number; name: string; stroj: string; at: number }>();

// Takes a runner away on GitHub and stops its unit on the machine. What fails (GitHub refuses, the machine does not
// answer) waits in `zrusit` and is tried again every tick. `prec`: GitHub no longer has it, so it can take no job.
type Zrus = { repo: string; runner: number; name: string; stroj: string };
const zrusit = new Map<number, Zrus & { preco: string }>(); // by runner id; `preco` is logged when it changes
const zrus = async (x: Zrus) => {
  const status = await gh(`repos/${OWNER}/${x.repo}/actions/runners/${x.runner}`, { method: "DELETE" }).then((r) => r.status, () => 0);
  const unit = `dvor-ci-${x.name}.service`;
  const prec = status === 204 || status === 404;
  const ok = prec && sh(x.stroj, `sudo systemctl stop ${unit} 2>/dev/null; ! systemctl is-active -q ${unit}`).ok;
  if (ok) zrusit.delete(x.runner);
  else {
    const preco = prec ? `je z GitHubu preč, ale ${x.stroj} ho zatiaľ nezastavil` : `sa zatiaľ nedal odstrániť (GitHub ${status})`;
    if (zrusit.get(x.runner)?.preco !== preco) log(`${x.repo}: runner ${x.name} ${preco}, skúsim znova`);
    zrusit.set(x.runner, { repo: x.repo, runner: x.runner, name: x.name, stroj: x.stroj, preco });
  }
  return { ok, prec };
};

// Runners an earlier run started and that still wait are unknown to this one: take them away, so their jobs get new
// ones. A repo starts no runner until GitHub lists its runners and has none of those left, so the sweep never meets
// one of this run's own and a leftover never takes a job of it.
const zostatky = new Set<string>();
const znamy = new Set<string>(); // repos seen so far; a new one is swept before its first job
const zrusZostatky = async () => {
  for (const repo of zostatky) {
    const runners: { id: number; name: string; busy: boolean }[] = [];
    let chyba: number | undefined; // status of a page that did not read (200 with a cut body included)
    for (let page = 1; ; page++) {
      const r = await gh<{ runners: typeof runners }>(`repos/${OWNER}/${repo}/actions/runners?per_page=100&page=${page}`, { fresh: true });
      if (r.status !== 200 || !Array.isArray(r.body?.runners)) { chyba = r.status; break; }
      runners.push(...r.body.runners);
      if (r.body.runners.length < 100) break;
    }
    if (chyba !== undefined) { log(`${repo}: zoznam runnerov sa nenačítal (${chyba}), jeho úlohy počkajú`); continue; }
    let cisto = true;
    for (const x of runners) {
      const stroj = STROJE.find((m) => x.name.startsWith(`dvor-${m.stroj}-`))?.stroj;
      if (!stroj) continue;
      // A job running since before a restart still counts for its repo's one runner per machine.
      if (x.busy) { started.set(-x.id, { repo, runner: x.id, name: x.name, stroj, at: Date.now() }); continue; }
      if ((await zrus({ repo, runner: x.id, name: x.name, stroj })).prec) log(`${repo}: čakajúci runner ${x.name} z minulého behu odstránený`);
      else cisto = false;
    }
    if (cisto) zostatky.delete(repo);
  }
};

const start = async (repo: string, job: Job, s: Stav, pin?: string) => {
  // Unique per launch, so a relaunch of the same job never shares a unit or folder with a runner still being cleaned up.
  const name = `dvor-${s.stroj}-${job.id}-${Date.now().toString(36)}`;
  const jit = await gh<Jit>(`repos/${OWNER}/${repo}/actions/runners/generate-jitconfig`, {
    method: "POST",
    // A runner carries only what its job asks for (GitHub gives a job a runner with every label of its runs-on): a free
    // job's runner just `dvor`, so it never takes a pinned job of its repo from under that job's own runner.
    body: { name, runner_group_id: 1, labels: pin ? job.labels.filter((l) => l === LABEL || l === `${LABEL}-${pin}`) : [LABEL], work_folder: "_work" },
  });
  if (jit.status !== 201 || !jit.body?.encoded_jit_config) return log(`${repo} „${job.name}“: GitHub nedal runner (${jit.status} ${JSON.stringify(jit.body)})`);
  const r = sh(s.stroj, `sudo ${JOB} ${name}`, jit.body.encoded_jit_config);
  if (!r.ok) {
    await zrus({ repo, runner: jit.body.runner.id, name, stroj: s.stroj });
    s.pripraveny = false;
    s.pauza = true;
    pauza.set(s.stroj, Date.now() + PAUZA_MS);
    return log(`${repo} „${job.name}“: ${s.stroj} runner nespustil, 5 min mu úlohy nedám: ${r.err || r.out}`);
  }
  log(`${repo} „${job.name}“ → ${s.stroj} (load ${s.load}/${s.vlakna}, ${s.volneMB} MB voľných)`);
  s.joby++;
  s.volneMB -= MIN_MB; // the job's memory is not in the snapshot yet
  started.set(job.id, { repo, runner: jit.body.runner.id, name, stroj: s.stroj, at: Date.now() });
};

// A runner GitHub no longer knows ran its job and is gone; one still idle after IDLE_MS is removed.
const uprac = async () => {
  for (const [id, x] of started) {
    if (Date.now() - x.at < 60_000) continue;
    const r = await gh<{ busy: boolean }>(`repos/${OWNER}/${x.repo}/actions/runners/${x.runner}`, { fresh: true });
    if (r.status === 404) started.delete(id);
    else if (r.status === 200 && r.body?.busy === false && Date.now() - x.at > IDLE_MS && (await zrus(x)).ok) {
      started.delete(id);
      log(`${x.repo}: runner na ${x.stroj} za 10 min nevzal úlohu, odstránený`);
    }
  }
};

const caka = new Map<number, string>(); // job id → repo, for jobs whose wait is logged: once, `dvor-ci stav` shows why now
const tick = async () => {
  const vsetky = await repos();
  for (const repo of vsetky) if (!znamy.has(repo)) znamy.add(repo), zostatky.add(repo);
  await zrusZostatky();
  for (const x of [...zrusit.values()]) await zrus(x);
  let s: Stav[] | undefined;
  const videne = new Set<number>();
  const precitane = new Set<string>(); // repos whose queue read whole, so a job missing there is no longer queued
  // Read queues with bounded concurrency (5 repos at a time, ETag/304 stays light), then dispatch strictly sequentially.
  const activeRepos = vsetky.filter((r) => !zostatky.has(r));
  const polled = await mapLimit(activeRepos, 5, async (repo) => ({ repo, ...(await queuedJobs(repo)) }));
  for (const { repo, jobs, uplne } of polled) {
    if (uplne) precitane.add(repo);
    // Pinned jobs first: they have one machine, the others can take whichever is left.
    for (const job of [...jobs].sort((a, b) => Number(!kam(a)) - Number(!kam(b)))) {
      videne.add(job.id);
      if (started.has(job.id)) continue;
      s ??= await stavy();
      const pin = kam(job) || undefined;
      // One runner of a repo per machine: GitHub gives it any job of that repo, and two of them side by side can want the
      // same fixed port on 127.0.0.1 (kalendarix's Interface and axe-core jobs, both on 1420, 6 Dec).
      const repoTu = new Set([...started.values()].filter((x) => x.repo === repo).map((x) => x.stroj));
      const ciel = vyber(s.filter((x) => !repoTu.has(x.stroj)), pin);
      const dovod = (x: Stav) => (repoTu.has(x.stroj) ? `už robí úlohu z ${repo}` : preco(x));
      const msg = `${repo} „${job.name}“ čaká: ${s.filter((x) => !pin || x.stroj === pin).map((x) => `${x.stroj} ${dovod(x)}`).join(", ")}`;
      if (!ciel) { if (!caka.has(job.id)) log(msg), caka.set(job.id, repo); continue; }
      caka.delete(job.id);
      await start(repo, job, s.find((x) => x.stroj === ciel)!, pin);
    }
  }
  for (const [id, repo] of caka) if (precitane.has(repo) && !videne.has(id)) caka.delete(id); // started or cancelled
  await uprac();
};

if (!process.argv[2] || process.argv[2] === "stav") {
  const s = await stavy();
  for (const x of s) console.log(`${x.stroj}: load ${x.load}/${x.vlakna}, ${x.volneMB} MB voľných, úlohy ${x.joby}/${x.max} – ${preco(x)}`);
  console.log(`ďalšia úloha pôjde na: ${vyber(s) ?? "nikam, počká vo fronte GitHubu"}`);
} else if (process.argv[2] !== "sluzba") {
  console.error("použitie: dvor-ci [stav] | dvor-ci sluzba (dispečer, beží ako dvor-ci.service na delli)");
  process.exit(2);
} else {
  if (!token) throw new Error("gh nie je prihlásený (gh auth token)");
  log(`dvor-ci: repozitáre ${OWNER} okrem ${VYNECHAT.join(", ")} → ${STROJE.map((x) => x.stroj).join(", ")}`);
  for (;;) {
    await tick().catch((e: unknown) => log(`chyba: ${e instanceof Error ? e.message : String(e)}`));
    await Bun.sleep(15_000);
  }
}
