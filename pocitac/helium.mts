#!/usr/bin/env bun
// helium: Claude in Chrome does a task in Karchi's own Helium on x270, where he is signed in (skill pocitac).
//
//   helium "<úloha>"   the task in plain words; prints what it did, what it saw and where it stopped
//   helium --test      only checks the connection, opens and clicks nothing
//   helium -           reads the task from stdin
//
// From any other machine it runs itself on x270 over ssh. Exit 0 ran, 1 x270 or Claude failed, 2 wrong usage.
import { existsSync } from "node:fs";
import { homedir, hostname } from "node:os";

const TEST =
  "Call tabs_context_mcp without creating a tab group or window and say in one line whether the Chrome tools are " +
  "connected. Do not click, type, navigate or open anything.";

const args = process.argv.slice(2);
const raw = args[0] === "-" ? await Bun.stdin.text() : args.join(" ");
const task = raw.trim() === "--test" ? TEST : raw.trim();
if (!task) {
  console.error('helium "<úloha>" | helium --test | helium - < úloha.txt');
  process.exit(2);
}

if (hostname() !== "karchi") {
  // Not x270: hand the task over on stdin, so no quoting can break it; a login shell has bun on PATH.
  const p = Bun.spawn(["ssh", "-o", "ConnectTimeout=20", "x270", "bash -lc '~/.local/bin/helium -'"], {
    stdin: new Blob([task]),
    stdout: "inherit",
    stderr: "inherit",
  });
  const code = await p.exited;
  if (code === 255) console.error("helium: x270 neodpovedá cez ssh (zisti `stroj x270`)");
  process.exit(code === 0 ? 0 : 1);
}

const claude = Bun.which("claude") ?? `${homedir()}/.local/share/mise/installs/claude/latest/claude`;
if (!existsSync(claude)) {
  console.error(`helium: na x270 chýba claude (${claude})`);
  process.exit(1);
}

const prompt = `Karchi asked for this himself. You act for him in his own Helium browser, where he is signed in to his
accounts. Use only the Claude in Chrome tools: make your own tab group and close the tabs you opened when you finish.
Never type a password, a one-time code you were not given, or card details; if a page needs one, stop and say which page
and which field. Do nothing outside the task (no other messages, payments, deletions or settings).
When you finish, answer in Slovak: what you did, what you saw (exact values), and where and why you stopped.

The task:
${task}`;

const p = Bun.spawn([claude, "--chrome", "--allowedTools", "mcp__claude-in-chrome__*", "-p", prompt], {
  cwd: "/tmp",
  stdin: "ignore",
  stdout: "inherit",
  stderr: "pipe",
});
const err = await new Response(p.stderr).text();
// The sign-in expiry warning is noise here; anything else on stderr is shown.
const rest = err.split("\n").filter((l) => l.trim() && !l.includes("sign-in can end")).join("\n");
if (rest) console.error(rest);
process.exit((await p.exited) === 0 ? 0 : 1);
