// Karchi's CLIProxyAPI setup (2026-12-21): one proxy on asus for Claude and ChatGPT/Codex
// (OpenCode untouched). Client config is applied from local ~/.config/cliproxy/env (outside git),
// Codex switches automatically only once a Codex account is active in the proxy, and T3 Code gets
// the CLIProxyAPI hub in usageLimitSources.
//
//   bun test features/cliproxy.test.ts
import { afterAll, expect, test } from "bun:test";
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const NASTAV = join(import.meta.dir, "../cliproxy/nastav.mts");
const FALLBACK = join(import.meta.dir, "../limit-fallback/t3-claude-fallback");
const LIMIT_PING = join(import.meta.dir, "../limit-ping/limit-ping");

let activeProviders: string[] = ["claude"];
const server = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  fetch(req) {
    const url = new URL(req.url);
    if (req.headers.get("authorization") !== "Bearer mgmt_test_secret") {
      return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 });
    }
    if (url.pathname === "/v0/management/auth-files") {
      return Response.json({
        files: activeProviders.map((p, i) => ({
          id: `${p}-${i}.json`,
          provider: p,
          status: "active",
          disabled: false,
          auth_index: `idx-${p}`,
        })),
      });
    }
    if (url.pathname === "/v0/management/api-call") {
      return Response.json({
        status_code: 200,
        body: JSON.stringify({
          five_hour: { utilization: 12.5, resets_at: "2026-12-21T22:00:00+00:00" },
          seven_day: { utilization: 42.5, resets_at: "2026-12-28T14:00:00+00:00" },
        }),
      });
    }
    return new Response("not found", { status: 404 });
  },
});

const root = mkdtempSync(join(tmpdir(), "cliproxy-test-"));
afterAll(() => {
  server.stop(true);
  rmSync(root, { recursive: true, force: true });
});

function makeHome(name: string, withEnv = true) {
  const home = join(root, name);
  mkdirSync(join(home, ".claude"), { recursive: true });
  mkdirSync(join(home, ".codex"), { recursive: true });
  mkdirSync(join(home, ".codex-t3code/infowork"), { recursive: true });
  mkdirSync(join(home, ".codex-t3code/moj"), { recursive: true });
  mkdirSync(join(home, ".t3/userdata"), { recursive: true });
  mkdirSync(join(home, ".config/opencode"), { recursive: true });

  writeFileSync(
    join(home, ".claude/settings.json"),
    JSON.stringify({ autoCompactWindow: 350000, env: { CLAUDE_CODE_SUBAGENT_MODEL: "claude-haiku-5-5" } }, null, 2),
  );
  writeFileSync(
    join(home, ".codex/config.toml"),
    'model_auto_compact_token_limit = 350000\n\n[tui]\nscreen_reader_detection_done = true\n',
  );
  symlinkSync(join(home, ".codex/config.toml"), join(home, ".codex-t3code/infowork/config.toml"));
  symlinkSync(join(home, ".codex/config.toml"), join(home, ".codex-t3code/moj/config.toml"));
  writeFileSync(
    join(home, ".t3/userdata/settings.json"),
    JSON.stringify({ usageLimitSources: { opencode: { kind: "http", url: "http://100.64.0.1:3781/" } } }, null, 2),
  );
  writeFileSync(join(home, ".config/opencode/opencode.json"), JSON.stringify({ model: "opencode/deepseek-v4.1-flash-free" }));

  if (withEnv) {
    mkdirSync(join(home, ".config/cliproxy"), { recursive: true });
    writeFileSync(
      join(home, ".config/cliproxy/env"),
      `CLIPROXY_URL=http://127.0.0.1:${server.port}\nCLIPROXY_API_KEY=cpa_test_key\nCLIPROXY_MANAGEMENT_KEY=mgmt_test_secret\n`,
    );
  }
  return home;
}

