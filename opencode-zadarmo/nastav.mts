#!/usr/bin/env bun
// opencode-nastav: OpenCode on this machine starts with its strongest free model, and T3 shows its free daily limit
// (Karchi, 2026-12-20). install.sh runs it on every update; each thing is set once, so what Karchi changes or removes
// in T3's Settings afterwards stays his. A new BEST here reaches every machine again.
//
// BEST is the highest score on the Artificial Analysis Intelligence Index among the free models OpenCode offers
// (2026-12-20, v5.1: DeepSeek V4.1 Flash 1214 38, Muse Ember 1.1 37; Hy4 flash and MiMo-V2.6 far lower).
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const BEST = "opencode/deepseek-v4.1-flash-free";
// The Tailscale address of a machine by its Tailscale name; addresses are not written in this public repo.
const tailnetIp = (name: string) =>
  spawnSync("tailscale", ["ip", "-4", name], { encoding: "utf8", timeout: 10_000 }).stdout?.trim().split("\n")[0] || name;
const SOURCE = { kind: "http", label: "OpenCode", url: `http://${tailnetIp("asus-vivobook-x1504v")}:3781/`, managementKey: "", enabled: true };

const HOME = homedir();
const SETTINGS = join(HOME, ".t3/userdata/settings.json");
const DONE = join(HOME, ".local/state/opencode-zadarmo.json");
const CONFIG = join(HOME, ".config/opencode");

type Settings = {
  usageLimitSources?: Record<string, unknown>;
  providerModelPreferences?: Record<string, { hiddenModels?: string[]; modelOrder?: string[] }>;
};

if (!existsSync(SETTINGS)) process.exit(0);
const done: { t3?: string; cli?: string; source?: string } = existsSync(DONE) ? JSON.parse(readFileSync(DONE, "utf8")) : {};
const changes: string[] = [];

const text = readFileSync(SETTINGS, "utf8");
const settings = JSON.parse(text) as Settings;
if (done.t3 !== BEST) {
  // T3 starts an account with the first model of its order when the catalog names no default (OpenCode has none).
  const preferences = (settings.providerModelPreferences ??= {});
  const { hiddenModels = [], modelOrder = [] } = preferences.opencode ?? {};
  preferences.opencode = { hiddenModels, modelOrder: [BEST, ...modelOrder.filter((slug) => slug !== BEST)] };
  done.t3 = BEST;
  changes.push(`T3 ${BEST}`);
}
if (done.source !== SOURCE.url) {
  (settings.usageLimitSources ??= {}).opencode = SOURCE;
  done.source = SOURCE.url;
  changes.push("limit v T3");
}
if (changes.length) {
  // In place, not a rename: T3 watches this very file. Written only when T3 did not change it meanwhile.
  if (readFileSync(SETTINGS, "utf8") !== text) process.exit(0);
  writeFileSync(SETTINGS, `${JSON.stringify(settings, null, 2)}\n`);
}

if (done.cli !== BEST) {
  const file = ["opencode.jsonc", "opencode.json"].map((name) => join(CONFIG, name)).find(existsSync) ?? join(CONFIG, "opencode.json");
  const config = existsSync(file) ? (Bun.JSONC.parse(readFileSync(file, "utf8")) as object) : { $schema: "https://opencode.ai/config.json" };
  mkdirSync(CONFIG, { recursive: true });
  writeFileSync(file, `${JSON.stringify({ ...config, model: BEST }, null, 2)}\n`);
  done.cli = BEST;
  changes.push(`opencode ${BEST}`);
}
if (changes.length) {
  mkdirSync(join(DONE, ".."), { recursive: true });
  writeFileSync(DONE, `${JSON.stringify(done, null, 2)}\n`);
  console.log(`ok opencode-nastav: ${changes.join(", ")}`);
}
