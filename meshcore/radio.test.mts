// node --test meshcore/radio.test.mts
import assert from "node:assert/strict";
import { test } from "node:test";
import { chunks } from "./radio.mts";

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
