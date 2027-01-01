// bun test: thresholds with made-up numbers, a sparse file on a real filesystem, the daily run and its inbox line.
// Everything goes to a temporary folder that is removed afterwards; the real inbox and state are never touched.
import { afterAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PRAHY } from "./disk-strazca.ts";

const SKRIPT = join(import.meta.dir, "disk-strazca.ts");
const TMP = mkdtempSync(join(tmpdir(), "disk-strazca-test-"));
afterAll(() => rmSync(TMP, { recursive: true, force: true }));

let n = 0;
/** A fresh state folder, no inbox and nothing measured unless the test says otherwise. */
function spusti(args: string[], extra: Record<string, string> = {}) {
  const stav = join(TMP, `stav-${n++}`);
  const r = spawnSync(process.execPath, [SKRIPT, ...args], {
    encoding: "utf8",
    env: { ...process.env, DISK_STRAZCA_STAV: stav, DISK_STRAZCA_INBOX: "", DISK_STRAZCA_WEFT: "", DISK_STRAZCA_STROJE: "", DISK_STRAZCA_MIESTA: join(TMP, "nic"), ...extra },
  });
  return { ...r, stav };
}
const G = 1024 * 1024; // KiB in a GiB
const df = (celkomG: number, volneG: number) => `${celkomG * G} ${(celkomG - volneG) * G} ${volneG * G}`;
const diskRiadky = (out: string) => out.split("\n").filter((r) => /^(ok|WARN|FAIL)\s+disk/.test(r));

describe("thresholds from one constant, made-up numbers in DISK_STRAZCA_DF", () => {
  test("PRAHY are the agreed defaults", () => {
    expect(PRAHY).toEqual({ FAIL: { volneG: 5, obsadenePct: 95 }, WARN: { volneG: 20, obsadenePct: 90 } });
  });
  const pripady: [string, number, number, string][] = [
    ["plenty of room", 1000, 200, "ok"],
    ["exactly 20 G free and 80 % used", 100, 20, "ok"],
    ["below 20 G free", 100, 15, "WARN"],
    ["above 90 % used", 1000, 80, "WARN"],
    ["below 5 G free", 50, 4, "FAIL"],
    ["above 95 % used", 1000, 40, "FAIL"],
    ["asus on 7 December: 7.2 G of 477 G", 477, 7.2, "FAIL"],
  ];
  for (const [popis, celkom, volne, cakany] of pripady) {
    test(`${popis}: ${cakany}`, () => {
      const r = spusti(["riadok"], { DISK_STRAZCA_DF: df(celkom, volne) });
      expect(r.status).toBe(0);
      const riadky = diskRiadky(r.stdout);
      expect(riadky).toHaveLength(1);
      expect(riadky[0].split(/\s+/)[0]).toBe(cakany);
      expect(riadky[0]).toMatch(/ G free \(\d+(\.\d)? %\) of /);
    });
  }
  for (const zly of ["abc", "   ", "1 2", "-1 0 0"]) {
    test(`a broken DISK_STRAZCA_DF "${zly}" fails loudly instead of reporting ok`, () => {
      const r = spusti(["riadok"], { DISK_STRAZCA_DF: zly });
      expect(r.status).not.toBe(0);
      expect(diskRiadky(r.stdout)).toHaveLength(0);
    });
  }
});

