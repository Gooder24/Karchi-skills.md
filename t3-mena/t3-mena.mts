#!/usr/bin/env bun
// t3-mena: names T3's provider instances by whose account they use (Karchi, 2026-12-18), so the model picker
// always shows which tokens are eSYST's and which are his own.
//
//   an account with an @esyst.sk mail       -> "eSYST"   (Claude administrativa@, Codex Infowork info@)
//   any other account, or one with no mail   -> "Môj"     (Codex karollupi6@, OpenCode, Pi, Antigravity)
//   a second instance of the same owner     -> "Môj (Karel)" through SUFFIX, so the two stay apart
//
// The mail comes from the instance's own sign-in: Codex auth.json (id_token) in its shadow home, Claude's
// .claude.json in its home. A Codex or Claude instance whose mail cannot be read keeps its name.
// install.sh runs it on every update (every 3 minutes), so a new sign-in or instance gets its name by itself.
//
//   t3-mena               fix the names, print what changed
//   t3-mena --skontroluj  print every instance with its mail and name, exit 1 when a name is wrong
// Way out: drop the t3-mena lines from install.sh; names it set stay until changed in T3 Settings.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const HOME = homedir();
const SETTINGS = join(HOME, ".t3/userdata/settings.json");
const SUFFIX: Record<string, string> = { antigravity_karel: "Karel" };

type Instance = {
  driver?: string;
  displayName?: string;
  config?: { homePath?: string; shadowHomePath?: string };
};

const readJson = (path: string): unknown => {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return undefined;
  }
};

const home = (path: string | undefined) => (path ? path.replace(/^~(?=\/|$)/, HOME) : "");

function codexMail(instance: Instance): string | undefined {
  const dir = home(instance.config?.shadowHomePath) || home(instance.config?.homePath) || join(HOME, ".codex");
  const auth = readJson(join(dir, "auth.json")) as { tokens?: { id_token?: string } } | undefined;
  const payload = auth?.tokens?.id_token?.split(".")[1];
  if (!payload) return undefined;
  try {
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { email?: unknown };
    return typeof claims.email === "string" ? claims.email : undefined;
  } catch {
    return undefined;
  }
}

function claudeMail(instance: Instance): string | undefined {
  const dir = home(instance.config?.homePath) || HOME;
  const config = readJson(join(dir, ".claude.json")) as { oauthAccount?: { emailAddress?: unknown } } | undefined;
  const mail = config?.oauthAccount?.emailAddress;
  return typeof mail === "string" ? mail : undefined;
}

/** The mail of the account, null for a driver without accounts of ours, undefined when it cannot be read. */
function mailOf(instance: Instance): string | null | undefined {
  if (instance.driver === "codex") return codexMail(instance);
  if (instance.driver === "claudeAgent") return claudeMail(instance);
  return null;
}

function nameFor(id: string, mail: string | null): string {
  const owner = mail?.toLowerCase().endsWith("@esyst.sk") ? "eSYST" : "Môj";
  return SUFFIX[id] ? `${owner} (${SUFFIX[id]})` : owner;
}

if (!existsSync(SETTINGS)) process.exit(0);
const text = readFileSync(SETTINGS, "utf8");
const settings = JSON.parse(text) as { providerInstances?: Record<string, Instance> };
const instances = settings.providerInstances ?? {};
const check = process.argv.includes("--skontroluj");
const changes: string[] = [];
let wrong = false;

for (const [id, instance] of Object.entries(instances)) {
  const mail = mailOf(instance);
  const want = mail === undefined ? instance.displayName : nameFor(id, mail);
  if (check) {
    const ok = want === instance.displayName;
    wrong ||= !ok;
    console.log(`${ok ? "ok " : "ZLÉ"} ${id}\t${mail ?? (mail === null ? "-" : "mail sa nedá prečítať")}\t${instance.displayName ?? "(bez mena)"}${ok ? "" : ` -> ${want}`}`);
  } else if (want !== undefined && want !== instance.displayName) {
    changes.push(`${id}: ${instance.displayName ?? "(bez mena)"} -> ${want}`);
    instance.displayName = want;
  }
}

if (check) process.exit(wrong ? 1 : 0);
if (changes.length) {
  // In place, not a rename: T3 watches this very file. Written only when T3 did not change it meanwhile.
  if (readFileSync(SETTINGS, "utf8") !== text) process.exit(0);
  writeFileSync(SETTINGS, `${JSON.stringify(settings, null, 2)}\n`);
  console.log(`ok t3-mena: ${changes.join(", ")}`);
}
