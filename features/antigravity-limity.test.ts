// Karchi opens the limits in T3 (Usage, Antigravity) and sees only the Gemini Session and Weekly of each account,
// never "Claude and GPT". An account whose week is used up has no Session bar, which would look full. T3 reads them through antigravity/bin/agy, so this runs that with a stand-in agy.
//
//   bun test features/
import { afterAll, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "agy-limity-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const bucket = (id: string, window = "weekly", remaining_fraction = 1) => ({ id, window, remaining_fraction });
const usage = (week: number) => ({
  status: "SUCCESS",
  response: "Gemini Models\tWeekly\t97%\nClaude and GPT models\tWeekly\t100%\n",
  command: {
    name: "usage",
    data: {
      groups: [
        { name: "Gemini Models", buckets: [bucket("gemini-weekly", "weekly", week), bucket("gemini-5h", "5h")] },
        { name: "Claude and GPT models", buckets: [bucket("3p-weekly")] },
      ],
    },
  },
});
const agy = join(dir, "agy");

const guard = (week: number, ...args: string[]) => {
  writeFileSync(agy, `#!/bin/sh\ncat <<'JSON'\n${JSON.stringify(usage(week))}\nJSON\n`);
  chmodSync(agy, 0o755);
  const run = Bun.spawnSync([join(import.meta.dir, "../antigravity/bin/agy"), ...args], {
    env: { ...process.env, AGY_GUARD_REAL: agy },
  });
  expect(run.exitCode).toBe(0);
  return run.stdout.toString();
};

test.each([
  ["as T3 calls it since 12/2026", ["--log-file", "/dev/null", "usage", "--json"]],
  ["without global flags", ["usage", "--json"]],
])("only Gemini limits: %s", (_, args) => {
  const out = guard(1, ...args);
  expect(JSON.parse(out).command.data.groups.map((group: { name: string }) => group.name)).toEqual(["Gemini Models"]);
  expect(out).not.toContain("Claude and GPT");
});

test.each([
  ["used up", 0, ["gemini-weekly"]],
  ["almost used up", 0.004, ["gemini-weekly", "gemini-5h"]],
  ["refilled", 1, ["gemini-weekly", "gemini-5h"]],
])("weekly limit %s", (_, week, shown) => {
  const [gemini] = JSON.parse(guard(week, "--log-file", "/dev/null", "usage", "--json")).command.data.groups;
  expect(gemini.buckets.map((limit: { id: string }) => limit.id)).toEqual(shown);
});
