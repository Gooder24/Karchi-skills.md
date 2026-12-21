#!/usr/bin/env bun
// cliproxy-katalog: model catalog for CLIProxyAPI on asus = the official router-for-me catalog plus the Claude
// models it does not list yet (Karchi, 2026-12-21: Opus 5.6 failed with "unknown provider for model").
// config.yaml points `models.catalog` at ~/.config/cliproxyapi/models.json; the proxy reloads the file itself.
//
// Each extra model is a copy of an official entry under a new id. Once the official catalog lists that id, its own
// entry wins and the extra is no longer used, so EXTRA only ever needs additions. Remove an entry when it is
// official for good.
//
// Called by install.sh on asus every 3 minutes; fetches at most every 3 hours (or with --teraz). Never touches
// the file when the fetch fails, so the proxy keeps the last good catalog.
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

const EXTRA = [
  { id: "claude-opus-5-6", from: "claude-opus-5-5", name: "Claude Opus 5.6" },
  { id: "claude-sonnet-5-6", from: "claude-sonnet-5-5", name: "Claude Sonnet 5.6" },
];

const SOURCES = [
  "https://raw.githubusercontent.com/router-for-me/models/refs/heads/main/models.json",
  "https://models.router-for.me/models.json",
];
const HOME = homedir();
const CONFIG = join(HOME, ".config/cliproxyapi/config.yaml");
const OUT = join(HOME, ".config/cliproxyapi/models.json");
const MAX_AGE_MS = 3 * 60 * 60 * 1000;

type Model = { id: string; display_name?: string; created?: number } & Record<string, unknown>;
type Catalog = Record<string, unknown> & { claude: Model[] };

async function fetchOfficial(): Promise<Catalog> {
  const errors: string[] = [];
  for (const url of SOURCES) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as Catalog;
      if (!Array.isArray(data.claude) || data.claude.length === 0) throw new Error("no claude section");
      return data;
    } catch (e) {
      errors.push(`${url}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  throw new Error(errors.join("; "));
}

function withExtras(data: Catalog): Catalog {
  const have = new Set(data.claude.map((m) => m.id));
  for (const x of EXTRA) {
    if (have.has(x.id)) continue;
    const base = data.claude.find((m) => m.id === x.from);
    if (!base) continue;
    data.claude.unshift({ ...structuredClone(base), id: x.id, display_name: x.name });
  }
  return data;
}

// Points config.yaml at OUT. The file is local (outside git, holds keys), so only the models section is touched.
function ensureConfig(): boolean {
  const text = readFileSync(CONFIG, "utf8");
  const line = `  catalog: "${OUT}"`;
  if (text.includes(line)) return false;
  let next: string;
  if (/^models:\s*$/m.test(text)) {
    next = /^  catalog:.*$/m.test(text)
      ? text.replace(/^  catalog:.*$/m, line)
      : text.replace(/^models:\s*$/m, `models:\n${line}`);
  } else {
    next = text.replace(/^(config-version:.*\n)/m, `$1models:\n${line}\n`);
    if (next === text) next = `models:\n${line}\n${text}`;
  }
  writeFileSync(`${CONFIG}.tmp`, next, { mode: 0o600 });
  renameSync(`${CONFIG}.tmp`, CONFIG);
  return true;
}

const force = process.argv.includes("--teraz");
if (!existsSync(CONFIG)) process.exit(0);
const fresh = existsSync(OUT) && Date.now() - statSync(OUT).mtimeMs < MAX_AGE_MS;
if (force || !fresh) {
  try {
    const json = `${JSON.stringify(withExtras(await fetchOfficial()), null, 2)}\n`;
    const old = existsSync(OUT) ? readFileSync(OUT, "utf8") : "";
    mkdirSync(dirname(OUT), { recursive: true });
    if (json === old) {
      const now = new Date();
      utimesSync(OUT, now, now); // same content: only bump mtime so the next fetch waits 3 hours again
    } else {
      writeFileSync(`${OUT}.tmp`, json);
      renameSync(`${OUT}.tmp`, OUT);
      console.log(`ok cliproxy katalóg ${OUT}`);
    }
  } catch (e) {
    console.error(`<4>cliproxy-katalog: oficiálny katalóg sa nestiahol (${e instanceof Error ? e.message : e}); ostáva starý`);
    if (!existsSync(OUT)) process.exit(1);
  }
}
if (existsSync(OUT) && ensureConfig()) console.log(`ok cliproxyapi config.yaml models.catalog → ${OUT}`);