async function runNastav(home: string) {
  const proc = Bun.spawn(["bun", NASTAV], {
    env: { ...process.env, HOME: home },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [exitCode, stdout, stderr] = await Promise.all([
    proc.exited,
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ]);
  return { exitCode, stdout, stderr };
}

test("exits cleanly and touches nothing when ~/.config/cliproxy/env is absent", async () => {
  const home = makeHome("no-env", false);
  const res = await runNastav(home);
  expect(res.exitCode).toBe(0);
  expect(res.stdout).toBe("");
  expect(JSON.parse(readFileSync(join(home, ".claude/settings.json"), "utf8")).env.ANTHROPIC_BASE_URL).toBeUndefined();
});

test("configures Claude and T3 hub, leaves Codex untouched while no Codex account is in proxy, never touches OpenCode", async () => {
  activeProviders = ["claude"];
  const home = makeHome("claude-only");
  const res = await runNastav(home);
  expect(res.exitCode).toBe(0);
  expect(res.stdout).toContain("Claude -> proxy");
  expect(res.stdout).toContain("T3 hub");
  expect(res.stdout).not.toContain("cpa_test_key");
  expect(res.stdout).not.toContain("mgmt_test_secret");

  const claude = JSON.parse(readFileSync(join(home, ".claude/settings.json"), "utf8"));
  expect(claude.env.ANTHROPIC_BASE_URL).toBe(`http://127.0.0.1:${server.port}`);
  expect(claude.env.ANTHROPIC_AUTH_TOKEN).toBe("cpa_test_key");
  expect(claude.env.CLAUDE_CODE_SUBAGENT_MODEL).toBe("claude-haiku-5-5");

  const codex = readFileSync(join(home, ".codex/config.toml"), "utf8");
  expect(codex).not.toContain("model_provider");

  const t3 = JSON.parse(readFileSync(join(home, ".t3/userdata/settings.json"), "utf8"));
  expect(t3.usageLimitSources.cliproxy).toEqual({
    kind: "cliproxy",
    label: "CLIProxyAPI",
    url: `http://127.0.0.1:${server.port}`,
    managementKey: "mgmt_test_secret",
    enabled: true,
  });
  expect(t3.usageLimitSources.opencode.url).toBe("http://100.64.0.1:3781/");
  expect(readFileSync(join(home, ".config/opencode/opencode.json"), "utf8")).toBe(
    JSON.stringify({ model: "opencode/deepseek-v4.1-flash-free" }),
  );

  // Idempotent on second run
  const res2 = await runNastav(home);
  expect(res2.exitCode).toBe(0);
  expect(res2.stdout).toBe("");

  // Preserves T3's real masked bullet string ("••••••") without rewriting settings.json
  t3.usageLimitSources.cliproxy.managementKey = "••••••";
  writeFileSync(join(home, ".t3/userdata/settings.json"), JSON.stringify(t3, null, 2));
  const resMask = await runNastav(home);
  expect(resMask.exitCode).toBe(0);
  expect(resMask.stdout).toBe("");
  expect(JSON.parse(readFileSync(join(home, ".t3/userdata/settings.json"), "utf8")).usageLimitSources.cliproxy.managementKey).toBe("••••••");

  // Also preserves T3 SecretReference object if T3 stores one
  t3.usageLimitSources.cliproxy.managementKey = { provider: "t3", ref: "usage-limit-source-cliproxy" };
  writeFileSync(join(home, ".t3/userdata/settings.json"), JSON.stringify(t3, null, 2));
  const res3 = await runNastav(home);
  expect(res3.exitCode).toBe(0);
  expect(res3.stdout).toBe("");
  const t3After = JSON.parse(readFileSync(join(home, ".t3/userdata/settings.json"), "utf8"));
  expect(t3After.usageLimitSources.cliproxy.managementKey).toEqual({
    provider: "t3",
    ref: "usage-limit-source-cliproxy",
  });

  // Respects user removal of the T3 hub
  delete t3After.usageLimitSources.cliproxy;
  writeFileSync(join(home, ".t3/userdata/settings.json"), JSON.stringify(t3After, null, 2));
  expect((await runNastav(home)).exitCode).toBe(0);
  expect(JSON.parse(readFileSync(join(home, ".t3/userdata/settings.json"), "utf8")).usageLimitSources.cliproxy).toBeUndefined();
});

test("does not clobber existing Claude/Codex config when proxy management call fails", async () => {
  const home = makeHome("bad-mgmt");
  writeFileSync(
    join(home, ".claude/settings.json"),
    JSON.stringify({ env: { ANTHROPIC_BASE_URL: `http://127.0.0.1:${server.port}`, ANTHROPIC_AUTH_TOKEN: "cpa_old_working" } }),
  );
  writeFileSync(
    join(home, ".config/cliproxy/env"),
    `CLIPROXY_URL=http://127.0.0.1:${server.port}\nCLIPROXY_API_KEY=cpa_unvalidated\nCLIPROXY_MANAGEMENT_KEY=wrong_key\n`,
  );
  const res = await runNastav(home);
  expect(res.exitCode).toBe(0);
  expect(res.stdout).toBe("");
  expect(JSON.parse(readFileSync(join(home, ".claude/settings.json"), "utf8")).env.ANTHROPIC_AUTH_TOKEN).toBe("cpa_old_working");
});

test("enables Codex proxy in place once a Codex account is active, preserving shadow-home symlinks", async () => {
  activeProviders = ["claude", "codex"];
  const home = makeHome("claude-and-codex");
  const res = await runNastav(home);
  expect(res.exitCode).toBe(0);
  expect(res.stdout).toContain("Codex -> proxy");

  const toml = readFileSync(join(home, ".codex/config.toml"), "utf8");
  expect(toml).toContain("model_auto_compact_token_limit = 350000");
  expect(toml).toContain('model_provider = "cliproxy"');
  expect(toml).toContain("[model_providers.cliproxy]");
  expect(toml).toContain(`base_url = "http://127.0.0.1:${server.port}/v1"`);
  expect(toml).toContain('wire_api = "responses"');
  expect(toml).toContain("requires_openai_auth = false");
  expect(toml).toContain('experimental_bearer_token = "cpa_test_key"');
  // Top-level model_provider must appear before the first [section]
  expect(toml.indexOf('model_provider = "cliproxy"')).toBeLessThan(toml.indexOf("[tui]"));
  // Symlinks stay intact
  expect(lstatSync(join(home, ".codex-t3code/infowork/config.toml")).isSymbolicLink()).toBe(true);
  expect(lstatSync(join(home, ".codex-t3code/moj/config.toml")).isSymbolicLink()).toBe(true);

  // Idempotent on second run
  const res2 = await runNastav(home);
  expect(res2.exitCode).toBe(0);
  expect(res2.stdout).toBe("");
});

test("t3-claude-fallback and limit-ping read Claude limits via CLIProxyAPI without ~/.claude/.credentials.json", async () => {
  activeProviders = ["claude"];
  const home = makeHome("fallback-proxy");
  const proc = Bun.spawn(
    [
      "python3",
      "-c",
      `import importlib.machinery, importlib.util; l = importlib.machinery.SourceFileLoader("fb", ${JSON.stringify(FALLBACK)}); s = importlib.util.spec_from_loader("fb", l); m = importlib.util.module_from_spec(s); l.exec_module(m); print(m.fetch_claude_usage())`,
    ],
    { env: { ...process.env, HOME: home }, stdout: "pipe", stderr: "pipe" },
  );
  const [exitCode, stdout] = await Promise.all([proc.exited, new Response(proc.stdout).text()]);
  expect(exitCode).toBe(0);
  expect(stdout.trim()).toBe("42.5");

  const proc2 = Bun.spawn(
    [
      "python3",
      "-c",
      `import importlib.machinery, importlib.util, json; l = importlib.machinery.SourceFileLoader("lp", ${JSON.stringify(LIMIT_PING)}); s = importlib.util.spec_from_loader("lp", l); m = importlib.util.module_from_spec(s); l.exec_module(m); print(json.dumps(m.cliproxy_claude_limits()))`,
    ],
    { env: { ...process.env, HOME: home }, stdout: "pipe", stderr: "pipe" },
  );
  const [ec2, out2] = await Promise.all([proc2.exited, new Response(proc2.stdout).text()]);
  expect(ec2).toBe(0);
  const [win, week] = JSON.parse(out2);
  expect(win[0]).toBe(12.5);
  expect(win[1]).toBe(Math.floor(Date.parse("2026-12-21T22:00:00+00:00") / 1000));
  expect(week[0]).toBe(42.5);
  expect(week[1]).toBe(Math.floor(Date.parse("2026-12-28T14:00:00+00:00") / 1000));
});
