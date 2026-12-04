#!/usr/bin/env bun
// sandbox: run code in a throwaway microVM (smolvm, KVM) that cannot reach this machine, its secrets or the tailnet.
//
//   sandbox check [DIR]                  the project's own check (its Smolfile) on a clean copy: only the files git
//                                        tracks or would add, no node_modules, no .env, nothing ignored
//   sandbox run [OPTIONS] [--] CMD...    any command on a copy of the current folder (default: no network)
//   sandbox shell [OPTIONS]              the same, interactive
//
// OPTIONS for run and shell:
//   --net               internet, but not the LAN, the tailnet or this machine's own ports
//   --allow HOST        only this host (repeatable; e.g. registry.npmjs.org, pypi.org, files.pythonhosted.org)
//   --image IMG         OCI image (default: debian:trixie-slim; oven/bun:1, node:24, python:3.13 …)
//   --mem MiB           memory cap (default 1536 on a machine with 4 GB, else 4096; the guest takes only what it uses)
//   --rw                work in the folder itself instead of a copy; its .git stays read-only
//
// The copy lives in ~/.cache/sandbox and is deleted afterwards, so nothing the code writes reaches the host
// unless --rw. Exit status: the command's. smolvm is installed on first use (pinned version, archive checksum verified).
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, totalmem } from "node:os";
import { basename, join, resolve } from "node:path";

const SMOLVM_VERSION = "1.38.3";
const SMOLVM = join(homedir(), ".local/bin/smolvm");

const die = (msg: string): never => {
  console.error(`sandbox: ${msg}`);
  process.exit(2);
};

const sh = (cmd: string, args: string[], opts: { cwd?: string; capture?: boolean } = {}) =>
  spawnSync(cmd, args, { cwd: opts.cwd, encoding: "utf8", stdio: opts.capture ? "pipe" : "inherit" });

const ensureSmolvm = () => {
  if (existsSync(SMOLVM)) return;
  if (!existsSync("/dev/kvm")) die("this machine has no /dev/kvm, so it cannot run microVMs");
  console.error(`sandbox: installing smolvm ${SMOLVM_VERSION} into ~/.smolvm (once)`);
  // Their installer, fetched live (the release tag has none); with --version it fetches that release and checks the
  // archive's sha256 against the release's checksums.sha256, then installs into ~/.smolvm and ~/.local/bin, no sudo.
  const url = "https://smolmachines.com/install.sh";
  const r = sh("bash", ["-c", `curl -fsSL '${url}' | bash -s -- --version ${SMOLVM_VERSION} --no-modify-path`]);
  if (r.status !== 0 || !existsSync(SMOLVM)) die("smolvm install failed");
};

// AGENTS.md: no heavy job with less than 2 GB available; a small VM still needs some room.
const checkMemory = (mem: number) => {
  const avail = Number(/MemAvailable:\s+(\d+)/.exec(readFileSync("/proc/meminfo", "utf8"))?.[1] ?? 0) / 1024;
  if (avail < Math.min(mem, 1024)) die(`only ${Math.round(avail)} MiB available (free -h); wait or use a smaller --mem`);
};

const defaultMem = () => (totalmem() < 6 * 1024 ** 3 ? 1536 : 4096);

// A clean copy: what `git ls-files` lists (tracked, plus new files .gitignore does not exclude). Outside git: the
// folder's regular files, folders and symlinks, but never the home folder or one above it (keys, T3, tokens).
const refuseHome = (src: string) => {
  const home = homedir();
  if (home === src || home.startsWith(`${src}/`) || src === "/") {
    die(`${src} is the home folder or above it; run sandbox in the folder of the code (a git repo or a small folder)`);
  }
};

