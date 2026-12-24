#!/usr/bin/env node
// Claude Code PreToolUse hook on Bash, started by brana.sh (2026-12-24). In 30 days agents spent 62 hours in loops like
//   until grep -q "^exit" /tmp/claude-…/tasks/b1234.output; do sleep 20; done
// on output of their own background tasks. The harness announces the end of a task by itself, and when the task ends
// without the expected text, the loop runs on until the 10 minute limit. Such a wait is refused with the way to do it.
// Allowed: a wait of at most a minute (is the server up yet?), and subagents, which cannot end a turn and come back.
// Test: node hooks/brana.test.mts
import { readFileSync } from "node:fs";

type Input = { agent_id?: string; tool_input?: { command?: unknown; timeout?: unknown; run_in_background?: unknown } };

const seconds = (n: string, unit: string) => Number(n) * (unit === "h" ? 3600 : unit === "m" ? 60 : 1);

export function waitsForOwnTask(input: Input) {
  const { command, timeout, run_in_background } = input.tool_input ?? {};
  if (typeof command !== "string" || input.agent_id || run_in_background === true) return false;
  if (typeof timeout === "number" && timeout <= 60_000) return false;
  const cmd = command
    // The text of a heredoc is a file being written, not a command.
    .replace(/<<-?\s*(['"]?)(\w+)\1[\s\S]*?\n\s*\2(?=\n|$)/g, "")
    // What a limit of at most a minute holds whole.
    .replace(/\btimeout\s+(?:-\S+\s+)*(\d+)([smh]?)\s+(?:ba)?sh\s+-\w*c\s+(['"])(?:(?!\3)[\s\S])*\3/g, (all, n, unit) => (seconds(n, unit) <= 60 ? "" : all));
  if (!/\/tasks\/b\w+\.output/.test(cmd)) return false;
  if (/\b(?:until|while)\b[\s\S]*\bdo\b[\s\S]*\bsleep\b/.test(cmd)) return true;
  const slept = (part: string) => [...part.matchAll(/\bsleep\s+(\d+)([smh]?)/g)].reduce((sum, m) => sum + seconds(m[1], m[2]), 0);
  let total = 0;
  const once = cmd.replace(/\bfor\b[^;\n]*(?:\bseq\s+(?:1\s+)?|\{1\.\.)(\d+)[\s\S]*?\bdo\b([\s\S]*?)\bdone\b/g, (_, rounds, body) => ((total += Number(rounds) * slept(body)), ""));
  total += slept(once);
  return total > 60;
}

if (import.meta.main) {
  const input = JSON.parse(readFileSync(0, "utf8")) as Input;
  if (process.env.T3CODE_THREAD_ID && waitsForOwnTask(input)) {
    const permissionDecisionReason =
      "Na vlastnú úlohu na pozadí nečakaj v popredí: jej koniec ti príde sám ako správa, aj keď spadne. Rob zatiaľ inú časť úlohy. " +
      "Ak nič iné nezostáva, zavolaj t3_background_wait s jej ID a ukonči ťah. Priebežný výstup si prečítaj raz (tail). " +
      "Krátke čakanie, napríklad kým nabehne server, prejde ako `timeout 60 bash -c 'until …; do sleep 1; done'`.";
    console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason } }));
  }
}
