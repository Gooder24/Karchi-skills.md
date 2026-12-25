// Karchi runs `helium` on x270 even while CLIProxyAPI routes normal Claude Code sessions via
// ~/.claude/settings.json (ANTHROPIC_BASE_URL / ANTHROPIC_AUTH_TOKEN). Claude Code disables
// claude.ai connectors (including Claude in Chrome) whenever custom Anthropic auth/base-url is set,
// so helium must pass `--setting-sources ""` and strip those env vars for both the task run and
// the `--resume` tab-cleanup run.
//
//   bun test features/helium-cliproxy.test.ts
import { afterAll, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const HELIUM = join(import.meta.dir, "../pocitac/helium.mts");
const dir = mkdtempSync(join(tmpdir(), "helium-cliproxy-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

test("helium skips user settings and strips proxy auth env for both task and tab cleanup", () => {
  const logFile = join(dir, "invocations.jsonl");
  const fakeClaude = join(dir, "fake-claude");
  writeFileSync(
    fakeClaude,
    `#!/usr/bin/env bun
import { appendFileSync } from "node:fs";
const entry = {
  argv: process.argv.slice(2),
  baseUrl: process.env.ANTHROPIC_BASE_URL ?? null,
  authToken: process.env.ANTHROPIC_AUTH_TOKEN ?? null,
  apiKey: process.env.ANTHROPIC_API_KEY ?? null,
  preserved: process.env.HELIUM_TEST_KEEP ?? null,
};
appendFileSync(${JSON.stringify(logFile)}, JSON.stringify(entry) + "\\n");
if (process.argv.includes("--resume")) {
  console.log("ZATVORENÉ: 0 kariet, skupina prázdna");
} else {
  console.log("Chrome nástroje pripojené.");
}
`,
  );
  chmodSync(fakeClaude, 0o755);

  const run = Bun.spawnSync(["bun", HELIUM, "--test"], {
    env: {
      ...process.env,
      HOME: dir,
      HELIUM_LOCAL: "1",
      HELIUM_CLAUDE: fakeClaude,
      HELIUM_TEST_KEEP: "ok",
      ANTHROPIC_BASE_URL: "http://100.64.0.1:8317",
      ANTHROPIC_AUTH_TOKEN: "cpa_dummy_token",
      ANTHROPIC_API_KEY: "sk-ant-dummy",
    },
  });

  expect(run.exitCode).toBe(0);
  const entries = readFileSync(logFile, "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as {
      argv: string[];
      baseUrl: string | null;
      authToken: string | null;
      apiKey: string | null;
      preserved: string | null;
    });

  expect(entries).toHaveLength(2);
  for (const entry of entries) {
    expect(entry.argv).toContain("--chrome");
    const idx = entry.argv.indexOf("--setting-sources");
    expect(idx).toBeGreaterThan(-1);
    expect(entry.argv[idx + 1]).toBe("");
    expect(entry.baseUrl).toBeNull();
    expect(entry.authToken).toBeNull();
    expect(entry.apiKey).toBeNull();
    expect(entry.preserved).toBe("ok");
  }
  expect(entries[0]!.argv).toContain("--session-id");
  expect(entries[1]!.argv).toContain("--resume");
});
