import { expect, test } from "bun:test";
import { rozhodni, type Beh, type Codex } from "./limit-vlakno.ts";

const beh = (provider: string, o: Partial<Beh> = {}): Beh => ({ runId: "r1", status: "failed", provider, limit: true, ...o });
const volno: Codex = { tyzden: 0, resety: 1 };
const kam = (b: Beh | undefined, codex: Codex = volno, hotove: string[] = [], minute: string[] = []) => {
  const k = rozhodni(b, hotove, codex, minute);
  return k.druh === "prepni" ? k.na.provider : k.druh;
};

test("Claude goes to Astra", () => expect(kam(beh("claudeAgent"))).toBe("codex_infowork"));
test("Claude goes to Astra also when Codex does not answer", () => expect(kam(beh("claudeAgent"), undefined)).toBe("codex_infowork"));
test("Claude skips Astra only when its week and resets are gone", () => {
  expect(kam(beh("claudeAgent"), { tyzden: 100, resety: 0 })).toBe("antigravity_m_j");
  expect(kam(beh("claudeAgent"), { tyzden: 100, resety: 1 })).toBe("codex_infowork");
});
test("Astra's week: reset first, then Neon", () => {
  expect(kam(beh("codex_infowork"), { tyzden: 100, resety: 1 })).toBe("reset");
  expect(kam(beh("codex_infowork"), { tyzden: 100, resety: 0 })).toBe("antigravity_m_j");
});
test("Astra's 5 hours never cost the reset", () => expect(kam(beh("codex_infowork"), { tyzden: 60, resety: 1 })).toBe("nic"));
test("Astra waits when Codex does not say its limit", () => expect(rozhodni(beh("codex_infowork"), [], undefined, []).druh).toBe("nic"));
test("one Gemini account after the other, then nothing", () => {
  expect(kam(beh("antigravity_m_j"))).toBe("antigravity_karel");
  expect(kam(beh("antigravity_karel"), volno, [], ["antigravity_m_j"])).toBe("nic");
});
test("nothing without a limit, while running, or for a run already handled", () => {
  expect(kam(undefined)).toBe("nic");
  expect(kam(beh("claudeAgent", { limit: false }))).toBe("nic");
  expect(kam(beh("claudeAgent", { status: "running" }))).toBe("nic");
  expect(kam(beh("claudeAgent"), volno, ["r1"])).toBe("nic");
});

// The whole look with a fake T3, Codex and database: what a test of the decision alone cannot see.
import { Database } from "bun:sqlite";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

function stroj(settled: boolean) {
  const d = mkdtempSync(join(tmpdir(), "limit-vlakno-"));
  const db = new Database(join(d, "db"), { create: true });
  db.run("CREATE TABLE orchestration_v2_projection_runs (run_id, thread_id, ordinal, status, provider_instance_id)");
  db.run("CREATE TABLE orchestration_v2_projection_turn_items (run_id, type, payload_json)");
  db.run("INSERT INTO orchestration_v2_projection_runs VALUES ('r1','v',1,'failed','codex_infowork'), ('r2','v',2,'queued','codex_infowork')");
  db.run(`INSERT INTO orchestration_v2_projection_turn_items VALUES ('r1','error','{"failure":{"class":"usage_limit"}}')`);
  db.close();
  const prikaz = (meno: string, telo: string) => { writeFileSync(join(d, meno), telo); chmodSync(join(d, meno), 0o755); };
  prikaz("t3", `#!/bin/sh\n[ "$2" = show ] && { echo '{"thread":{"settled":${settled},"archived":false}}'; exit 0; }\necho "$2" >> ${d}/t3.log\n[ "$2" = send ] && [ -e ${d}/send-padne ] && exit 1\nexit 0\n`);
  // A week that is used up until the reset, and one credit; the same key twice answers alreadyRedeemed.
  prikaz("codex", `#!/usr/bin/env bun
import { appendFileSync, existsSync, writeFileSync } from "node:fs";
for await (const l of console) { const m = JSON.parse(l); if (m.id !== 2) continue;
  const po = existsSync("${d}/reset");
  let result = { rateLimits: { primary: { usedPercent: po ? 0 : 100, windowDurationMins: 10080 } }, rateLimitResetCredits: { availableCount: po ? 0 : 1 } };
  if (m.method.endsWith("consume")) { appendFileSync("${d}/kluce", m.params.idempotencyKey + "\\n"); if (existsSync("${d}/odmietni")) { console.log('{"id":2,"error":{"code":-1}}'); continue; } writeFileSync("${d}/reset", ""); result = { outcome: po ? "alreadyRedeemed" : "reset" }; }
  console.log(JSON.stringify({ id: 2, result })); }
`);
  writeFileSync(join(d, "v.json"), JSON.stringify({ od: new Date().toISOString(), hotove: [], minute: {}, zaznam: [] }));
  const pozri = () => Bun.spawnSync([process.execPath, join(import.meta.dir, "limit-vlakno.ts"), "run", "v"], {
    env: { ...process.env, LIMIT_VLAKNO_DB: join(d, "db"), LIMIT_VLAKNO_STAV: d, LIMIT_VLAKNO_T3: join(d, "t3"), LIMIT_VLAKNO_CODEX: join(d, "codex") },
  }).exitCode;
  const riadky = (f: string) => existsSync(join(d, f)) ? readFileSync(join(d, f), "utf8").trim().split("\n") : [];
  return { d, pozri, riadky, koniec: () => rmSync(d, { recursive: true }) };
}

test("a thread T3 settled by itself still goes on, once, also with a message queued behind", () => {
  const s = stroj(true);
  expect([s.pozri(), s.pozri()]).toEqual([0, 0]);
  expect(s.riadky("t3.log")).toEqual(["send"]);
  expect(s.riadky("kluce").length).toBe(1);
  s.koniec();
});

test("a message lost after the reset is sent on the next look with the same key", () => {
  const s = stroj(false);
  writeFileSync(join(s.d, "send-padne"), "");
  expect(s.pozri()).toBe(1);
  rmSync(join(s.d, "send-padne"));
  expect([s.pozri(), s.pozri()]).toEqual([0, 0]);
  expect(s.riadky("t3.log")).toEqual(["send", "send"]);
  expect(s.riadky("kluce").length).toBe(2);
  expect(new Set(s.riadky("kluce")).size).toBe(1);
  s.koniec();
});

test("a reset Codex keeps refusing ends with Neon, not in a loop", () => {
  const s = stroj(false);
  writeFileSync(join(s.d, "odmietni"), "");
  expect(Array.from({ length: 7 }, s.pozri)).toEqual([1, 1, 1, 1, 1, 0, 0]);
  expect(s.riadky("kluce").length).toBe(5);
  expect(s.riadky("t3.log")).toEqual(["configure", "send"]);
  s.koniec();
});