describe("allocated blocks, not apparent size", () => {
  // A real tmpfs of 20 G + 100 M in a user namespace (no root): statfs and du see what is really allocated.
  test("a 1 G sparse file that takes under 1 MB raises no WARN; 200 MB of real data does", () => {
    const mnt = join(TMP, "mnt");
    mkdirSync(mnt);
    const sh = `set -e
      mount -t tmpfs -o size=20580m none "$1"
      truncate -s 1G "$1/riedky.img"
      echo "apparent $(stat -c %s "$1/riedky.img") allocated $(du -k "$1/riedky.img" | cut -f1)"
      DISK_STRAZCA_KOREN="$1" "$2" "$3" riadok
      DISK_STRAZCA_KOREN="$1" DISK_STRAZCA_MIESTA="$1" "$2" "$3" > /dev/null
      head -c 200M /dev/zero > "$1/plny"
      DISK_STRAZCA_KOREN="$1" "$2" "$3" riadok`;
    const stav = join(TMP, "stav-riedky");
    const r = spawnSync("unshare", ["--user", "--map-root-user", "--mount", "sh", "-c", sh, "sh", mnt, process.execPath, SKRIPT], {
      encoding: "utf8",
      env: { ...process.env, DISK_STRAZCA_STAV: stav, DISK_STRAZCA_INBOX: "" },
    });
    expect(r.stderr).toBe("");
    expect(r.status).toBe(0);
    const [, apparent, allocated] = r.stdout.match(/apparent (\d+) allocated (\d+)/) ?? [];
    expect(Number(apparent)).toBe(2 ** 30);
    expect(Number(allocated)).toBeLessThan(1024);
    const [riedky, plny] = diskRiadky(r.stdout);
    expect(riedky).toMatch(/^ok\s+disk .*: 20\.1 G free/);
    expect(plny).toMatch(/^WARN\s+disk .*: 19\.9 G free/);
    // The daily run measured the sparse file by its blocks too: under 1 MB, so not among the entries of 1 G and more.
    const v = JSON.parse(readFileSync(join(stav, "posledny.json"), "utf8"));
    expect(v.miesta[0].spoluB).toBeLessThan(1024 * 1024);
    expect(v.miesta[0].polozky).toEqual([]);
  });
});