const copyTree = (src: string) => {
  const home = homedir();
  const ls = sh("git", ["ls-files", "-co", "--exclude-standard", "-z"], { cwd: src, capture: true });
  if (ls.status !== 0) refuseHome(src);
  // Not /tmp: on Debian 13 that is RAM, and node_modules or target/ built inside would sit there.
  const cache = join(home, ".cache/sandbox");
  mkdirSync(cache, { recursive: true });
  const dst = mkdtempSync(join(cache, "copy-"));
  // Outside git nothing says what is secret: .env files stay out, as gitignore keeps them out of a repo's copy.
  const plain = (p: string) => {
    const st = lstatSync(p);
    if (basename(p).toLowerCase().startsWith(".env")) return false;
    return st.isFile() || st.isDirectory() || st.isSymbolicLink();
  };
  const present = (p: string) => {
    try {
      lstatSync(p); // a dangling symlink git tracks is still copied
      return true;
    } catch {
      return false; // deleted but not yet committed
    }
  };
  try {
    if (ls.status === 0) {
      for (const f of ls.stdout.split("\0").filter(Boolean)) {
        if (present(join(src, f))) cpSync(join(src, f), join(dst, f), { recursive: true, verbatimSymlinks: true });
      }
    } else {
      cpSync(src, dst, { recursive: true, verbatimSymlinks: true, filter: plain });
    }
  } catch (e) {
    rmSync(dst, { recursive: true, force: true });
    die(`copying ${src} failed: ${e instanceof Error ? e.message : String(e)}`);
  }
  return dst;
};

type Smolfile = {
  net?: boolean;
  memory?: number;
  network?: { allow_hosts?: string[]; allow_host_patterns?: string[]; allow_cidrs?: string[] };
};

// Only keys that cannot open the host: no volumes, [dev], [auth], [secrets], sockets, ports or private ranges.
const SAFE_KEYS = ["image", "entrypoint", "cmd", "env", "workdir", "user", "cpus", "memory", "net", "storage", "overlay", "init", "network"];
const SAFE_NETWORK_KEYS = ["allow_hosts", "allow_host_patterns", "allow_cidrs"];
const REGISTRY_REF =
  /^(?:[a-z0-9][a-z0-9.-]*(?::\d+)?\/)?[a-z0-9]+(?:[._-][a-z0-9]+)*(?:\/[a-z0-9]+(?:[._-][a-z0-9]+)*)*(?::\w[\w.-]{0,127})?(?:@sha256:[a-f0-9]{64})?$/;

// cleanup: the paths this run created (the copy, the checked Smolfile); never the folder of --rw.
const runVm = (args: string[], cleanup: string[]) => {
  const r = spawnSync(SMOLVM, args, { stdio: "inherit" });
  for (const p of cleanup) rmSync(p, { recursive: true, force: true });
  process.exit(r.status ?? 1);
};

const check = (dirArg?: string) => {
  const top = sh("git", ["rev-parse", "--show-toplevel"], { cwd: resolve(dirArg ?? "."), capture: true });
  const root = top.status === 0 ? top.stdout.trim() : resolve(dirArg ?? ".");
  const file = join(root, "Smolfile");
  if (!existsSync(file)) die(`${root} has no Smolfile; see ~/.work/karchi-skills/sandbox/SKILL.md for one`);
  const text = readFileSync(file, "utf8");
  const raw = Bun.TOML.parse(text) as Record<string, unknown>;
  // A project's check gets no host folders, keys, agent or private network: all it needs is in the copy or the image.
  const bad = [
    ...Object.keys(raw).filter((k) => !SAFE_KEYS.includes(k)),
    ...Object.keys((raw.network ?? {}) as object).filter((k) => !SAFE_NETWORK_KEYS.includes(k)).map((k) => `network.${k}`),
  ];
  if (bad.length) die(`a Smolfile for \`sandbox check\` may only use ${SAFE_KEYS.join(", ")}; not: ${bad.join(", ")}`);
  // smolvm takes an image starting with / or . as a host folder (or archive) for the VM's root: registry names only.
  if (raw.image !== undefined && (typeof raw.image !== "string" || !REGISTRY_REF.test(raw.image))) {
    die(`Smolfile image must be a registry image such as oven/bun:1, not ${JSON.stringify(raw.image)}`);
  }
  const sf = raw as Smolfile;
  const mem = sf.memory ?? defaultMem();
  checkMemory(mem);
  ensureSmolvm();
  const tree = copyTree(root);
  // smolvm reads the exact text checked above, from a file the VM never sees, not the project's file again.
  const checked = `${tree}.Smolfile`;
  writeFileSync(checked, text);
  const args = ["machine", "run", "-s", checked, "-v", `${tree}:/work`, "-w", "/work"];
  if (!sf.memory) args.push("--mem", String(mem));
  // Plain network in smolvm reaches the tailnet and this machine's Tailscale ports; this closes them.
  const net = sf.net || sf.network?.allow_hosts?.length || sf.network?.allow_host_patterns?.length || sf.network?.allow_cidrs?.length;
  if (net) args.push("--block-private");
  console.error(`sandbox: ${root} (clean copy) in a microVM by its Smolfile`);
  runVm(args, [tree, checked]);
};

