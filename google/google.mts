#!/usr/bin/env bun
// google: unified agent CLI for both of Karchi's Google accounts on every machine (runs on asus, elsewhere over ssh).
//
//   google status
//   google <moj|karel> <service> <action> [flags...]   (official gwscli with isolated XDG_CONFIG_HOME per account)
//   google <moj|karel> auth <status|setup|login|...>   (manages gwscli OAuth for that account)
//   google <moj|karel> keep <status|list|search|get|add> [flags...]
//
// Accounts:
//   moj   -> karollupi6@gmail.com
//   karel -> karelluptak@gmail.com
import { existsSync, mkdirSync } from "node:fs";
import { homedir, hostname } from "node:os";
import { dirname, join } from "node:path";
import { runKeep, keepProfileDir, keepStatusSummary } from "./keep.mts";

export type AccountAlias = "moj" | "karel";

export const ACCOUNTS: Record<AccountAlias, { email: string; label: string }> = {
  moj: { email: "karollupi6@gmail.com", label: "Môj" },
  karel: { email: "karelluptak@gmail.com", label: "Môj (Karel)" },
};

const ASUS_HOST = "asus-vivobook-x1504v";

export function resolveAccount(raw: string | undefined): AccountAlias | null {
  if (!raw) return null;
  const v = raw.trim().toLowerCase();
  if (v === "moj" || v === "môj" || v === "karollupi6@gmail.com") return "moj";
  if (v === "karel" || v === "karelluptak@gmail.com") return "karel";
  return null;
}

export function configDirFor(alias: AccountAlias): string {
  const root = process.env.GOOGLE_CONFIG_ROOT ?? join(homedir(), ".config/google-ucet");
  return join(root, alias);
}

function gwscliBin(): string {
  return process.env.GOOGLE_GWSCLI ?? Bun.which("gwscli") ?? join(homedir(), ".local/bin/gwscli");
}

function usage(): never {
  console.error(`Použitie:
  google status
  google <moj|karel> <služba> <akcia> [voľby...]
  google <moj|karel> auth <status|setup|login|logout|refresh|reset> [voľby...]
  google <moj|karel> keep <status|list|search|get|add> [voľby...]

Účty:
  moj    karollupi6@gmail.com
  karel  karelluptak@gmail.com

Služby gwscli: drive, docs, sheets, slides, calendar, tasks, people, gmail, chat
Nápoveda služby: google moj drive --help`);
  process.exit(2);
}

export function shellQuote(arg: string): string {
  return `'${arg.replace(/'/g, "'\\''")}'`;
}

export function buildRemoteCommand(args: string[]): string {
  const inner = ["~/.local/bin/google", ...args.map(shellQuote)].join(" ");
  return `bash -lc ${shellQuote(inner)}`;
}

async function runOnAsus(args: string[]): Promise<never> {
  const remoteCmd = buildRemoteCommand(args);
  const proc = Bun.spawn(["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=20", "asus", remoteCmd], {
    stdin: "inherit",
    stdout: "inherit",
    stderr: "inherit",
  });
  const code = await proc.exited;
  if (code === 255) console.error("google: asus neodpovedá cez ssh (zisti `stroj asus`)");
  process.exit(code);
}

async function runGwscli(alias: AccountAlias, rest: string[]): Promise<number> {
  const bin = gwscliBin();
  if (!existsSync(bin)) {
    console.error(`google: na asuse chýba gwscli (${bin}). Nainštaluj: curl -fsSL https://dl.google.com/workspace-cli/install.sh | bash`);
    return 1;
  }
  const cfg = configDirFor(alias);
  mkdirSync(cfg, { recursive: true, mode: 0o700 });
  const env: Record<string, string | undefined> = {
    ...process.env,
    XDG_CONFIG_HOME: cfg,
  };
  const proc = Bun.spawn([bin, ...rest], {
    env,
    stdin: "inherit",
    stdout: "inherit",
    stderr: "inherit",
  });
  return await proc.exited;
}

async function gwscliStatusLine(alias: AccountAlias): Promise<string> {
  const bin = gwscliBin();
  const cfg = configDirFor(alias);
  const clientFile = join(cfg, "gwscli", "client_credentials.json");
  if (!existsSync(bin)) return "chýba gwscli binárka";
  if (!existsSync(clientFile)) return "chýba OAuth klient (client_credentials.json)";
  const proc = Bun.spawn([bin, "auth", "status"], {
    env: { ...process.env, XDG_CONFIG_HOME: cfg },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  const out = (await new Response(proc.stdout).text()).trim();
  const err = (await new Response(proc.stderr).text()).trim();
  await proc.exited;
  const text = [out, err].filter(Boolean).join("\n");
  const userMatch = text.match(/Logged in as the following user:\s*(\{[^\n]+\})/);
  const scopeCount = (text.match(/^\s*-\s+https:\/\//gm) ?? []).length;
  if (userMatch) {
    let name = userMatch[1]!;
    try {
      const parsed = JSON.parse(name) as { name?: string };
      if (parsed.name) name = parsed.name;
    } catch {}
    return `prihlásený ako ${name}${scopeCount ? ` (${scopeCount} rozsahov)` : ""}`;
  }
  const compact = text.replace(/\s+/g, " ").trim();
  return compact || "neznámy stav";
}

async function printStatus(): Promise<number> {
  const json = process.argv.includes("--json");
  const rows: Array<{
    alias: AccountAlias;
    email: string;
    gwscli: string;
    keep: { profileExists: boolean; profileDir: string; state: string };
  }> = [];

  for (const alias of ["moj", "karel"] as const) {
    const gws = await gwscliStatusLine(alias);
    const keep = keepStatusSummary(alias);
    rows.push({
      alias,
      email: ACCOUNTS[alias].email,
      gwscli: gws,
      keep: {
        profileExists: keep.exists,
        profileDir: keepProfileDir(alias),
        state: keep.summary,
      },
    });
  }

  if (json) {
    console.log(JSON.stringify(rows, null, 2));
    return 0;
  }
  for (const r of rows) {
    console.log(`${r.alias} (${r.email})`);
    console.log(`  gwscli: ${r.gwscli}`);
    console.log(`  keep:   ${r.keep.state}`);
  }
  return 0;
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  if (args.length === 0 || args[0] === "-h" || args[0] === "--help") usage();

  if (hostname() !== ASUS_HOST && process.env.GOOGLE_LOCAL !== "1") {
    await runOnAsus(args);
  }

  if (args[0] === "status") {
    process.exit(await printStatus());
  }

  const alias = resolveAccount(args[0]);
  if (!alias) {
    console.error(`google: neznámy účet „${args[0]}“. Použi moj (${ACCOUNTS.moj.email}) alebo karel (${ACCOUNTS.karel.email}).`);
    process.exit(2);
  }

  const rest = args.slice(1);
  if (rest.length === 0) usage();

  if (rest[0] === "keep") {
    const code = await runKeep(alias, ACCOUNTS[alias].email, rest.slice(1));
    process.exit(code);
  }

  const code = await runGwscli(alias, rest);
  process.exit(code);
}