describe("the daily run", () => {
  const inbox = join(TMP, "inbox.md");
  const miesto = join(TMP, "miesto");
  const zaklad = "# Inbox\n\n## P1 teraz\n- [ ] 2026-12-01 · niečo iné\n\n## P2 ďalej\n\n## Hotové\n";
  mkdirSync(join(miesto, "velky"), { recursive: true });
  writeFileSync(join(miesto, "maly.txt"), "x".repeat(10_000));

  test("ok writes the result and history and no inbox line", () => {
    writeFileSync(inbox, zaklad);
    const r = spusti([], { DISK_STRAZCA_DF: df(1000, 200), DISK_STRAZCA_INBOX: inbox, DISK_STRAZCA_MIESTA: miesto });
    expect(r.status).toBe(0);
    for (const f of ["posledny.json", "posledny.txt", "historia.tsv"]) expect(existsSync(join(r.stav, f))).toBe(true);
    const v = JSON.parse(readFileSync(join(r.stav, "posledny.json"), "utf8"));
    expect(v.koren.stav).toBe("ok");
    expect(v.miesta[0].vsetkych).toBe(2);
    expect(readFileSync(inbox, "utf8")).toBe(zaklad);
  });

  test("FAIL adds one line under P1, a second run adds none, and nothing is deleted", () => {
    writeFileSync(inbox, zaklad);
    const pred = spawnSync("ls", ["-lAR", miesto], { encoding: "utf8" }).stdout;
    const env = { DISK_STRAZCA_DF: df(477, 3), DISK_STRAZCA_INBOX: inbox, DISK_STRAZCA_MIESTA: miesto };
    expect(spusti([], env).status).toBe(0);
    expect(spusti([], env).status).toBe(0);
    const riadky = readFileSync(inbox, "utf8").split("\n");
    const moje = riadky.filter((r) => r.includes("úloha „disk-strazca“"));
    expect(moje).toHaveLength(1);
    expect(moje[0].length).toBeLessThanOrEqual(300);
    expect(moje[0]).not.toContain("najviac");
    expect(riadky.indexOf(moje[0])).toBe(riadky.indexOf("## P1 teraz") + 1);
    expect(riadky).toContain("- [ ] 2026-12-01 · niečo iné");
    expect(spawnSync("ls", ["-lAR", miesto], { encoding: "utf8" }).stdout).toBe(pred);
  });

  test("WARN goes under P2", () => {
    writeFileSync(inbox, zaklad);
    expect(spusti([], { DISK_STRAZCA_DF: df(100, 15), DISK_STRAZCA_INBOX: inbox, DISK_STRAZCA_MIESTA: miesto }).status).toBe(0);
    const riadky = readFileSync(inbox, "utf8").split("\n");
    expect(riadky[riadky.indexOf("## P2 ďalej") + 1]).toContain("úloha „disk-strazca“");
  });

  test("a WARN line under P2 moves to P1 when the disk reaches FAIL, still only one", () => {
    writeFileSync(inbox, zaklad);
    const env = { DISK_STRAZCA_INBOX: inbox, DISK_STRAZCA_MIESTA: miesto };
    expect(spusti([], { ...env, DISK_STRAZCA_DF: df(100, 15) }).status).toBe(0);
    expect(spusti([], { ...env, DISK_STRAZCA_DF: df(477, 3) }).status).toBe(0);
    const riadky = readFileSync(inbox, "utf8").split("\n");
    const moje = riadky.filter((r) => r.includes("úloha „disk-strazca“"));
    expect(moje).toHaveLength(1);
    expect(riadky.indexOf(moje[0])).toBe(riadky.indexOf("## P1 teraz") + 1);
  });

  test("Weft gets one message when the disk gets worse, none while it stays, and a failed send is tried again", async () => {
    const weft = join(TMP, "weft");
    mkdirSync(weft, { recursive: true });
    writeFileSync(join(weft, "hermes.access_token"), "skuska-token\n");
    writeFileSync(join(weft, "hermes.room_id"), "!izba:example\n");
    const prislo: { auth: string | null; path: string; body: { msgtype: string; body: string } }[] = [];
    let odmietni = true;
    const server = Bun.serve({ port: 0, hostname: "127.0.0.1", async fetch(req) {
      if (odmietni) return new Response("", { status: 500 });
      prislo.push({ auth: req.headers.get("authorization"), path: new URL(req.url).pathname, body: await req.json() });
      return Response.json({ event_id: "$e" });
    } });
    const stav = join(TMP, "stav-weft");
    const run = async (volneG: number) => {
      const p = Bun.spawn([process.execPath, SKRIPT], { stdout: "pipe", stderr: "pipe", env: { ...process.env, DISK_STRAZCA_STAV: stav, DISK_STRAZCA_INBOX: "", DISK_STRAZCA_STROJE: "",
        DISK_STRAZCA_MIESTA: miesto, DISK_STRAZCA_WEFT: weft, DISK_STRAZCA_WEFT_URL: `http://127.0.0.1:${server.port}`, DISK_STRAZCA_DF: df(100, volneG) } });
      return { code: await p.exited, err: await new Response(p.stderr).text() };
    };
    try {
      const zle = await run(15); // WARN while the homeserver answers 500
      expect(zle.code).toBe(0);
      expect(zle.err).toContain("next run tries again");
      odmietni = false;
      expect((await run(15)).code).toBe(0); // WARN again: now it goes out
      expect((await run(14)).code).toBe(0); // still WARN: nothing
      expect((await run(3)).code).toBe(0); // FAIL: one more
      expect((await run(3)).code).toBe(0); // still FAIL: nothing
      expect((await run(50)).code).toBe(0); // ok again
      expect((await run(15)).code).toBe(0); // WARN after ok: one more
    } finally {
      server.stop(true);
    }
    expect(prislo.map((x) => x.body.body.split(":")[0])).toEqual(["Skúška, čísla sú vymyslené. Na disku ubúda miesta", "Skúška, čísla sú vymyslené. Disk je skoro plný", "Skúška, čísla sú vymyslené. Na disku ubúda miesta"]);
    expect(prislo[0]!.auth).toBe("Bearer skuska-token");
    expect(prislo[0]!.path).toStartWith("/_matrix/client/v3/rooms/!izba%3Aexample/send/m.room.message/");
    expect(prislo[0]!.body.msgtype).toBe("m.text");
    expect(prislo[1]!.body.body).toContain("voľných 3");
  });

  test("a broken posledny.json never hides the disk line", () => {
    for (const obsah of ["{}", '{"miesta":null}', '{"cas":"zle","miesta":[]}', '{"cas":"2026-12-07T10:00:00Z","miesta":[{}]}', "nie json"]) {
      const stav = join(TMP, `stav-zly-${n++}`);
      mkdirSync(stav);
      writeFileSync(join(stav, "posledny.json"), obsah);
      const r = spawnSync(process.execPath, [SKRIPT, "riadok"], {
        encoding: "utf8",
        env: { ...process.env, DISK_STRAZCA_STAV: stav, DISK_STRAZCA_DF: df(477, 3) },
      });
      expect(r.status).toBe(0);
      expect(diskRiadky(r.stdout)).toEqual([expect.stringMatching(/^FAIL\s+disk/)]);
      expect(r.stdout).toContain("WARN  the daily space report cannot be read");
      expect(r.stdout).not.toContain("NaN");
    }
  });

  test("the doctor's line reads the last run; a stale run is its own WARN, not a second disk line", () => {
    const r = spusti([], { DISK_STRAZCA_DF: df(477, 3), DISK_STRAZCA_MIESTA: miesto });
    const env = { DISK_STRAZCA_STAV: r.stav, DISK_STRAZCA_DF: df(477, 3) };
    const cerstvy = spawnSync(process.execPath, [SKRIPT, "riadok"], { encoding: "utf8", env: { ...process.env, ...env } });
    expect(diskRiadky(cerstvy.stdout)).toHaveLength(1);
    expect(cerstvy.stdout).toContain("nothing is deleted by itself");
    expect(cerstvy.stdout).not.toContain("daily space report");
    const v = JSON.parse(readFileSync(join(r.stav, "posledny.json"), "utf8"));
    v.cas = new Date(Date.now() - 3 * 86_400_000).toISOString();
    writeFileSync(join(r.stav, "posledny.json"), JSON.stringify(v));
    const stary = spawnSync(process.execPath, [SKRIPT, "riadok"], { encoding: "utf8", env: { ...process.env, ...env } });
    expect(diskRiadky(stary.stdout)).toHaveLength(1);
    expect(stary.stdout).toMatch(/^WARN  the daily space report is from /m);
  });
});

