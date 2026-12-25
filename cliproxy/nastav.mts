#!/usr/bin/env bun
// cliproxy-nastav: routes Claude Code (and Codex CLI once a Codex OAuth account is active in CLIProxyAPI)
// through Karchi's CLIProxyAPI proxy on asus (its Tailscale address, port 8317), and registers the CLIProxyAPI hub
// in T3 Code's usageLimitSources. OpenCode is never touched.
//
// Secrets live only in ~/.config/cliproxy/env (0600, outside git):
//   CLIPROXY_URL=http://<asus's Tailscale address>:8317
//   CLIPROXY_API_KEY=...
//   CLIPROXY_MANAGEMENT_KEY=...
//
// Safe to run repeatedly (called by install.sh every 3 minutes). Exits 0 quietly when ~/.config/cliproxy/env
// is absent. Never prints any secret value.
import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

type EnvConfig = {
  url: string;
  apiKey: string;
  managementKey: string;
};

type AuthFile = {
  id?: string;
  provider?: string;
  status?: string;
  disabled?: boolean;
};

type State = {
  t3SourceUrl?: string;
  t3SourceConfigured?: boolean;
};

const HOME = homedir();
const ENV_FILE = join(HOME, ".config/cliproxy/env");
const CLAUDE_SETTINGS = join(HOME, ".claude/settings.json");
const CODEX_CONFIG = join(HOME, ".codex/config.toml");
const T3_SETTINGS = join(HOME, ".t3/userdata/settings.json");
const STATE_FILE = join(HOME, ".local/state/cliproxy-nastav.json");

function parseEnv(file: string): EnvConfig | null {
  if (!existsSync(file)) return null;
  const map: Record<string, string> = {};
  for (const raw of readFileSync(file, "utf8").split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    const val = line.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
    map[key] = val;
  }
  const url = (map.CLIPROXY_URL ?? "").replace(/\/+$/, "");
  const apiKey = map.CLIPROXY_API_KEY ?? "";
  const managementKey = map.CLIPROXY_MANAGEMENT_KEY ?? "";
  if (!url || !apiKey || !managementKey) return null;
  return { url, apiKey, managementKey };
}

