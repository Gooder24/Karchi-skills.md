// Prehľad dvora on asus gives dvoriste.xyz/stroje the 24 h maxima, the web backup's age, CLIProxyAPI's state without
// a single secret, AI tokens per day, model, machine and project, and the heavy jobs running on asus.
// The checks are Python like the collector: inventory/automations/test_zber.py.
//
//   bun test features/prehlad-zber.test.ts
import { expect, test } from "bun:test";
import { join } from "node:path";

test("the collector's own tests pass", () => {
  const run = Bun.spawnSync(["python3", "-m", "unittest", "-v", "test_zber"], { cwd: join(import.meta.dir, "../inventory/automations") });
  const said = run.stderr.toString();
  expect(said).toMatch(/Ran \d\d tests/);
  expect(run.exitCode, said).toBe(0);
}, 60_000);
