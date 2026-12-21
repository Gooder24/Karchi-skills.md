#!/usr/bin/env bun
// helium: Claude in Chrome does a task in Karchi's own Helium on x270, where he is signed in (skill pocitac).
//
//   helium "<úloha>"   the task in plain words; prints what it did, what it saw and where it stopped
//   helium --test      only checks the connection, opens and clicks nothing
//   helium -           reads the task from stdin
//   helium --nechaj "<úloha>"   keeps its tabs open (a page where Karchi types a password); prints the id for
//   helium --zavri <id>         which closes them later
//
// After every run, finished, failed or stopped (SIGTERM, Ctrl+C), it closes the tabs it opened in his Helium
// (Karchi, 2026-12-09: „nech zavrie tie predošlé… je v tom bordel“). Tabs kept by --nechaj and not closed with
// --zavri are closed by the next run on x270 once they are 30 minutes old (list in ~/.cache/helium-nechane).
// From any other machine it runs itself on x270 over ssh. Exit 0 ran, 1 x270 or Claude failed, 2 wrong usage.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, hostname } from "node:os";

const TEST =
  "Call tabs_context_mcp without creating a tab group or window and say in one line whether the Chrome tools are " +
  "connected. Do not click, type, navigate or open anything.";

const args = process.argv.slice(2);
const keep = args[0] === "--nechaj";
if (keep) args.shift();
const closeId = args[0] === "--zavri" ? args[1] : undefined;
if (args[0] === "--zavri" && !closeId) {
  console.error("helium --zavri <id>: chýba id, ktoré vypísal helium --nechaj");
  process.exit(2);
}
const raw = closeId ? "" : args[0] === "-" ? await Bun.stdin.text() : args.join(" ");
const task = raw.trim() === "--test" ? TEST : raw.trim();
if (!task && !closeId) {
  console.error('helium [--nechaj] "<úloha>" | helium --test | helium - < úloha.txt | helium --zavri <id>');
  process.exit(2);
}

if (hostname() !== "karchi" && process.env.HELIUM_LOCAL !== "1") {
  // Not x270: hand the task over on stdin, so no quoting can break it; a login shell has bun on PATH.
  // If this side is stopped, the run on x270 still finishes and closes its own tabs.
  const remote = closeId ? `--zavri ${closeId}` : keep ? "--nechaj -" : "-";
  const p = Bun.spawn(["ssh", "-o", "ConnectTimeout=20", "x270", `bash -lc '~/.local/bin/helium ${remote}'`], {
    stdin: new Blob([task]),
    stdout: "inherit",
    stderr: "inherit",
  });
  const code = await p.exited;
  if (code === 255) console.error("helium: x270 neodpovedá cez ssh (zisti `stroj x270`)");
  process.exit(code === 0 ? 0 : 1);
}

const claude = process.env.HELIUM_CLAUDE ?? Bun.which("claude") ?? `${homedir()}/.local/share/mise/installs/claude/latest/claude`;
if (!existsSync(claude)) {
  console.error(`helium: na x270 chýba claude (${claude})`);
  process.exit(1);
}

// Claude Code disables claude.ai connectors (including Claude in Chrome) whenever ANTHROPIC_BASE_URL /
// ANTHROPIC_AUTH_TOKEN / ANTHROPIC_API_KEY is set (CLIProxyAPI sets them in ~/.claude/settings.json).
// --setting-sources "" and a stripped env let helium use x270's native claude.ai OAuth login without touching settings.json.
const chromeEnv: Record<string, string | undefined> = { ...process.env };
delete chromeEnv.ANTHROPIC_BASE_URL;
delete chromeEnv.ANTHROPIC_AUTH_TOKEN;
delete chromeEnv.ANTHROPIC_API_KEY;

// setsid: a signal sent to this process group (timeout, Ctrl+C) must not kill the cleanup run.
const chrome = ["setsid", claude, "--chrome", "--setting-sources", "", "--allowedTools", "mcp__claude-in-chrome__*"];

// Closes the tab group of session `id` (a resumed session still sees its group; a new one does not).
async function close(id: string) {
  const c = Bun.spawn(
    [...chrome, "--resume", id, "-p",
      "Call tabs_context_mcp without createIfEmpty. If you have a tab group, close every tab in it with " +
      "tabs_close_mcp. Touch nothing else. Start your answer with one line: ZATVORENÉ: <count> kariet, skupina prázdna " +
      "(or what is still open)."],
    { cwd: "/tmp", env: chromeEnv, stdin: "ignore", stdout: "pipe", stderr: "ignore" },
  );
  // The resumed session reads AGENTS.md and may add its own footer, so pick the asked-for line.
  const lines = (await new Response(c.stdout).text()).split("\n").filter((l) => l.trim());
  const out = lines.find((l) => l.includes("ZATVORENÉ")) ?? lines[0];
  try {
    console.error(`helium: karty zatvorené – ${out || "bez odpovede"}`);
  } catch {}
}

// Kept groups: one "<id> <ms>" line each; ids left over 30 minutes are closed by the next run.
const KEPT = `${homedir()}/.cache/helium-nechane`;
const kept = () => (existsSync(KEPT) ? readFileSync(KEPT, "utf8").split("\n").filter(Boolean) : []);
const forget = (gone: string[]) => writeFileSync(KEPT, kept().filter((l) => !gone.includes(l.split(" ")[0]!)).map((l) => l + "\n").join(""));

if (closeId) {
  await close(closeId);
  forget([closeId]);
  process.exit(0);
}
const stale = kept().filter((l) => Date.now() - Number(l.split(" ")[1]) > 30 * 60_000).map((l) => l.split(" ")[0]!);
for (const old of stale) await close(old);
if (stale.length) forget(stale);

const id = crypto.randomUUID();
const prompt = `Karchi asked for this himself. You act for him in his own Helium browser, where he is signed in to his
accounts. Use only the Claude in Chrome tools, in your own tab group; ${keep ? "leave your tabs open when you finish" : "close your tabs when you finish"}.
Never type a password, a one-time code you were not given, or card details; if a page needs one, stop and say which page
and which field. Do nothing outside the task (no other messages, payments, deletions or settings).
When you finish, answer in Slovak: what you did, what you saw (exact values), and where and why you stopped.

The task:
${task}`;

const p = Bun.spawn([...chrome, "--session-id", id, "-p", prompt], {
  cwd: "/tmp",
  env: chromeEnv,
  stdin: "ignore",
  stdout: "inherit",
  stderr: "pipe",
});
let stopped = false;
for (const sig of ["SIGTERM", "SIGINT", "SIGHUP"] as const)
  process.on(sig, () => {
    stopped = true;
    p.kill();
  });
const err = await new Response(p.stderr).text();
// The sign-in expiry warning is noise here; anything else on stderr is shown.
const rest = err.split("\n").filter((l) => l.trim() && !l.includes("sign-in can end")).join("\n");
if (rest) console.error(rest);
const code = await p.exited;
if (keep) {
  appendFileSync(KEPT, `${id} ${Date.now()}\n`);
  console.error(`helium: karty ostali otvorené, zavrie ich: helium --zavri ${id} (inak ďalší beh helium po 30 minútach)`);
}
else await close(id);
process.exit(code === 0 && !stopped ? 0 : 1);
