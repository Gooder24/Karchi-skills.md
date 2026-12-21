// Karchi accesses both of his personal Google accounts (`moj` = karollupi6@gmail.com and
// `karel` = karelluptak@gmail.com) from any machine and any AI harness through one `google` command.
// Each account gets its own isolated XDG_CONFIG_HOME for official gwscli and its own persistent
// Chromium profile directory for Google Keep.
//
//   bun test features/google.test.ts
import { afterAll, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildRemoteCommand } from "../google/google.mts";

const GOOGLE = join(import.meta.dir, "../google/google.mts");
const root = mkdtempSync(join(tmpdir(), "google-cli-test-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

function makeFakeGwscli(logPath: string): string {
  const bin = join(root, "fake-gwscli");
  writeFileSync(
    bin,
    `#!/usr/bin/env bun
import { appendFileSync } from "node:fs";
const entry = {
  argv: process.argv.slice(2),
  xdg: process.env.XDG_CONFIG_HOME ?? null,
};
appendFileSync(${JSON.stringify(logPath)}, JSON.stringify(entry) + "\\n");
if (process.argv[2] === "auth" && process.argv[3] === "status") {
  console.log("Logged in (fake)");
} else {
  console.log(JSON.stringify({ ok: true, xdg: process.env.XDG_CONFIG_HOME, argv: process.argv.slice(2) }));
}
`,
  );
  chmodSync(bin, 0o755);
  return bin;
}

test("isolates XDG_CONFIG_HOME per account and accepts aliases as well as full emails", () => {
  const logPath = join(root, "calls.jsonl");
  const fakeBin = makeFakeGwscli(logPath);
  const cfgRoot = join(root, "cfg");
  const keepRoot = join(root, "keep");

  const env = {
    ...process.env,
    GOOGLE_LOCAL: "1",
    GOOGLE_GWSCLI: fakeBin,
    GOOGLE_CONFIG_ROOT: cfgRoot,
    GOOGLE_KEEP_ROOT: keepRoot,
  };

  const r1 = Bun.spawnSync(["bun", GOOGLE, "moj", "drive", "list_recent_files"], { env });
  const r2 = Bun.spawnSync(["bun", GOOGLE, "karel", "tasks", "list_tasks"], { env });
  const r3 = Bun.spawnSync(["bun", GOOGLE, "karollupi6@gmail.com", "people", "get_user_profile"], { env });
  const r4 = Bun.spawnSync(["bun", GOOGLE, "karelluptak@gmail.com", "calendar", "list_calendars"], { env });

  expect(r1.exitCode).toBe(0);
  expect(r2.exitCode).toBe(0);
  expect(r3.exitCode).toBe(0);
  expect(r4.exitCode).toBe(0);

  const calls = readFileSync(logPath, "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l) as { argv: string[]; xdg: string });

  expect(calls).toHaveLength(4);
  expect(calls[0]).toEqual({ argv: ["drive", "list_recent_files"], xdg: join(cfgRoot, "moj") });
  expect(calls[1]).toEqual({ argv: ["tasks", "list_tasks"], xdg: join(cfgRoot, "karel") });
  expect(calls[2]).toEqual({ argv: ["people", "get_user_profile"], xdg: join(cfgRoot, "moj") });
  expect(calls[3]).toEqual({ argv: ["calendar", "list_calendars"], xdg: join(cfgRoot, "karel") });
});

test("google status reports both accounts and detects missing client vs configured client", () => {
  const logPath = join(root, "status.jsonl");
  const fakeBin = makeFakeGwscli(logPath);
  const cfgRoot = join(root, "cfg-status");
  const keepRoot = join(root, "keep-status");

  mkdirSync(join(cfgRoot, "moj", "gwscli"), { recursive: true });
  writeFileSync(join(cfgRoot, "moj", "gwscli", "client_credentials.json"), "{}");
  mkdirSync(join(keepRoot, "karel", "Default", "Network"), { recursive: true });
  writeFileSync(join(keepRoot, "karel", "Default", "Network", "Cookies"), "placeholder");

  const run = Bun.spawnSync(["bun", GOOGLE, "status", "--json"], {
    env: {
      ...process.env,
      GOOGLE_LOCAL: "1",
      GOOGLE_GWSCLI: fakeBin,
      GOOGLE_CONFIG_ROOT: cfgRoot,
      GOOGLE_KEEP_ROOT: keepRoot,
    },
  });

  expect(run.exitCode).toBe(0);
  const data = JSON.parse(run.stdout.toString()) as Array<{
    alias: string;
    email: string;
    gwscli: string;
    keep: { profileExists: boolean; state: string };
  }>;
  expect(data.map((d) => d.alias)).toEqual(["moj", "karel"]);
  expect(data[0]!.email).toBe("karollupi6@gmail.com");
  expect(data[0]!.gwscli).toContain("Logged in");
  expect(data[0]!.keep.profileExists).toBe(false);
  expect(data[1]!.email).toBe("karelluptak@gmail.com");
  expect(data[1]!.gwscli).toContain("chýba OAuth klient");
  expect(data[1]!.keep.profileExists).toBe(true);
});

test("unknown account fails with exit 2 and names valid accounts", () => {
  const run = Bun.spawnSync(["bun", GOOGLE, "neznamy", "drive", "list_recent_files"], {
    env: { ...process.env, GOOGLE_LOCAL: "1" },
  });
  expect(run.exitCode).toBe(2);
  expect(run.stderr.toString()).toContain("karollupi6@gmail.com");
  expect(run.stderr.toString()).toContain("karelluptak@gmail.com");
});

test("buildRemoteCommand preserves spaces, single quotes and shell metacharacters across ssh + bash -lc", () => {
  const fakeHome = join(root, "remote-home");
  const binDir = join(fakeHome, ".local/bin");
  mkdirSync(binDir, { recursive: true });
  const fakeGoogle = join(binDir, "google");
  writeFileSync(
    fakeGoogle,
    `#!/usr/bin/env python3
import json, sys
print(json.dumps(sys.argv[1:]))
`,
  );
  chmodSync(fakeGoogle, 0o755);

  const args = [
    "moj",
    "drive",
    "search_files",
    "--query",
    "title contains 'Dokument' and $HOME $(echo nope) `id`",
  ];
  const remoteCmd = buildRemoteCommand(args);
  // Simulate ssh running remoteCmd in a remote shell (bash -c remoteCmd -> bash -lc '~/.local/bin/google ...')
  const run = Bun.spawnSync(["bash", "-c", remoteCmd], {
    env: { ...process.env, HOME: fakeHome },
  });
  expect(run.exitCode).toBe(0);
  expect(JSON.parse(run.stdout.toString().trim())).toEqual(args);
});
