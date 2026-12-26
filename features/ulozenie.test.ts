// self-update/uloz.sh: a change left on one machine reaches the others, a conflict loses nothing (2026-12-26).
import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const SKRIPT = join(import.meta.dir, "../self-update/uloz.sh");
const sveta: string[] = [];
function svet() {
  const d = mkdtempSync(join(tmpdir(), "uloz-")); sveta.push(d);
  const env = { ...process.env, GIT_CONFIG_GLOBAL: join(d, "gitconfig"), GIT_CONFIG_SYSTEM: "/dev/null" };
  writeFileSync(env.GIT_CONFIG_GLOBAL, "[user]\nname=t\nemail=t@example.test\n[init]\ndefaultBranch=main\n");
  const git = (kde: string, ...a: string[]) => {
    const r = spawnSync("git", ["-C", join(d, kde), ...a], { env, encoding: "utf8" });
    if (r.status) throw new Error(`git ${a.join(" ")}: ${r.stderr}`);
    return r.stdout.trim();
  };
  git(".", "init", "-q", "--bare", "hub"); git(".", "clone", "-q", "hub", "a");
  writeFileSync(join(d, "a/skill.md"), "jedna\n"); git("a", "add", "-A"); git("a", "commit", "-qm", "x"); git("a", "push", "-q", "origin", "HEAD:main");
  git(".", "clone", "-q", "hub", "b");
  const uloz = (kde: string, extra: Record<string, string> = {}) =>
    spawnSync("bash", [SKRIPT], { encoding: "utf8", env: { ...env, KS_REPO: join(d, kde), KS_HOST: kde, XDG_STATE_HOME: join(d, `stav-${kde}`), KS_KLUD: "0", KS_WEB_KOD: "404", ...extra } });
  const problem = (kde: string) => { const f = join(d, `stav-${kde}/karchi-skills/problem`); return existsSync(f) ? readFileSync(f, "utf8").trim() : ""; };
  const pis = (f: string, t: string) => writeFileSync(join(d, f), t);
  const citaj = (f: string) => readFileSync(join(d, f), "utf8");
  return { d, git, uloz, problem, pis, citaj };
}
process.on("exit", () => sveta.forEach((d) => rmSync(d, { recursive: true, force: true })));

test("zabudnutá zmena aj nový a zmazaný súbor prídu na druhý stroj", () => {
  const s = svet();
  s.pis("a/novy.md", "nový\n"); s.pis("a/skill.md", "dva\n"); s.uloz("a"); s.uloz("b");
  expect([s.citaj("b/novy.md"), s.citaj("b/skill.md"), s.git("a", "status", "--porcelain")]).toEqual(["nový\n", "dva\n", ""]);
  rmSync(join(s.d, "b/novy.md")); s.uloz("b"); s.uloz("a");
  expect(existsSync(join(s.d, "a/novy.md"))).toBe(false);
  expect(s.git("a", "rev-parse", "HEAD")).toBe(s.git("b", "rev-parse", "HEAD"));
});

test("rozrobenú prácu nechá, ale novinky stiahne", () => {
  const s = svet();
  s.pis("b/iny.md", "z b\n"); s.uloz("b");
  s.pis("a/skill.md", "píšem\n"); s.uloz("a", { KS_KLUD: "900" });
  expect([s.citaj("a/iny.md"), s.git("a", "status", "--porcelain"), s.problem("a")]).toEqual(["z b\n", "M skill.md", ""]);
});

test("verejné repo: nič neodošle, len to ohlási; po uložení hlásenie zmizne", () => {
  const s = svet(); const pred = s.git("hub", "rev-parse", "main");
  s.pis("a/skill.md", "súkromné\n"); s.uloz("a", { KS_WEB_KOD: "200" });
  expect(s.git("hub", "rev-parse", "main")).toBe(pred); expect(s.problem("a")).toContain("neuložené súbory: 1");
  s.uloz("a", { KS_WEB_KOD: "000" }); expect(s.git("hub", "rev-parse", "main")).toBe(pred);
  s.uloz("a"); expect(s.problem("a")).toBe("");
});

test("token a .env neodošle a nechá ich na disku", () => {
  const s = svet(); const pred = s.git("hub", "rev-parse", "main");
  s.pis("a/skill.md", `kľúč ghp_${"a".repeat(36)}\n`); s.uloz("a"); expect(s.problem("a")).toContain("token");
  s.pis("a/skill.md", "jedna\n"); s.pis("a/.env", "X=1\n"); s.uloz("a"); expect(s.problem("a")).toContain(".env");
  expect(s.git("hub", "rev-parse", "main")).toBe(pred); expect(s.citaj("a/.env")).toBe("X=1\n");
});

test("konflikt: zmena ostane na vetve a stroj má verziu z GitHubu", () => {
  const s = svet();
  s.pis("a/skill.md", "z a\n"); s.uloz("a"); s.pis("b/skill.md", "z b\n"); s.uloz("b");
  const v = s.git("hub", "for-each-ref", "--format=%(refname:short)", "refs/heads/konflikt");
  expect(v).toStartWith("konflikt/b-"); expect(s.git("hub", "show", `${v}:skill.md`)).toBe("z b");
  expect([s.citaj("b/skill.md"), s.git("b", "status", "--porcelain")]).toEqual(["z a\n", ""]);
});

test("zabudnutý commit odošle, aj keď GitHub medzitým postúpil", () => {
  const s = svet();
  s.pis("a/dva.md", "2\n"); s.git("a", "add", "-A"); s.git("a", "commit", "-qm", "zabudnutý");
  s.pis("b/tri.md", "3\n"); s.uloz("b"); s.uloz("a"); s.uloz("b");
  expect([s.citaj("b/dva.md"), s.citaj("a/tri.md")]).toEqual(["2\n", "3\n"]);
});