const runOrShell = (argv: string[], interactive: boolean) => {
  let net = false, rw = false, image = "debian:trixie-slim", mem = defaultMem();
  const allow: string[] = [];
  let i = 0;
  for (; i < argv.length; i++) {
    const a = argv[i] ?? "";
    if (a === "--") { i++; break; }
    if (a === "--net") net = true;
    else if (a === "--rw") rw = true;
    else if (a === "--allow") allow.push(argv[++i] ?? die("--allow needs a host"));
    else if (a === "--image") image = argv[++i] ?? die("--image needs an image");
    else if (a === "--mem") mem = Number(argv[++i] ?? die("--mem needs MiB"));
    else if (a.startsWith("--")) die(`unknown option ${a}`);
    else break;
  }
  const cmd = argv.slice(i);
  if (!interactive && cmd.length === 0) die("run needs a command: sandbox run [OPTIONS] -- CMD...");
  checkMemory(mem);
  ensureSmolvm();
  const cwd = process.cwd();
  if (rw) refuseHome(cwd);
  // Only the top .git folder is mounted read-only. A .git file (worktree, submodule) or symlink, here or deeper,
  // could be pointed at a config the VM planted, which host git would then run: --rw refuses all of those.
  if (rw) {
    const top = join(cwd, ".git");
    const st = lstatSync(top, { throwIfNoEntry: false }); // lstat: a dangling symlink counts too
    if (st && !st.isDirectory()) die("--rw where .git is a file or symlink (worktree, submodule) is refused; run without --rw");
    const nested = sh("find", [cwd, "-mindepth", "2", "-name", ".git", "-print", "-quit"], { capture: true });
    if (nested.stdout.trim()) die(`--rw with a nested repo or submodule (${nested.stdout.trim()}) is refused; run without --rw`);
  }
  const tree = rw ? cwd : copyTree(cwd);
  const args = ["machine", "run", "--image", image, "--mem", String(mem), "-v", `${tree}:/work`, "-w", "/work"];
  if (rw && lstatSync(join(cwd, ".git"), { throwIfNoEntry: false })) args.push("-v", `${join(cwd, ".git")}:/work/.git:ro`);
  for (const h of allow) args.push("--allow-host", h);
  if (net || allow.length) args.push("--block-private");
  if (interactive) args.push("-it", "--", ...(cmd.length ? cmd : ["/bin/sh"]));
  else args.push("--", ...cmd);
  runVm(args, rw ? [] : [tree]);
};

const [sub, ...rest] = process.argv.slice(2);
if (sub === "check") check(rest[0]);
else if (sub === "run") runOrShell(rest, false);
else if (sub === "shell") runOrShell(rest, true);
else {
  console.log(readFileSync(import.meta.path, "utf8").split("\nimport")[0]!.replace(/^#!.*\n/, "").replace(/^\/\/ ?/gm, ""));
  process.exit(sub ? 2 : 0);
}
