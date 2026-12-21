#!/usr/bin/env node
// Claude Code PreToolUse hook on Bash: on the weak machines (x270, dell, e540) it sends typecheck, tests, lint and
// cargo check/test/clippy to asus through `tazke` (Karchi, 2026-12-15). Only those parts of a command change:
//   cd weft && bun run typecheck 2>&1 | tail -5 && git status
//   cd weft && tazke 'bun run typecheck' 2>&1 | tail -5 && git status
// A command with $( ), backticks, a heredoc, parentheses or ssh stays as it is, and so does everything with
// TAZKE_LOKALNE=1 in it. install.sh adds it to ~/.claude/settings.json. Test: node hooks/tazke-hook.test.mts
import { hostname } from "node:os";
import { readFileSync } from "node:fs";

const WEAK = ["karchi", "dell-latitude-e5440", "thinkpad-e540"];
const TOOLS = "tsc|vitest|jest|eslint|biome|playwright\\s+test";
const HEAVY = new RegExp(
  [
    `^(?:\\S*/)?(?:${TOOLS})(?:\\s|$)`,
    `^(?:bunx|npx|pnpm\\s+(?:exec|dlx))\\s+(?:${TOOLS})(?:\\s|$)`,
    `^bun\\s+test(?:\\s|$)`,
    `^(?:bun|npm|pnpm|yarn)\\s+(?:run\\s+)?(?:test|typecheck|check|lint|tsc)(?::\\S+)?(?:\\s|$)`,
    `^cargo\\s+(?:check|test|clippy|nextest)(?:\\s|$)`,
  ].join("|"),
);
const ENV = /^(?:\w+=\S*\s+)*/;
const REDIRECT = /(?:\s+(?:\d*>>?|&>)\s*(?:&\d+|[^\s|&;]+))+$/;
const q = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`;

// Splits outside quotes at && || ; | & and newlines, keeping the separators.
function split(cmd: string) {
  const parts: string[] = [];
  let cur = "";
  let quote = "";
  for (let i = 0; i < cmd.length; i++) {
    const c = cmd[i];
    if (quote) {
      if (c === quote) quote = "";
      else if (c === "\\" && quote === '"') cur += cmd[i++];
      cur += c;
      continue;
    }
    if (c === "'" || c === '"') quote = c;
    else if (c === "\\") {
      cur += c + (cmd[++i] ?? "");
      continue;
    }
    const op = /^(?:&&|\|\||[;|&\n])/.exec(cmd.slice(i))?.[0];
    // 2>&1 and &> are redirections, not separators.
    if (op && !(op === "&" && (cmd[i - 1] === ">" || cmd[i + 1] === ">"))) {
      parts.push(cur, op);
      cur = "";
      i += op.length - 1;
      continue;
    }
    cur += c;
  }
  parts.push(cur);
  return parts;
}

export function rewrite(cmd: string) {
  if (/\$\(|`|<<|[()]|\bssh\s|\btazke\b|TAZKE_LOKALNE/.test(cmd)) return cmd;
  return split(cmd)
    .map((part, i) => {
      if (i % 2) return part;
      const lead = /^\s*/.exec(part)?.[0] ?? "";
      const body = part.trim();
      const redirect = REDIRECT.exec(body)?.[0] ?? "";
      const core = body.slice(0, body.length - redirect.length);
      if (!HEAVY.test(core.replace(ENV, ""))) return part;
      const tail = part.slice(lead.length + body.length);
      return `${lead}tazke ${q(core)}${redirect}${tail}`;
    })
    .join("");
}

if (import.meta.main) {
  if (!WEAK.includes(hostname())) process.exit(0);
  const input = JSON.parse(readFileSync(0, "utf8")) as { tool_input?: { command?: unknown } };
  const command = input.tool_input?.command;
  if (typeof command !== "string") process.exit(0);
  const next = rewrite(command);
  if (next === command) process.exit(0);
  console.log(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "allow",
        updatedInput: { ...input.tool_input, command: next },
        additionalContext: "Ťažká časť príkazu beží na asuse cez `tazke` (`stroje.md`, Ťažké príkazy).",
      },
    }),
  );
}