test("homes of the machines: percent limits, one message per state that got worse, retried when it did not go out", async () => {
  const spravy: string[] = [];
  let hore = false;
  const server = Bun.serve({ port: 0, async fetch(r) { if (!hore) return new Response("", { status: 502 }); spravy.push(((await r.json()) as { body: string }).body); return Response.json({}); } });
  const weft = join(TMP, "weft-domovy"); mkdirSync(weft);
  writeFileSync(join(weft, "hermes.access_token"), "t"); writeFileSync(join(weft, "hermes.room_id"), "!r:x");
  const stav = join(TMP, "stav-domovy");
  const beh = async (stroje: string) => {
    const p = Bun.spawn([process.execPath, SKRIPT], { stdout: "pipe", env: { ...process.env, DISK_STRAZCA_STAV: stav, DISK_STRAZCA_INBOX: "", DISK_STRAZCA_MIESTA: join(TMP, "nic"),
      DISK_STRAZCA_DF: df(1000, 500), DISK_STRAZCA_WEFT: weft, DISK_STRAZCA_WEFT_URL: `http://127.0.0.1:${server.port}`, DISK_STRAZCA_STROJE: stroje } });
    return new Response(p.stdout).text();
  };
  const plny = `e540 ${df(52, 1)};dell ${df(42, 12)};x270`;
  expect(await beh(plny)).toContain("did not go out");
  hore = true;
  const out = await beh(plny);
  expect(out).toMatch(/FAIL\s+home on e540: 1\.0 G free/);
  expect(out).toMatch(/ok\s+home on dell/);
  expect(out).toContain("x270: not reachable");
  await beh(plny);
  expect(spravy).toHaveLength(1);
  expect(spravy[0]).toContain("e540 má voľných 1.0 G");
  await beh(`e540 ${df(52, 20)}`);
  await beh(plny);
  expect(spravy).toHaveLength(2);
  server.stop(true);
});
