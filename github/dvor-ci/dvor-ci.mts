#!/usr/bin/env bun
// dvor-ci: CI jobs of Karchi's repos run on whichever of e540, dell and asus has room, not always on asus.
//
//   dvor-ci sluzba   the dispatcher (user service dvor-ci on dell): every 15 s it looks for queued jobs with
//                    `runs-on: dvor` in REPOS and starts a one-job (JIT) runner for each on the least loaded machine
//   dvor-ci [stav]   each machine's load, free memory, running jobs, and where the next job would go
//
// A machine takes jobs once `github/dvor-ci/dvor-runner.sh <stroj>` has set it up. A job no machine has room for
// waits in GitHub's queue until one does. A job from a fork's pull request never comes here: the workflows send it to
// GitHub's machines, the dispatcher skips it, and the runner's hook reject-forks.sh would fail it.
import { spawnSync } from "node:child_process";
import { hostname } from "node:os";
import { MIN_MB, preco, type Stav, vyber } from "./vyber";

const OWNER = "Gooder24";
// A repo moves here by changing its jobs' runs-on to the dvor line in github/SKILL.md and adding it to this list.
const REPOS = ["Karchi-skills.md", "weft"];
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
    : spawnSync("ssh", ["-o", "BatchMode=yes", "-o", "ConnectTimeout=10", stroj, cmd], { encoding: "utf8", input, timeout: 60_000 });
  return { ok: r.status === 0, out: `${r.stdout ?? ""}`.trim(), err: `${r.stderr ?? ""}`.trim() };
};

const PROBE = `nproc; cut -d' ' -f1 /proc/loadavg; awk '/MemAvailable/{print int($2/1024)}' /proc/meminfo;
systemctl list-units 'dvor-ci-*' --no-legend --plain --state=active | wc -l; test -x ${JOB} && echo ok`;
const stav = (stroj: string, max: number): Stav => {
  const r = sh(stroj, PROBE);
  const [vlakna, load, volneMB, joby, ok] = r.out.split("\n");
  return { stroj, max, vlakna: Number(vlakna), load: Number(load), volneMB: Number(volneMB), joby: Number(joby), pripraveny: r.ok && ok === "ok" };
};
const stavy = () => STROJE.map(({ stroj, max }) => stav(stroj, max));

