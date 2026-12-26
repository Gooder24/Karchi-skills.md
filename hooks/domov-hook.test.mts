// node hooks/domov-hook.test.mts
import assert from "node:assert/strict";
import { namesX270, strayOf, strays } from "./domov-hook.mts";

assert.deepEqual(strays(["Downloads", "Work", "school", "osobné", "osobné".normalize("NFD"), ".cache", "", "x.txt", " .codex"]), ["x.txt", " .codex"]);

const paths: [string, string | undefined][] = [
  ["/home/karchi/poznamka.md", "poznamka.md"],
  ["~/test/a.ts", "test"],
  ["a/../../b.txt", "b.txt"],
  ["/home/karchi/Work/a.txt", undefined],
  ["/home/karchi/.config/x", undefined],
  ["~/Downloads/x", undefined],
  ["/tmp/x", undefined],
  ["/home/karchista/x", undefined],
];
for (const [path, want] of paths) assert.equal(strayOf(path, "/home/karchi", "/home/karchi/Work"), want, path);

for (const c of [
  "ssh x270 'touch ~/a'",
  "scp a x270:",
  "rsync a karchi@100.64.0.1:b",
  "for m in asus x270; do ssh $m ls; done",
  "sftp x270",
]) assert.ok(namesX270(c), c);
for (const c of [
  "ssh asus ls",
  "cat karchi-os/README.md",
  "echo max2700",
  "stroj x270",
  "pozri x270",
  "rg x270 stroje.md",
  "cd ~/.cache/zaloha-x270 && ls",
]) assert.ok(!namesX270(c), c);
console.log("ok domov-hook");
