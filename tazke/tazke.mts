#!/usr/bin/env node
// tazke: run a heavy command (typecheck, tests, lint, cargo check) on asus instead of this weak machine (Karchi, 2026-12-15).
//
//   tazke <command>        one argument is a shell string; several are quoted and joined
//
// Copies the git project of the current directory to asus ~/.cache/tazke/<machine>/<path> with rsync (only what git
// does not ignore, so node_modules and target stay on asus between runs), installs dependencies there when the
// lockfile changed, runs the command in the same subdirectory and returns its output and exit code. Files the command
// writes stay on asus, so a build whose output is needed here runs here. Copies unused for 7 days are deleted.
// Runs here instead on asus, with TAZKE_LOKALNE=1, or when asus does not answer within 5 s.
// Claude Code reaches it by itself: hooks/tazke-hook.mts rewrites such commands on x270, dell and e540.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, readFileSync } from "node:fs";
import { hostname, tmpdir } from "node:os";

const args = process.argv.slice(2);
if (!args.length) {
  console.error("použitie: tazke <príkaz>");
  process.exit(2);
}
const q = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`;
const cmd = args.length === 1 ? args[0] : args.map(q).join(" ");

const local = (why?: string): never => {
  if (why) console.error(`tazke: ${why}, spúšťam tu`);
  process.exit(spawnSync("bash", ["-c", cmd], { stdio: "inherit" }).status ?? 1);
};

const host = hostname();
if (host.startsWith("asus") || process.env.TAZKE_LOKALNE === "1") local();

const top = spawnSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" });
const root = top.status === 0 ? top.stdout.trim() : process.cwd();
const sub = process.cwd().slice(root.length);
const dir = `.cache/tazke/${host}/${root.replaceAll("/", "_")}`;
function sshMuxOpts(persist: number): string[] {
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
    "-o", "ControlMaster=auto", "-o", `ControlPath=${dir}/%C`, "-o", `ControlPersist=${persist}`,
    "-o", "ServerAliveInterval=5", "-o", "ServerAliveCountMax=2",
  ];
}
const ssh = ["-o", "BatchMode=yes", "-o", "ConnectTimeout=5", ...sshMuxOpts(180)];

const home = spawnSync("ssh", [...ssh, "asus", `mkdir -p ${q(dir)} && echo ~`], { encoding: "utf8" });
if (home.status !== 0) local("asus neodpovedá");
// rsync reads .gitignore but not its exceptions ("!scripts/schema.sql" after "*.sql"): they go first, as includes.
const ignore = `${root}/.gitignore`;
const kept = (existsSync(ignore) ? readFileSync(ignore, "utf8").split("\n") : [])
  .filter((l) => l.startsWith("!"))
  .map((l) => l.slice(1).trim())
  .map((p) => `--filter=+ ${p.slice(0, -1).includes("/") && !p.startsWith("/") ? "/" : ""}${p}`);
const sync = spawnSync(
  "rsync",
  ["-a", "--delete", ...kept, "--filter=:- .gitignore", "-e", `ssh ${ssh.join(" ")}`, `${root}/`, `asus:${dir}/`],
  { stdio: ["ignore", "ignore", "inherit"] },
);
if (sync.status !== 0) local("kopírovanie na asus zlyhalo");

// node_modules is git-ignored, so rsync neither sends nor deletes it; the marker inside says which lockfile it matches.
const script = `cd ${q(dir)} && touch . && { find ~/.cache/tazke -mindepth 2 -maxdepth 2 -mtime +7 -exec rm -rf {} + 2>/dev/null; true; }
for l in bun.lock bun.lockb pnpm-lock.yaml package-lock.json; do
  [ -f "$l" ] || continue
  if ! cmp -s "$l" node_modules/.tazke-lock; then
    case $l in bun*) bun install --frozen-lockfile ;; pnpm*) pnpm install --frozen-lockfile ;; *) npm ci ;; esac >&2 &&
      cp "$l" node_modules/.tazke-lock
  fi
  break
done
cd .${q(sub)} && ${cmd}`;

// ponytail: a killed tazke leaves the command running on asus until it ends; ssh -tt would stop it but mangles output.
const remote = `${home.stdout.trim()}/${dir}`;
const child = spawn("ssh", [...ssh, "asus", `bash -lc ${q(script)}`], { stdio: ["ignore", "pipe", "pipe"] });
// Paths in errors point at the copy on asus; show them as the files here.
child.stdout.on("data", (b: Buffer) => process.stdout.write(b.toString().replaceAll(remote, root)));
child.stderr.on("data", (b: Buffer) => process.stderr.write(b.toString().replaceAll(remote, root)));
child.on("close", (code) => process.exit(code ?? 1));
