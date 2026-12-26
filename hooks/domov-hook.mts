#!/usr/bin/env node
// Nothing but four folders in Karchi's home on x270 (AGENTS.md, „Domovský priečinok na x270“; Karchi, 2026-12-17: „aby
// sa v tej directory nič iné neukladalo nikdy. aby to agenti vedeli“). Claude Code and Codex run it:
//   PreToolUse on the file tools: a file that would land there is refused.
//   PostToolUse on everything that can write: looks at the folder itself, so it needs no guess at what a command does,
//   and tells the agent to clear what is new there. On another machine only after a command that names x270.
// Each thing is told once a session. Hidden files are the settings of apps and are fine. install.sh adds it to
// ~/.claude/settings.json, codex-hooks.mts to Codex. Test: node hooks/domov-hook.test.mts
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, hostname, tmpdir } from "node:os";
import { resolve } from "node:path";

const KEEP = ["Downloads", "Work", "school", "osobné"];
const WHERE =
  "dočasné do /tmp alebo ~/.cache, kód do ~/.work, práca vlákna do jeho priečinka v ~/.t3, súbor pre Karchiho do ~/Downloads (tam sa po 7 dňoch zmaže) alebo do Work, school či osobné";

export const strays = (names: string[]) =>
  names.filter((n) => n && !n.startsWith(".") && !KEEP.includes(n.normalize("NFC")));

/** The name a path would add to the home folder, or undefined when it lands somewhere allowed. */
export function strayOf(path: string, home: string, cwd: string) {
  const full = resolve(cwd, path.replace(/^~(?=\/)/, home));
  return full.startsWith(`${home}/`) ? strays([full.slice(home.length + 1).split("/")[0] ?? ""])[0] : undefined;
}

// Only check x270 remotely after a command that actually invokes an SSH-family transfer/shell tool targeting it
// (skipping read-only mentions like `stroj x270`, `pozri x270`, `rg x270`, or `cd ~/.cache/zaloha-x270`).
export const namesX270 = (command: string) =>
  /\b(ssh|scp|rsync|sftp)\b/.test(command) && /\bx270\b|\bkarchi@/.test(command);

type Input = {
  hook_event_name?: string;
  session_id?: string;
  cwd?: string;
  tool_input?: { command?: unknown; file_path?: unknown; notebook_path?: unknown };
};

function before(input: Input, home: string) {
  const path = input.tool_input?.file_path ?? input.tool_input?.notebook_path;
  const stray = typeof path === "string" && strayOf(path, home, input.cwd ?? home);
  if (!stray) return;
  return {
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "deny",
      permissionDecisionReason: `~/${stray}: v domovskom priečinku na x270 smú byť len ${KEEP.join(", ")} (AGENTS.md). Ulož to inam: ${WHERE}.`,
    },
  };
}

function after(input: Input, home: string, onX270: boolean) {
  const command = input.tool_input?.command;
  if (!onX270 && !(typeof command === "string" && namesX270(command))) return;
  const names = onX270
    ? readdirSync(home)
    : execFileSync("ssh", ["-o", "BatchMode=yes", "-o", "ConnectTimeout=4", "x270", "ls -1 ~"], {
        encoding: "utf8", timeout: 8000, stdio: ["ignore", "pipe", "ignore"],
      }).split("\n");
  const found = strays(names);
  const dir = `${tmpdir()}/domov-hook-${process.getuid?.()}`;
  const told = `${dir}/${(input.session_id ?? "bez").replace(/[^\w-]/g, "")}.json`;
  let known: string[] = [];
  try { known = JSON.parse(readFileSync(told, "utf8")); } catch {}
  const fresh = found.filter((n) => !known.includes(n));
  if (fresh.length || known.length !== found.length) {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    writeFileSync(told, JSON.stringify(found));
  }
  if (!fresh.length) return;
  return {
    decision: "block",
    reason: `V domovskom priečinku na x270 pribudlo: ${fresh.map((n) => `~/${n}`).join(", ")}. Smú tam byť len ${KEEP.join(", ")} (AGENTS.md). ` +
      `Ak si to vytvoril ty, hneď to odtiaľ daj preč: ${WHERE}. Ak nie, nechaj to tak a na konci to povedz Karchimu.`,
  };
}

if (import.meta.main) {
  const input: Input = JSON.parse(readFileSync(0, "utf8"));
  const onX270 = hostname() === "karchi";
  let out: object | undefined;
  try {
    out = input.hook_event_name === "PreToolUse" ? (onX270 ? before(input, homedir()) : undefined) : after(input, homedir(), onX270);
  } catch {} // x270 asleep or out of reach: nothing to say
  if (out) console.log(JSON.stringify(out));
}
