// bun test: a made-up home with its own T3 database; the real ~/.t3 is never touched.
import { Database } from "bun:sqlite";
import { afterAll, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dovod } from "./upratovac.ts";

const TMP = mkdtempSync(join(tmpdir(), "upratovac-test-"));
afterAll(() => rmSync(TMP, { recursive: true, force: true }));
const DEN = 86_400_000, t = Date.now();
const stare = { titul: "x", zmena: t - 4 * DEN, snoozed: 0, pripnute: false, pracuje: false };

test("the rule: 3 days, and every reason to stay", () => {
  const d = (v: object, zmena = t - 4 * DEN, kto?: string, nechaj = false, zaloha = t) => dovod(t, [{ ...stare, ...v }], zmena, kto, nechaj, zaloha);
  expect(d({})).toBeNull();
  expect(d({ zmena: t - 2 * DEN })).toContain("pracovalo");
  expect(d({}, t - 2 * DEN)).toContain("pracovalo");
  expect(d({ snoozed: t + DEN })).toBe("snoozed");
  expect(d({ snoozed: t - DEN })).toBeNull();
  expect(d({ pripnute: true })).toBe("pripnuté");
  expect(d({ pracuje: true })).toContain("pracuje");
  expect(d({}, 0, "služba")).toBe("služba");
  expect(d({}, 0, undefined, true)).toBe(".nechaj");
  expect(d({}, 0, undefined, false, t - 3 * DEN)).toContain("zálohu");
  expect(dovod(t, undefined, 0, undefined, false, t)).toBe("nemá vlákno");
  // one thread of two that share the folder is still in use
  expect(dovod(t, [stare, { ...stare, zmena: t }], 0, undefined, false, t)).toContain("pracovalo");
});

/** ctime cannot be set back, so the run sees a clock 4 days ahead. */
function beh(home: string, args: string[], zaloha: string) {
  const pred = join(TMP, "hodiny.ts");
  writeFileSync(pred, `const n = Date.now; Date.now = () => n() + ${4 * DEN};`);
  return spawnSync(process.execPath, ["--preload", pred, join(import.meta.dir, "upratovac.ts"), ...args], { encoding: "utf8", env: { ...process.env, UPRATOVAC_HOME: home, UPRATOVAC_ZALOHA: zaloha } });
}

test("a whole run: dry first, then only the unused folder is emptied", () => {
  const home = join(TMP, "home"), sc = join(home, ".t3/scratch"), von = join(TMP, "mimo");
  mkdirSync(join(home, ".t3/userdata"), { recursive: true });
  mkdirSync(join(home, ".config/systemd/user"), { recursive: true });
  mkdirSync(von); writeFileSync(join(von, "foto.jpg"), "x");
  const db = new Database(join(home, ".t3/userdata/statev2.sqlite"));
  db.exec(`create table orchestration_v2_projection_threads (thread_id, project_id, title, updated_at, payload_json);
    create table orchestration_v2_projection_runs (thread_id, status, requested_at, completed_at);
    create table scheduled_tasks (thread_id, enabled); create table projection_projects (project_id, workspace_root)`);
  const iso = new Date().toISOString();
  for (const m of ["stare", "snoozed", "sluzba", "pomocne", "uloha"]) {
    mkdirSync(join(sc, m, "pod"), { recursive: true }); writeFileSync(join(sc, m, "pod/a.txt"), m);
    db.query("insert into orchestration_v2_projection_threads values (?, 'p', ?, ?, ?)").run(m, m, iso,
      JSON.stringify({ worktreePath: join(sc, m), snoozedUntil: m === "snoozed" ? new Date(t + 30 * DEN).toISOString() : null }));
  }
  db.query("insert into scheduled_tasks values ('uloha', 1)").run();
  db.close();
  mkdirSync(join(sc, "bez-vlakna")); writeFileSync(join(sc, "bez-vlakna/a"), "x");
  symlinkSync(von, join(sc, "stare/odkaz"));
  mkdirSync(join(sc, "stare/ro"), { mode: 0o700 }); writeFileSync(join(sc, "stare/ro/a"), "x"); spawnSync("chmod", ["500", join(sc, "stare/ro")]);
  writeFileSync(join(home, ".config/systemd/user/x.service"), "ExecStart=%h/.t3/scratch/sluzba/run.sh\n");
  writeFileSync(join(sc, "sluzba/run.sh"), `cat ${sc}/pomocne/pod/a.txt\n`);
  const zaloha = join(TMP, "posledna"); writeFileSync(zaloha, "x");
  const plne = () => readdirSync(sc).filter((m) => existsSync(join(sc, m, "pod/a.txt"))).sort();

  expect(beh(home, ["zmaz"], zaloha).stdout).toContain("vyprázdnené: 0"); // the backup is 4 days old by that clock
  const buduca = new Date(t + 4 * DEN); utimesSync(zaloha, buduca, buduca);
  expect(beh(home, [], zaloha).stdout).toContain("vyprázdnilo by sa: 1");
  expect(plne()).toHaveLength(5);
  const r = beh(home, ["zmaz"], zaloha);
  expect(r.status).toBe(0);
  expect(plne()).toEqual(["pomocne", "sluzba", "snoozed", "uloha"]);
  expect(readdirSync(join(sc, "stare"))).toEqual(["SUBORY-VYMAZANE.md"]);
  expect(existsSync(join(sc, "bez-vlakna/a"))).toBe(true);
  expect(existsSync(join(von, "foto.jpg"))).toBe(true); // behind a link, not ours
  expect(beh(home, ["zmaz"], zaloha).stdout).toContain("vyprázdnené: 0");
  rmSync(join(home, ".t3/userdata/statev2.sqlite"));
  expect(beh(home, ["zmaz"], zaloha).status).not.toBe(0); // no database, nothing deleted
  expect(plne()).toHaveLength(4);
});
