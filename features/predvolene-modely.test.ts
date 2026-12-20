// Karchi's two wishes of 2026-12-20: a new thread starts with the newest Opus or, while Claude's week is used up, with
// the newest Codex model the account offers (Sol before Astra of the same version); and T3 shows how much of
// OpenCode's free daily limit is used.
//
//   bun test features/predvolene-modely.test.ts
import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Call, pool } from "../opencode-zadarmo/limit.mts";

const home = mkdtempSync(join(tmpdir(), "predvolene-"));
afterAll(() => rmSync(home, { recursive: true, force: true }));
const put = (path: string, data: unknown) => {
  mkdirSync(join(home, path, ".."), { recursive: true });
  writeFileSync(join(home, path), JSON.stringify(data));
};
const offers = (instance: string, slugs: string[], standard = slugs[0]) =>
  put(`.t3/caches/${instance}.json`, { models: slugs.map((slug) => ({ slug, isDefault: slug === standard })) });
const SETTINGS = ".t3/userdata/settings.json";
const selection = () => JSON.parse(readFileSync(join(home, SETTINGS), "utf8")).defaultModelSelection;
const week = (used: number) => {
  for (const lane of ["codex-infowork", "codex-moj"])
    put(`.local/state/limit-ping/${lane}.json`, { week: { used: 0, resets: Date.now() / 1000 + 9999 } });
  const env = { ...process.env, HOME: home };
  const run = Bun.spawnSync([join(import.meta.dir, "../limit-fallback/t3-claude-fallback"), String(used)], { env });
  expect(run.stderr.toString()).toBe("");
  return selection();
};
const opus = (model: string) => ({ instanceId: "claudeAgent", model, options: [{ id: "effort", value: "high" }] });

test("new threads take the newest model of the account, on high", () => {
  put(SETTINGS, { defaultModelSelection: opus("claude-opus-5-5") });
  offers("claudeAgent", ["claude-opus-5-5", "claude-fable-5-2", "claude-opus-5"]);
  offers("codex_infowork", ["gpt-6.3-astra", "gpt-6.2-astra", "gpt-6.2-sol", "gpt-6-luna"]);
  expect(week(50)).toEqual(opus("claude-opus-5-5"));
  const high = { instanceId: "codex_infowork", options: [{ id: "reasoningEffort", value: "high" }] };
  expect(week(99)).toEqual({ ...high, model: "gpt-6.3-astra" });
  offers("codex_infowork", ["gpt-6.3-astra", "gpt-6.3-sol", "gpt-6.2-sol"]);
  expect(week(99)).toEqual({ ...high, model: "gpt-6.3-sol" });
  offers("claudeAgent", ["claude-opus-5-6", "claude-opus-5-5"]);
  expect(week(1)).toEqual(opus("claude-opus-5-6")); // after the reset, the Opus released meanwhile
  offers("claudeAgent", ["claude-opus-6", "claude-opus-5-6"]);
  expect(week(2)).toEqual(opus("claude-opus-6"));
});

test("a model Karchi chose himself stays", () => {
  put(SETTINGS, { defaultModelSelection: opus("claude-sonnet-5-5") });
  offers("claudeAgent", ["claude-opus-6"]);
  expect(week(2)).toEqual(opus("claude-sonnet-5-5"));
});

test("an account without Sol or Astra gets the model it does offer", () => {
  put(SETTINGS, { defaultModelSelection: opus("claude-opus-6") });
  offers("codex_infowork", ["gpt-6-luna", "gpt-5.6-luna"]);
  expect(week(99).model).toBe("gpt-6-luna");
});

test("OpenCode's bar: the share of the usual pool, full once refused, empty again after the refill", () => {
  const HOUR = 3_600_000;
  const start = Date.parse("2026-12-20T00:30:00Z");
  const day = (back: number, ok: number, refused: boolean): Call[] => [
    ...Array.from({ length: ok }, (_, i): Call => [start - back * 24 * HOUR + i * 1000, false]),
    ...(refused ? [[start - back * 24 * HOUR + 9 * HOUR, true] as Call] : []),
  ];
  const past = [...day(1, 200, true), ...day(2, 260, true), ...day(3, 300, true), ...day(4, 20, false)];
  const now = start + 10 * HOUR;
  expect(pool([...past, ...day(0, 130, false)], now)).toEqual({
    used: 130, size: 260, usedPercent: 50, label: "Dnes 130 z ~260 volaní", resetsAt: "2026-12-21T00:30:00.000Z",
  });
  expect(pool([...past, ...day(0, 210, true)], now)).toMatchObject({ usedPercent: 100, label: "Dnes minuté po 210 volaniach" });
  expect(pool([...past, ...day(0, 280, false)], now).usedPercent).toBe(99);
  expect(pool([...past, ...day(0, 210, true)], now + 24 * HOUR).usedPercent).toBe(0);
});
