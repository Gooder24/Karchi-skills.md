#!/usr/bin/env node
// Claude Code PreToolUse hook on Bash, started by brana.sh (2026-12-24). In 30 days agents spent 62 hours in loops like
//   until grep -q "^exit" /tmp/claude-…/tasks/b1234.output; do sleep 20; done
// on output of their own background tasks. The harness announces the end of a task by itself, and when the task ends
// without the expected text, the loop runs on until the 10 minute limit. Such a wait is refused with the way to do it.
// Allowed: a wait of a minute and a bit (is the server up yet?), and subagents, which cannot end a turn and come back.
// Test: node hooks/brana.test.mts
import { readFileSync } from "node:fs";

type Input = { agent_id?: string; tool_input?: { command?: unknown; timeout?: unknown; run_in_background?: unknown } };

const seconds = (n: string, unit: string) => Number(n) * (unit === "h" ? 3600 : unit === "m" ? 60 : 1);

export function waitsForOwnTask(input: Input) {
  const { command, timeout, run_in_background } = input.tool_input ?? {};
  if (typeof command !== "string" || input.agent_id || run_in_background === true) return false;
  if (typeof timeout === "number" && timeout <= 60_000) return false;
  let cmd = command.replace(/<<-?\s*(['"]?)(\w+)\1[\s\S]*?\n\s*\2(?=\n|$)/g, "");
  if (!/\/tasks\/b\w+\.output/.test(cmd)) return false;
  const slept = (part: string) => [...part.matchAll(/\bsleep\s+["']?(?:(\d*\.?\d+)([smh]?)|[^\s"'])/g)].reduce((sum, m) => sum + seconds(m[1] ?? "1", m[2]), 0);
  // Where a loop starts: a word in a quoted text starts none.
  const start = /(?<=^|[;&|\n({]|\bdo|\bthen|\belse|\s-\w*c\s+['"])\s*(for|until|while)\b/;
  // `timeout N bash -c` around a loop waits at most N, around plain sleeps as long as they do.
  cmd = cmd.replace(/\btimeout\s+(?:(?:-[ks]|--kill-after|--signal)\s+\S+\s+|-\S+\s+)*(\d*\.?\d+)([smh]?)\s+(?:\/bin\/)?(?:ba)?sh\s+-\w*c\s+(['"])(?:(?!\3)[\s\S])*\3/g, (all, n, unit) => {
    const most = seconds(n, unit);  // 0 is no limit
    return most > 60 || !most ? all : ` sleep ${start.test(all) && slept(all) ? most : Math.min(most, slept(all))} `;
  });
  // The innermost loop first; it becomes one sleep of its whole length.
  const loop = new RegExp(start.source + /((?:(?![;\n)\]]\s*do\b)(?![;&|\n{]\s*(?:for|until|while)\b)[\s\S])*)[;\n)\]]\s*do\b((?:(?![;\n)\]]\s*do\b)[\s\S])*?)[;&\n]\s*done\b/.source);
  for (let m; (m = loop.exec(cmd)); ) {
    const once = slept(m[2] + m[3]);
    if (m[1] !== "for" && once) return true;
    const list = /\bin\s+([^$`*?{(]+)$/.exec(m[2])?.[1].trim().split(/\s+/).length;
    const rounds = Number(/(?:\bseq\s+(?:1\s+)?|\{1\.\.)(\d+)/.exec(m[2])?.[1] ?? list ?? 1);
    cmd = cmd.slice(0, m.index) + ` sleep ${rounds * once} ` + cmd.slice(m.index + m[0].length);
  }
  return slept(cmd) > 90;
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