// GitHub REST with ETags: an unchanged list answers 304, which does not count against the hourly limit. A request
// that fails on the way (no network, cut body) is status 0 or no body, so one repo's outage holds back only its own work.
const token = spawnSync("gh", ["auth", "token"], { encoding: "utf8" }).stdout.trim();
const cache = new Map<string, { etag: string; body: unknown }>();
const gh = async <T,>(path: string, init: { method?: string; body?: unknown; fresh?: boolean } = {}): Promise<{ status: number; body: T }> => {
  const url = `https://api.github.com/repos/${OWNER}/${path}`;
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

type Run = { id: number; head_repository: { full_name: string } | null };
type Job = { id: number; status: string; labels: string[]; name: string };
type Jit = { runner: { id: number }; encoded_jit_config: string };

const queuedJobs = async (repo: string) => {
  const runs: Run[] = [];
  for (const status of ["queued", "in_progress"]) {
    const r = await gh<{ workflow_runs: Run[] }>(`${repo}/actions/runs?status=${status}&per_page=50`);
    if (r.status === 200) runs.push(...(r.body?.workflow_runs ?? []));
  }
  const jobs: Job[] = [];
  for (const run of runs.filter((r) => r.head_repository?.full_name === `${OWNER}/${repo}`)) {
    const r = await gh<{ jobs: Job[] }>(`${repo}/actions/runs/${run.id}/jobs?filter=latest&per_page=100`);
    if (r.status === 200) jobs.push(...(r.body?.jobs ?? []).filter((j) => j.status === "queued" && j.labels.includes(LABEL)));
  }
  return jobs;
};

const log = (msg: string) => console.log(msg);
const started = new Map<number, { repo: string; runner: number; name: string; stroj: string; at: number }>(); // by job id

// Takes a runner away on GitHub and stops its unit on the machine. What fails (GitHub refuses, the machine does not
// answer) waits in `zrusit` and is tried again every tick.
type Zrus = { repo: string; runner: number; name: string; stroj: string };
const zrusit = new Map<number, Zrus>(); // by runner id
const zrus = async (x: Zrus) => {
  const status = await gh(`${x.repo}/actions/runners/${x.runner}`, { method: "DELETE" }).then((r) => r.status, () => 0);
  const unit = `dvor-ci-${x.name}.service`;
  const ok = (status === 204 || status === 404) && sh(x.stroj, `sudo systemctl stop ${unit} 2>/dev/null; ! systemctl is-active -q ${unit}`).ok;
  if (ok) zrusit.delete(x.runner);
  else if (!zrusit.has(x.runner)) zrusit.set(x.runner, x), log(`${x.repo}: runner ${x.name} sa zatiaľ nedal odstrániť (GitHub ${status}), skúsim znova`);
  return ok;
};

// Runners an earlier run started and that still wait are unknown to this one: take them away, so their jobs get new
// ones. Per repo until GitHub lists its runners once; that repo starts no runner before, so the sweep never meets its own.
const zostatky = new Set<string>(REPOS);
const zrusZostatky = async () => {
  for (const repo of zostatky) {
    const r = await gh<{ runners: { id: number; name: string; busy: boolean }[] }>(`${repo}/actions/runners?per_page=100`, { fresh: true });
    if (r.status !== 200 || !Array.isArray(r.body?.runners)) { log(`${repo}: zoznam runnerov sa nenačítal (${r.status}), jeho úlohy počkajú`); continue; }
    zostatky.delete(repo);
    for (const x of r.body.runners) {
      const stroj = STROJE.find((m) => x.name.startsWith(`dvor-${m.stroj}-`))?.stroj;
      if (stroj && !x.busy && (await zrus({ repo, runner: x.id, name: x.name, stroj }))) log(`${repo}: čakajúci runner ${x.name} z minulého behu odstránený`);
    }
  }
};

const start = async (repo: string, job: Job, s: Stav) => {
  // Unique per launch, so a relaunch of the same job never shares a unit or folder with a runner still being cleaned up.
  const name = `dvor-${s.stroj}-${job.id}-${Date.now().toString(36)}`;
  const jit = await gh<Jit>(`${repo}/actions/runners/generate-jitconfig`, {
    method: "POST",
    body: { name, runner_group_id: 1, labels: [LABEL, `dvor-${s.stroj}`], work_folder: "_work" },
  });
  if (jit.status !== 201 || !jit.body?.encoded_jit_config) return log(`${repo} „${job.name}“: GitHub nedal runner (${jit.status} ${JSON.stringify(jit.body)})`);
  const r = sh(s.stroj, `sudo ${JOB} ${name}`, jit.body.encoded_jit_config);
  if (!r.ok) {
    await zrus({ repo, runner: jit.body.runner.id, name, stroj: s.stroj });
    s.pripraveny = false;
    return log(`${repo} „${job.name}“: ${s.stroj} runner nespustil: ${r.err || r.out}`);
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
    const r = await gh<{ busy: boolean }>(`${x.repo}/actions/runners/${x.runner}`, { fresh: true });
    if (r.status === 404) started.delete(id);
    else if (r.status === 200 && r.body?.busy === false && Date.now() - x.at > IDLE_MS && (await zrus(x))) {
      started.delete(id);
      log(`${x.repo}: runner na ${x.stroj} za 10 min nevzal úlohu, odstránený`);
    }
  }
};

let waiting = "";
const tick = async () => {
  await zrusZostatky();
  for (const x of [...zrusit.values()]) await zrus(x);
  let s: Stav[] | undefined;
  for (const repo of REPOS.filter((r) => !zostatky.has(r))) {
    for (const job of await queuedJobs(repo)) {
      if (started.has(job.id)) continue;
      s ??= stavy();
      const kam = vyber(s);
      const msg = `${repo} „${job.name}“ čaká: ${s.map((x) => `${x.stroj} ${preco(x)}`).join(", ")}`;
      if (!kam) { if (msg !== waiting) log((waiting = msg)); continue; }
      await start(repo, job, s.find((x) => x.stroj === kam)!);
    }
  }
  await uprac();
};

if (!process.argv[2] || process.argv[2] === "stav") {
  const s = stavy();
  for (const x of s) console.log(`${x.stroj}: load ${x.load}/${x.vlakna}, ${x.volneMB} MB voľných, úlohy ${x.joby}/${x.max} – ${preco(x)}`);
  console.log(`ďalšia úloha pôjde na: ${vyber(s) ?? "nikam, počká vo fronte GitHubu"}`);
} else if (process.argv[2] !== "sluzba") {
  console.error("použitie: dvor-ci [stav] | dvor-ci sluzba (dispečer, beží ako dvor-ci.service na delli)");
  process.exit(2);
} else {
  if (!token) throw new Error("gh nie je prihlásený (gh auth token)");
  log(`dvor-ci: ${REPOS.join(", ")} → ${STROJE.map((x) => x.stroj).join(", ")}`);
  for (;;) {
    await tick().catch((e: unknown) => log(`chyba: ${e instanceof Error ? e.message : String(e)}`));
    await Bun.sleep(15_000);
  }
}
