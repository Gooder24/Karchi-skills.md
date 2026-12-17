import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Runs the real CLI with its files in a temp dir; "sending" appends the thread id and message to a file.
function sandbox() {
  const dir = mkdtempSync(join(tmpdir(), "sleduj-"));
  const odoslane = join(dir, "odoslane.txt");
  const vstup = join(dir, "vstup.txt");
  writeFileSync(odoslane, "");
  writeFileSync(vstup, "commit existuje\n");
  const env = {
    ...process.env, SLEDUJ_CONFIG: join(dir, "c"), SLEDUJ_STAV: join(dir, "s"), SLEDUJ_BEZ_SYSTEMD: "1", SLEDUJ_HODINA: "12",
    SLEDUJ_POSLI: `printf '%s\\n%s\\n---\\n' "$1" "$2" >> ${odoslane}`,
  };
  const sleduj = (...args: string[]) => spawnSync("bun", [join(import.meta.dir, "sleduj.ts"), ...args], { env, encoding: "utf8" });
  const posts = () => readFileSync(odoslane, "utf8").split("---\n").filter(Boolean);
  return { sleduj, posts, vstup, env };
}

test("unchanged output sends nothing, a change sends one message with before and after", () => {
  const { sleduj, posts, vstup } = sandbox();
  expect(sleduj("add", "gh", "--vlakno", "T1", "--sprava", "Pozri žiadosť", "--", "cat", vstup).status).toBe(0);
  sleduj("run", "gh");
  sleduj("run", "gh");
  expect(posts()).toEqual([]);
  writeFileSync(vstup, "commit zmazaný\n");
  expect(sleduj("run", "gh").status).toBe(0);
  sleduj("run", "gh");
  expect(posts().length).toBe(1);
  expect(posts()[0]).toStartWith("T1\nPozri žiadosť");
  expect(posts()[0]).toContain("commit existuje");
  expect(posts()[0]).toContain("commit zmazaný");
});

test("a failing check is not a change; three failures in a row are reported once", () => {
  const { sleduj, posts, vstup } = sandbox();
  sleduj("add", "gh", "--vlakno", "T1", "--", "cat", vstup);
  sleduj("run", "gh");
  writeFileSync(vstup, "");
  sleduj("add", "gh", "--vlakno", "T1", "--", "cat", join(vstup, "nie"));
  for (let i = 0; i < 5; i++) sleduj("run", "gh");
  expect(posts().length).toBe(1);
  expect(posts()[0]).toContain("zlyhala 3×");
});

test("at night nothing runs", () => {
  const { sleduj, posts, vstup, env } = sandbox();
  sleduj("add", "gh", "--vlakno", "T1", "--", "cat", vstup);
  sleduj("run", "gh");
  writeFileSync(vstup, "iné\n");
  const r = spawnSync("bun", [join(import.meta.dir, "sleduj.ts"), "run", "gh"], { env: { ...env, SLEDUJ_HODINA: "23" }, encoding: "utf8" });
  expect(r.stdout).toContain("noc");
  expect(posts()).toEqual([]);
});

test("a watch added at night saves its first output at once, so a change before morning is seen", () => {
  const { sleduj, posts, vstup, env } = sandbox();
  sleduj("add", "gh", "--vlakno", "T1", "--", "cat", vstup);
  spawnSync("bun", [join(import.meta.dir, "sleduj.ts"), "run", "gh"], { env: { ...env, SLEDUJ_HODINA: "23" }, encoding: "utf8" });
  writeFileSync(vstup, "odpísal\n");
  sleduj("run", "gh");
  expect(posts().length).toBe(1);
  expect(posts()[0]).toContain("odpísal");
});

test("stop removes the watch", () => {
  const { sleduj, vstup } = sandbox();
  sleduj("add", "gh", "--vlakno", "T1", "--", "cat", vstup);
  expect(sleduj("stop", "gh").status).toBe(0);
  expect(sleduj("list").stdout).toContain("nič nesledujem");
});

test("a change in the first line of a long output is in the message", () => {
  const { sleduj, posts, vstup } = sandbox();
  const chvost = Array.from({ length: 200 }, (_, i) => `riadok ${i} ${"x".repeat(30)}`).join("\n");
  writeFileSync(vstup, `commit: je\n${chvost}\n`);
  sleduj("add", "gh", "--vlakno", "T1", "--", "cat", vstup);
  sleduj("run", "gh");
  writeFileSync(vstup, `commit: zmazaný\n${chvost}\n`);
  sleduj("run", "gh");
  expect(posts().length).toBe(1);
  expect(posts()[0]).toContain("Zmizlo: ```\ncommit: je\n```");
  expect(posts()[0]).toContain("Pribudlo: ```\ncommit: zmazaný\n```");
});

test("a replaced line shows even when both values also stand further down", () => {
  const { sleduj, posts, vstup } = sandbox();
  writeFileSync(vstup, "stav: A\nstav: A\nstav: B\n");
  sleduj("add", "gh", "--vlakno", "T1", "--", "cat", vstup);
  sleduj("run", "gh");
  writeFileSync(vstup, "stav: B\nstav: A\nstav: B\n");
  sleduj("run", "gh");
  expect(posts()[0]).toContain("Zmizlo: ```\nstav: A\n```");
  expect(posts()[0]).toContain("Pribudlo: ```\nstav: B\n```");
});

test("a watch added at night that fails runs only once before morning and sends nothing", () => {
  const { posts, vstup, env } = sandbox();
  const noc = (...args: string[]) => spawnSync("bun", [join(import.meta.dir, "sleduj.ts"), ...args], { env: { ...env, SLEDUJ_HODINA: "23" }, encoding: "utf8" });
  noc("add", "gh", "--vlakno", "T1", "--", "cat", join(vstup, "nie"));
  for (let i = 0; i < 4; i++) noc("run", "gh");
  expect(noc("run", "gh").stdout).toContain("noc");
  expect(posts()).toEqual([]);
});
