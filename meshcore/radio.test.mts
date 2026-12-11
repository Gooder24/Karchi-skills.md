// node --test meshcore/radio.test.mts
import assert from "node:assert/strict";
import { test } from "node:test";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { chunks, lockRadio } from "./radio.mts";

const fits = (pieces: string[], size: number) => pieces.every((p) => p.length > 0 && Buffer.byteLength(p) <= size);

test("a thread list splits between lines, not inside a title", () => {
  const list = "66cd33 ▶ X270 Mesh Access via Exter\ndfd261 ✓ Drafty správ pre žiakov\nc313ef ✓ Porovnanie promptovania s \n5e6e4f ✓ Firemné zdieľanie a správa\n2ac59f ✓ Obsah úložiska a odstránen";
  const pieces = chunks(list, 140);
  assert.equal(pieces.join(""), list);
  assert.ok(fits(pieces, 140));
  assert.ok(pieces[0]!.endsWith("\n"));
});

test("prose splits at a space", () => {
  const text = "slovo ".repeat(80);
  const pieces = chunks(text, 140);
  assert.equal(pieces.join(""), text);
  assert.ok(fits(pieces, 140));
  assert.ok(pieces.slice(0, -1).every((p) => p.endsWith(" ")));
});

test("text without spaces still fits and never splits a UTF-8 character", () => {
  for (const text of ["ž".repeat(200), "a".repeat(400), "👍".repeat(90)]) {
    const pieces = chunks(text, 140);
    assert.equal(pieces.join(""), text);
    assert.ok(fits(pieces, 140));
  }
});

test("a short text is one piece", () => {
  assert.deepEqual(chunks("? | ls", 160), ["? | ls"]);
});

// /dev/null stands in for the radio's tty: the lock is named after the device, it never opens it.
test("of eight programs that want the radio at once, exactly one gets it", async () => {
  const tries = await Promise.allSettled(Array.from({ length: 8 }, () => lockRadio("/dev/null")));
  const won = tries.filter((t) => t.status === "fulfilled");
  assert.equal(won.length, 1);
  assert.ok(tries.every((t) => t.status === "fulfilled" || /in use/.test(String(t.reason))));
  (won[0] as PromiseFulfilledResult<() => void>).value();
  await new Promise((r) => setTimeout(r, 50));
  (await lockRadio("/dev/null"))();
});

test("a holder killed by SIGTERM or SIGKILL leaves the radio free", async () => {
  for (const signal of ["SIGTERM", "SIGKILL"] as const) {
    const child = spawn(process.execPath, ["--input-type=module", "-e",
      `const { lockRadio } = await import(${JSON.stringify(new URL("./radio.mts", import.meta.url).href)});
       await lockRadio("/dev/null"); console.log("locked"); setInterval(() => {}, 1000);`], { stdio: ["ignore", "pipe", "inherit"] });
    await once(child.stdout!, "data");
    await assert.rejects(lockRadio("/dev/null"), /in use/);
    child.kill(signal);
    await once(child, "exit");
    (await lockRadio("/dev/null"))();
  }
});
