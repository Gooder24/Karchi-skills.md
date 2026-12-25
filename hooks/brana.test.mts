// node hooks/brana.test.mts
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { hostname } from "node:os";
import { waitsForOwnTask } from "./cakanie-hook.mts";

const out = "/tmp/claude-1000/-home-x/0b1/tasks/b1p7k2qsj.output";
const waits = (command: string, more = {}, top = {}) => waitsForOwnTask({ ...top, tool_input: { command, ...more } });
assert(waits(`until grep -q "^exit" ${out}; do sleep 10; done; tail ${out}`));
assert(waits(`f=${out}; timeout 590 bash -c "until grep -q x $f; do sleep 5; done"`));
assert(waits(`for i in $(seq 40); do [[ -s ${out} ]] && break; sleep 14; done`));
assert(waits(`sleep 1; for i in $(seq 40); do grep -q x ${out} && break; sleep 14; done`));
assert(waits(`timeout 30 bash -c 'until curl -s localhost:3000; do sleep 1; done'; until grep -q x ${out}; do sleep 10; done`));
assert(!waits(`for i in $(seq 5); do curl -s localhost && break; sleep 2; done; sleep 30; tail ${out}`));
// A loop counts whole: the word done inside it, a loop in a loop, a part of a second.
assert(waits(`for i in $(seq 40); do grep -q done ${out} && break; sleep 14; done`));
assert(waits(`for i in $(seq 40); do if grep -q x ${out}; then echo done; break; fi; sleep 14; done`));
assert(waits(`for i in $(seq 60); do for f in ${out} b; do grep -q x $f || continue 2; done; sleep 10; done`));
assert(waits(`for i in $(seq 600); do grep -q x ${out} && break; sleep 0.5; done`));
assert(waits(`until timeout 5 bash -c "grep -q x ${out}"; do sleep 10; done`));
assert(waits(`D=15; until grep -q x ${out}; do sleep $D; done`));
assert(waits(`until [[ -s ${out} ]] do sleep 5; done`));
assert(waits(`until grep -q x ${out}; do for p in 1 2; do curl $p & done; sleep 14; done`));
assert(waits(`until grep -q x ${out}; do echo "$(date) done"; sleep 10; done`));
assert(!waits(`while read -r l; do echo "$l"; done < ${out}; sleep 2; curl -s localhost`));
assert(!waits(`timeout -k 5 30 bash -c 'until grep -q x ${out}; do sleep 1; done'`));
assert(!waits(`git commit -m "agents wait while tests do not sleep"; tail ${out}`));
// A word in a quoted text starts no loop and hides none; timeout 0 never ends.
assert(waits(`echo "for build" && until grep -q x ${out}; do sleep 10; done`));
assert(waits(`echo "waiting (for build)"; until grep -q x ${out}; do sleep 10; done`));
assert(!waits(`echo "while testing"; for f in a b; do sleep 1; cat "$f"; done; tail ${out}`));
assert(waits(`timeout 0 bash -c 'until grep -q x ${out}; do sleep 10; done'`));
assert(!waits(`timeout --kill-after 5 0.5m bash -c 'until grep -q x ${out}; do sleep 1; done'`));
assert(!waits(`timeout 30.0 bash -c 'until grep -q x ${out}; do sleep 2; done'`));
// A bounded wait in a loop is as long as all its rounds.
assert(waits(`while ! grep -q x ${out}; do timeout 10 bash -c 'sleep 5'; done`));
assert(waits(`for i in 1 2 3; do timeout 60 bash -c 'until grep -q x ${out}; do sleep 1; done'; done`));
assert(waits(`for i in $(seq 9); do timeout 60 bash -c 'until grep -q x ${out}; do sleep 1; done'; done`));
assert(!waits(`sleep 5; timeout 60 bash -c 'until grep -q ready ${out}; do sleep 1; done'; timeout 60 bash -c 'cat ${out}'`));
// Without a loop it lasts only as long as its own sleeps; the word for in a message is none.
assert(!waits(`sleep 40; timeout 60 bash -c 'echo "waiting for server"; sleep 1'; tail ${out}`));
assert(!waits(`timeout 60 bash -c 'sleep 2; curl -s localhost:3000'; timeout 60 bash -c 'sleep 2; curl -s localhost:3001'; tail ${out}`));
assert(!waits(`for u in $(seq 1 10); do timeout 10 bash -c 'sleep 0.2; curl -s localhost'; done; tail ${out}`));
assert(waits(`sleep 240; tail -5 ${out}`));
assert(waits(`timeout 5 curl -s localhost; until grep -q x ${out}; do sleep 10; done`));
assert(waits(`sleep 5m; tail ${out}`));
assert(!waits(`timeout 1m bash -c 'until grep -q x ${out}; do sleep 1; done'`));
assert(!waits(`tail -5 ${out}`));
assert(!waits(`sleep 20; tail -5 ${out}`));
assert(!waits(`timeout 60 bash -c 'until grep -q ready ${out}; do sleep 1; done'`));
assert(!waits(`until grep -q x ${out}; do sleep 1; done`, { timeout: 45_000 }));
assert(!waits(`until grep -q x ${out}; do sleep 1; done`, { run_in_background: true }));
assert(!waits(`until grep -q x ${out}; do sleep 1; done`, {}, { agent_id: "a1" }));
assert(!waits(`cat > a.md <<'E'\nuntil grep -q x ${out}; do sleep 9; done\nE\nls`));
assert(!waits(`until curl -s localhost:3000; do sleep 5; done`));

const gate = (args: string[], event: object, env = {}) =>
  spawnSync("sh", [`${import.meta.dirname}/brana.sh`, ...args], {
    input: JSON.stringify(event), encoding: "utf8", env: { ...process.env, T3CODE_THREAD_ID: "t", ...env },
  });
const loop = { hook_event_name: "PreToolUse", tool_input: { command: `until grep -q x ${out}; do sleep 9; done` } };
assert.match(gate(["tazke"], loop).stdout, /"deny"/);
assert.equal(gate(["tazke"], loop, { T3CODE_THREAD_ID: "" }).stdout, "");
const plain = gate(["tazke"], { tool_input: { command: "ls" } });
assert.equal(plain.stdout + plain.stderr + plain.status, "0");
const weak = ["karchi", "dell-latitude-e5440", "thinkpad-e540"].includes(hostname());
assert.equal(gate(["tazke"], { tool_input: { command: "cd a && bun run typecheck" } }).stdout.includes("tazke"), weak);
const started = { tool_name: "Bash", tool_response: { stdout: "a\\nb", backgroundTaskId: "b12345678" } };
assert.match(gate(["pozadie"], started).stdout, /b12345678/);
assert.equal(gate(["pozadie"], { tool_name: "Bash", tool_response: { stdout: "" } }).stdout, "");
assert.equal(gate(["overenie", "plan"], {}, { OVERENIE_GATE: "" }).status, 0);
assert.equal(gate(["domov-po"], { tool_input: { command: "ls" } }).status, 0);
const write = (file_path: string, content = "") => gate(["domov-pred"], { tool_name: "Write", tool_input: { file_path, content } }).stdout;
const t3 = `${process.env.HOME}/.t3`;
assert.match(write(`${t3}/userdata/settings.json`), /"deny"/);
assert.match(write("~/.t3/userdata/settings.json"), /"deny"/);
assert.equal(write(`${t3}/userdata/attachments/a.txt`), "");
assert.equal(write(`${t3}/scratch/x/a.md`, `{"file_path":"${t3}/userdata/settings.json"}`), "");
console.log("ok");