async function fetchActiveProviders(cfg: EnvConfig): Promise<Set<string> | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(`${cfg.url}/v0/management/auth-files`, {
      headers: { Authorization: `Bearer ${cfg.managementKey}` },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { files?: AuthFile[] };
    const active = new Set<string>();
    for (const f of body.files ?? []) {
      if (f.disabled) continue;
      const provider = (f.provider ?? "").toLowerCase();
      const status = (f.status ?? "").toLowerCase();
      if (provider && status !== "error" && status !== "disabled") {
        active.add(provider);
      }
    }
    return active;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function updateClaude(cfg: EnvConfig, hasClaude: boolean): string | null {
  if (!hasClaude || !existsSync(CLAUDE_SETTINGS)) return null;
  const data = JSON.parse(readFileSync(CLAUDE_SETTINGS, "utf8")) as Record<string, unknown>;
  const env = ((data.env ?? {}) as Record<string, unknown>);
  if (env.ANTHROPIC_BASE_URL === cfg.url && env.ANTHROPIC_AUTH_TOKEN === cfg.apiKey) return null;
  data.env = { ...env, ANTHROPIC_BASE_URL: cfg.url, ANTHROPIC_AUTH_TOKEN: cfg.apiKey };
  const tmp = `${CLAUDE_SETTINGS}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 });
  chmodSync(tmp, 0o600);
  renameSync(tmp, CLAUDE_SETTINGS);
  return "Claude -> proxy";
}

function tomlString(s: string): string {
  return JSON.stringify(s);
}

function updateCodex(cfg: EnvConfig, hasCodex: boolean): string | null {
  if (!hasCodex || !existsSync(dirname(CODEX_CONFIG))) return null;
  const target = existsSync(CODEX_CONFIG) ? realpathSync(CODEX_CONFIG) : CODEX_CONFIG;
  const old = existsSync(target) ? readFileSync(target, "utf8") : "";

  const lines = old.split("\n");
  // Remove existing top-level model_provider line and [model_providers.cliproxy] block
  const cleaned: string[] = [];
  let inSection = false;
  let inCliproxy = false;
  for (const line of lines) {
    const trimmed = line.trim();
    if (/^\[/.test(trimmed)) {
      inSection = true;
      if (/^\[model_providers\.cliproxy\]\s*$/.test(trimmed)) {
        inCliproxy = true;
        continue;
      }
      inCliproxy = false;
    }
    if (inCliproxy) continue;
    if (!inSection && /^model_provider\s*=/.test(trimmed)) continue;
    cleaned.push(line);
  }

  // Strip trailing blank lines before appending section
  while (cleaned.length > 0 && cleaned[cleaned.length - 1] === "") cleaned.pop();

  // Insert top-level model_provider = "cliproxy" before the first [section]
  // (after model_auto_compact_token_limit if present, so install.sh stays idempotent)
  const firstSection = cleaned.findIndex((l) => /^\s*\[/.test(l));
  const insertAt = firstSection === -1 ? cleaned.length : firstSection;
  cleaned.splice(insertAt, 0, `model_provider = "cliproxy"`);

  const block = [
    "",
    "[model_providers.cliproxy]",
    `name = "CLIProxyAPI"`,
    `base_url = ${tomlString(`${cfg.url}/v1`)}`,
    `wire_api = "responses"`,
    `requires_openai_auth = false`,
    `experimental_bearer_token = ${tomlString(cfg.apiKey)}`,
  ];
  const next = `${[...cleaned, ...block].join("\n")}\n`;
  if (next === old) return null;

  // Write in place so ~/.codex-t3code/{infowork,moj}/config.toml symlinks stay intact.
  writeFileSync(target, next, { mode: 0o600 });
  chmodSync(target, 0o600);
  return "Codex -> proxy";
}

function isPreservedT3Secret(val: unknown): boolean {
  if (typeof val === "object" && val !== null) return true;
  if (typeof val === "string" && /^•+$/.test(val.trim())) return true;
  return false;
}

function updateT3(cfg: EnvConfig, state: State): string | null {
  if (!existsSync(T3_SETTINGS)) return null;
  const text = readFileSync(T3_SETTINGS, "utf8");
  const settings = JSON.parse(text) as { usageLimitSources?: Record<string, Record<string, unknown>> };
  const sources = (settings.usageLimitSources ??= {});
  const existing = sources.cliproxy;

  // Respect user removal/edits once initially installed for this URL.
  if (state.t3SourceConfigured && state.t3SourceUrl === cfg.url && !existing) return null;

  // T3 masks saved managementKey as "••••••" (or a SecretReference object) in settings.json;
  // never overwrite an existing masked/secret key for the same URL or T3 re-masks it every 3 minutes.
  const sameUrl = existing && existing.kind === "cliproxy" && existing.url === cfg.url;
  const managementKey =
    sameUrl && isPreservedT3Secret(existing.managementKey) ? existing.managementKey : cfg.managementKey;
  const desired = {
    kind: "cliproxy",
    label: typeof existing?.label === "string" && existing.label.trim() ? existing.label : "CLIProxyAPI",
    url: cfg.url,
    managementKey,
    enabled: existing && typeof existing.enabled === "boolean" ? existing.enabled : true,
  };

  if (
    existing &&
    existing.kind === desired.kind &&
    existing.url === desired.url &&
    JSON.stringify(existing.managementKey) === JSON.stringify(desired.managementKey) &&
    existing.label === desired.label &&
    existing.enabled === desired.enabled
  ) {
    state.t3SourceConfigured = true;
    state.t3SourceUrl = cfg.url;
    return null;
  }

  sources.cliproxy = desired;
  // In place, not rename: T3 watches this file. Skip if T3 changed it concurrently.
  if (readFileSync(T3_SETTINGS, "utf8") !== text) return null;
  writeFileSync(T3_SETTINGS, `${JSON.stringify(settings, null, 2)}\n`);
  state.t3SourceConfigured = true;
  state.t3SourceUrl = cfg.url;
  return "T3 hub";
}

const cfg = parseEnv(ENV_FILE);
if (!cfg) process.exit(0);

const forceCodex = process.argv.includes("--force-codex");
const providers = await fetchActiveProviders(cfg);
if (!providers && !forceCodex) process.exit(0);
const hasClaude = providers ? providers.has("claude") : false;
const hasCodex = forceCodex || (providers ? providers.has("codex") : false);

const state: State = existsSync(STATE_FILE) ? (JSON.parse(readFileSync(STATE_FILE, "utf8")) as State) : {};
const stateBefore = JSON.stringify(state);
const changes: string[] = [];

const c1 = updateClaude(cfg, hasClaude);
if (c1) changes.push(c1);
const c2 = updateCodex(cfg, hasCodex);
if (c2) changes.push(c2);
const c3 = updateT3(cfg, state);
if (c3) changes.push(c3);

if (JSON.stringify(state) !== stateBefore) {
  mkdirSync(dirname(STATE_FILE), { recursive: true });
  writeFileSync(STATE_FILE, `${JSON.stringify(state, null, 2)}\n`);
}
if (changes.length > 0) {
  console.log(`ok cliproxy-nastav: ${changes.join(", ")}`);
}
