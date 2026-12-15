// node hooks/tazke-hook.test.mts
import assert from "node:assert/strict";
import { rewrite } from "./tazke-hook.mts";

const cases: [string, string][] = [
  ["cd weft && bun run typecheck 2>&1 | tail -5 && git status", "cd weft && tazke 'bun run typecheck' 2>&1 | tail -5 && git status"],
  ["bun test ./server", "tazke 'bun test ./server'"],
  ["npx tsc --noEmit -p . > /tmp/x.txt; cat /tmp/x.txt", "tazke 'npx tsc --noEmit -p .' > /tmp/x.txt; cat /tmp/x.txt"],
  ["CI=1 pnpm test:unit", "tazke 'CI=1 pnpm test:unit'"],
  ["cargo clippy -- -D warnings && cargo build --release", "tazke 'cargo clippy -- -D warnings' && cargo build --release"],
  ["bun run test -t \"it's && fine\"", `tazke 'bun run test -t "it'\\''s && fine"'`],
  ["bun run build && git commit -m 'tsc'", "bun run build && git commit -m 'tsc'"],
  ["echo $(bun test)", "echo $(bun test)"],
  ["TAZKE_LOKALNE=1 bun test", "TAZKE_LOKALNE=1 bun test"],
  ["ssh e540 bun test", "ssh e540 bun test"],
  ["git log --grep tsc", "git log --grep tsc"],
  ["bun install && bun test &> log.txt", "bun install && tazke 'bun test' &> log.txt"],
];
for (const [input, want] of cases) assert.equal(rewrite(input), want, input);
console.log(`ok ${cases.length} prípadov`);
