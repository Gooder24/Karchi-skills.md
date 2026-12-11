// node --test meshcore/radio.test.mts
import assert from "node:assert/strict";
import { test } from "node:test";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { chunks, lockRadio, relayHops } from "./radio.mts";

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

// LOG_RX_DATA push: [0x88, snr*4, rssi, header, (4 transport bytes), path length, path…, payload…]
test("a flood packet passed on by repeaters counts its hops, whatever the hash size", () => {
  assert.equal(relayHops(Uint8Array.from([0x88, 40, 200, 0x11, 0x42, 1, 2, 3, 4, 9])), 2); // flood, 2 hops of 2 B
  assert.equal(relayHops(Uint8Array.from([0x88, 40, 200, 0x10, 7, 7, 7, 7, 0x01, 5, 9])), 1); // transport flood
  assert.equal(relayHops(Uint8Array.from([0x88, 40, 200, 0x11, 0x00, 9])), 0); // straight from a radio in range
  assert.equal(relayHops(Uint8Array.from([0x88, 40, 200, 0x12, 0x03, 1, 2, 3, 9])), 0); // direct: the path is the way ahead
});
