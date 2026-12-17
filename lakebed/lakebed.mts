#!/usr/bin/env bun
// lakebed: the Lakebed CLI (small apps hosted free on *.lakebed.app) for agents, from any machine (skill lakebed).
//
//   lakebed init            starter app in the current folder (empty, or only hidden files, README, AGENTS.md)
//   lakebed deploy          puts the app of the current folder online and prints its address
//   lakebed <any command>   build, inspect, logs, db dump, deploy list, deploy terminate <id> --yes, auth status …
//
// The CLI is foreign code, so it runs only in `sandbox` (a microVM) on asus: the folder is copied there with rsync and
// only lakebed.json and .lakebed/deploy.json (which app the folder belongs to) come back, after init the starter files.
// With a token in ~/.config/lakebed/token on asus the apps belong to the account and do not expire; without it they
// are anonymous and expire after 7 days. `dev` and `auth login` need a port or a browser of the machine, which the VM has not.
// Exit status: the CLI's; 2 wrong usage, 1 asus does not answer.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir, hostname } from "node:os";
import { basename } from "node:path";

const args = process.argv.slice(2);
const [command] = args;
const die = (msg: string, code = 1): never => {
  console.error(`lakebed: ${msg}`);
  process.exit(code);
};
if (!command || command === "--help" || command === "-h") {
  console.log(readFileSync(import.meta.path, "utf8").split("\nimport")[0]!.replace(/^#!.*\n/, "").replace(/^\/\/ ?/gm, ""));
  process.exit(command ? 0 : 2);
}
if (["dev", "run-many", "new", "create", "clone"].includes(command) || (command === "auth" && args[1] === "login")) {
  die(`${args.slice(0, 2).join(" ")} tu nejde (CLI beží v sandboxe na asuse): novú appku sprav cez init, skúšaj ju nasadenú`, 2);
}
const root = process.cwd();
if (homedir() === root || homedir().startsWith(`${root}/`) || root === "/") die("spusti ma v priečinku appky, nie v domovskom", 2);
// Account commands (deploy list, deploy terminate <id>, logs <id>) work anywhere; outside an app its folder is not copied.
const isApp = existsSync("server/index.ts");
const publishes = command === "build" || (command === "deploy" && (!args[1] || args[1].startsWith("-")));
if (publishes && !isApp) die("tu nie je appka (chýba server/index.ts); začni cez lakebed init", 2);

const q = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`;
const here = hostname().startsWith("asus");
const ssh = ["-o", "BatchMode=yes", "-o", "ConnectTimeout=10"];
const onAsus = (script: string) =>
  spawnSync(...((here ? ["bash", ["-lc", script]] : ["ssh", [...ssh, "asus", `bash -lc ${q(script)}`]]) as [string, string[]]), {
    stdio: ["ignore", "inherit", "inherit"],
  }).status ?? 1;
const copy = (...a: string[]) =>
  spawnSync("rsync", ["-rt", "-e", `ssh ${ssh.join(" ")}`, ...a], { stdio: ["ignore", "ignore", "inherit"] }).status === 0;

// A new folder for every run: the VM can write anything into it, also a symlink to ~/.ssh in place of the app, so
// nothing is ever copied into a folder a VM has touched, and back only from a real folder (rsync -r skips links inside).
// The app sits one level down, under its own name (init names the app after its folder), beside npm's cache and the token.
const dir = `.cache/lakebed/${hostname()}-${crypto.randomUUID()}`;
const app = basename(root);
const there = `${here ? `${homedir()}/` : "asus:"}${dir}/${app}/`;
const skip = ["--exclude=.git", "--exclude=node_modules"];
const finish = (code: number, msg?: string): never => {
  onAsus(`chmod -R u+rwX ~/${q(dir)}; rm -rf ~/${q(dir)}`);
  if (msg) console.error(`lakebed: ${msg}`);
  process.exit(code);
};

// Folders of runs that were killed go after a day.
if (onAsus(`umask 077; mkdir -p ~/${q(`${dir}/${app}`)}; find ~/.cache/lakebed -mindepth 1 -maxdepth 1 -mtime +1 -exec rm -rf {} +; true`)) die("asus neodpovedá (stroj asus)");
const copies = isApp || command === "init";
if (copies && !copy(...skip, `${root}/`, there)) finish(1, "kopírovanie na asus zlyhalo");

// The VM has no stdin or env from outside, so the token goes in as a file that its first step deletes.
const inVm =
  'export HOME=/work/.home npm_config_update_notifier=false; if [ -f .token ]; then export LAKEBED_TOKEN="$(cat .token)"; rm .token; fi; ' +
  'cd "$0" && exec npx --yes lakebed@latest "$@"';
const cli = command === "init" ? [...args, "--no-git"] : args;
const status = onAsus(
  `umask 077; cd ~/${q(dir)} && { [ ! -f ~/.config/lakebed/token ] || cp ~/.config/lakebed/token .token; } && ` +
    `sandbox run --rw --net --image node:24 -- sh -c ${q(inVm)} ${q(app)} ${cli.map(q).join(" ")}; s=$?; ` +
    `[ -d ${q(app)} ] && [ ! -L ${q(app)} ] || { echo "lakebed: priečinok appky v sandboxe nie je priečinok, nič nekopírujem späť" >&2; exit 99; }; exit $s`,
);
if (status === 99) finish(1);

const back = command === "init" ? skip : ["--include=/lakebed.json", "--include=/.lakebed/", "--include=/.lakebed/deploy.json", "--exclude=*"];
if (copies && !copy(...back, there, `${root}/`)) finish(1, "výsledok sa neskopíroval späť z asusu");
finish(status);
