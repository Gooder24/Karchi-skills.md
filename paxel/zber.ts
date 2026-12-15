// Zber histórie konverzácií s AI do formátu Claude Code (.jsonl), ktorý číta paxel-lite bez úprav.
// Spúšťa ho príkaz `paxel` (paxel/paxel); ručne:
//
//   bun zber.ts <výstup> <druh>:<stroj>:<cesta> ...
//
// Druhy zdrojov:
//   t3v2      T3 Code, statev2.sqlite (všetci poskytovatelia: Claude, Codex, OpenCode, Antigravity)
//   t3v1      starý T3 Code, state.sqlite (archív do 10/2026)
//   claude    priečinok ~/.claude/projects (relácie, ktoré nebežali cez T3 ani `claude -p`)
//   codex     priečinok s reláciami Codexu (*.jsonl), bez automatických guardian podagentov
//   opencode  databáza opencode.db / .sqlite
//
// Do <výstup>/<harness>-<stroj>-<projekt>/<id>.jsonl píše len Karchiho prompty (promptSource "typed"),
// model, tokeny a volania nástrojov odpovedí (vstup: príkaz, súbor, zmenené riadky; chyba ako tool_result
// is_error); text odpovedí nie. Podagentov zapisuje ako subagents/agent-N.meta.json. Tento formát čítajú
// paxel-lite, paxel-local, codewrapped aj Agents Wrapped ako reláciu Claude Code.
// Na konci vypíše zdroje.tsv: koľko relácií a promptov dal každý zdroj.

import { Database } from "bun:sqlite";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

type Rec = Record<string, unknown>;
type Ev = { ts: string; rec: Rec };
type Session = {
  id: string;
  harness: string;
  machine: string;
  project: string;
  cwd: string;
  events: Ev[];
  subagents: string[];
  prompts: number;
  lines?: string[]; // záznamy Claude Code tak, ako boli, len bez duplikátov a s cwd projektu
  source: string;
};

const sessions = new Map<string, Session>();
const pendingSubagents: { parent: string; type: string }[] = [];
const report: { source: string; sessions: number; prompts: number; from: string; to: string }[] = [];

// Ten istý prompt býva vo viacerých súboroch: starý T3 ho ukladal aj do relácie Claude Code a obnovená
// relácia kopíruje celú históriu. Ráta sa raz: záznam podľa uuid, prompt podľa textu a minúty.
const seenPrompt = new Set<string>();
const seenUuid = new Set<string>();
const firstSeen = (set: Set<string>, key: string) => !set.has(key) && !!set.add(key);
const promptKey = (text: string, ts: string) => `${text.trim().slice(0, 200)}|${ts.slice(0, 16)}`;

const ATTACH_ONLY =
  "[User attached one or more files without additional text. Respond using the conversation context and the attached files.]";

const json = <T = Rec>(s: unknown): T | null => {
  if (typeof s !== "string") return null;
  try {
    return JSON.parse(s) as T;
  } catch {
    return null;
  }
};
const str = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);
const iso = (ms: number) => new Date(ms).toISOString();
// Jeden projekt = jeden priečinok projektu, nie každý worktree či jednorazový scratch zvlášť.
function projectPath(cwd: string): string {
  const c = cwd.replace(/\\/g, "/").replace(/\/+$/, "");
  const m =
    c.match(/^(.*\/\.t3\/scratch)\//) ??
    c.match(/^(.*\/Documents\/Codex)\//) ??
    c.match(/^(.*?)\/\.claude\/worktrees\//) ??
    c.match(/^(.*?)\/\.t3\/worktrees\/([^/]+)\//);
  if (!m) return cwd;
  return m[2] ? `${m[1]}/projects/${m[2]}` : m[1]!;
}
const slug = (s: string) => s.replace(/[^\p{L}\p{N}._-]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "bez-projektu";

function newSession(id: string, harness: string, machine: string, project: string, rawCwd: string, source: string): Session {
  const cwd = projectPath(rawCwd);
  return { id, harness, machine, project, cwd, events: [], subagents: [], prompts: 0, source };
}

function userEv(s: Session, ts: string, text: string) {
  if (!firstSeen(seenPrompt, promptKey(text, ts))) return;
  s.prompts++;
  s.events.push({
    ts,
    rec: { type: "user", promptSource: "typed", isSidechain: false, sessionId: s.id, cwd: s.cwd, timestamp: ts, message: { role: "user", content: text } },
  });
}
// isMeta: nie je to prompt (paxel-local a iné by ho inak rátali); paxel-lite ho podľa textu ráta ako prerušenie.
function interruptEv(s: Session, ts: string) {
  s.events.push({ ts, rec: { type: "user", isMeta: true, isSidechain: false, sessionId: s.id, timestamp: ts, message: { role: "user", content: "[Request interrupted by user]" } } });
}
type Tool = { name: string; input?: Rec; id?: string; failed?: boolean };
type Usage = { input?: number; cached?: number; output?: number };
const tokens = (u: Usage | undefined): Rec | undefined => {
  if (!u || !(u.input || u.cached || u.output)) return undefined;
  // input_tokens je vstup bez cache, ako v Claude Code; poskytovatelia ho hlásia s cache.
  return { input_tokens: Math.max(0, (u.input ?? 0) - (u.cached ?? 0)), cache_read_input_tokens: u.cached ?? 0, output_tokens: u.output ?? 0 };
};
let toolSeq = 0;
// Obsah vstupu skrátený, aby jeden obrovský Write nenafúkol výstup; riadky sa rátajú z toho, čo ostane.
const cap = (v: unknown): unknown =>
  typeof v === "string" ? v.slice(0, 65536) : Array.isArray(v) ? v.map(cap) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, cap(x)])) : v;
// Nástroje Codexu, OpenCode, Antigravity a Pi pod menom z Claude Code, aby sa ten istý nástroj rátal spolu.
const TOOL_NAME: Record<string, string> = {
  bash: "Bash", shell: "Bash", exec: "Bash", exec_command: "Bash", shell_command: "Bash", run_terminal_cmd: "Bash", run_command: "Bash", local_shell: "Bash",
  read: "Read", read_file: "Read", view: "Read", view_image: "Read", view_file: "Read",
  write: "Write", write_file: "Write", create_file: "Write", write_to_file: "Write",
  edit: "Edit", multiedit: "Edit", str_replace: "Edit", replace: "Edit", replace_file_content: "Edit", multi_replace_file_content: "Edit",
  glob: "Glob", list: "Glob", ls: "Glob", list_dir: "Glob", find_by_name: "Glob",
  grep: "Grep", grep_search: "Grep", codebase_search: "Grep",
  webfetch: "WebFetch", web_fetch: "WebFetch", fetch: "WebFetch", read_url_content: "WebFetch",
  websearch: "WebSearch", web_search: "WebSearch", search_web: "WebSearch", google_search: "WebSearch",
  todowrite: "TodoWrite", todoread: "TodoWrite", update_plan: "TodoWrite", task: "Agent", spawn_agent: "Agent",
};
const INPUT_KEY: Record<string, string> = { filePath: "file_path", path: "file_path", oldString: "old_string", newString: "new_string", cmd: "command", CommandLine: "command" };
function normalizeTool(t: Tool): Tool {
  const name = TOOL_NAME[t.name] ?? TOOL_NAME[t.name.toLowerCase()] ?? t.name;
  if (name === t.name || !t.input || typeof t.input !== "object") return { ...t, name };
  const input = Object.fromEntries(Object.entries(t.input).map(([k, v]) => [INPUT_KEY[k] ?? k, v]));
  if (Array.isArray(input.command)) input.command = (input.command as unknown[]).join(" ");
  return { ...t, name, input };
}
function assistantEv(s: Session, ts: string, model: string | undefined, tools: (string | Tool)[], usage?: Usage) {
  const list = tools.map((t) => normalizeTool(typeof t === "string" ? { name: t } : t));
  const content = list.map((t) => {
    t.id ??= `toolu_zber_${++toolSeq}`;
    return { type: "tool_use", id: t.id, name: t.name, input: (cap(t.input) as Rec | undefined) ?? {} };
  });
  const message: Rec = { role: "assistant", content };
  if (model) message.model = model;
  const u = tokens(usage);
  if (u) message.usage = u;
  s.events.push({ ts, rec: { type: "assistant", isSidechain: false, sessionId: s.id, cwd: s.cwd, timestamp: ts, message } });
  // Výsledok nástroja: len či zlyhal (paxel-local a codewrapped z neho rátajú chybovosť), nie jeho výstup.
  for (const t of list)
    s.events.push({
      ts,
      rec: { type: "user", isSidechain: false, sessionId: s.id, cwd: s.cwd, timestamp: ts, message: { role: "user", content: [{ type: "tool_result", tool_use_id: t.id, is_error: !!t.failed, content: "" }] } },
    });
}
// Zjednotený diff (T3 file_change) → Edit/Write s odstránenými a pridanými riadkami.
function fromDiff(path: string, diff: string): Tool {
  const lines = diff.split("\n");
  const rm: string[] = [];
  const add: string[] = [];
  for (const l of lines) {
    if (l.startsWith("---") || l.startsWith("+++")) continue;
    if (l.startsWith("-")) rm.push(l.slice(1));
    else if (l.startsWith("+")) add.push(l.slice(1));
  }
  if (lines.some((l) => l.startsWith("--- /dev/null"))) return { name: "Write", input: { file_path: path, content: add.join("\n") } };
  return { name: "Edit", input: { file_path: path, old_string: rm.join("\n"), new_string: add.join("\n") } };
}

function keep(s: Session) {
  const old = sessions.get(s.id);
  const size = (x: Session) => x.prompts * 1000 + x.events.length;
  if (!old || size(s) > size(old)) sessions.set(s.id, s);
}

function summarize(source: string, list: Session[]) {
  const ts = list.flatMap((s) => s.events.map((e) => e.ts)).filter(Boolean).sort();
  report.push({
    source,
    sessions: list.filter((s) => s.prompts > 0).length,
    prompts: list.reduce((n, s) => n + s.prompts, 0),
    from: ts[0]?.slice(0, 10) ?? "",
    to: ts.at(-1)?.slice(0, 10) ?? "",
  });
}

const HARNESS: Record<string, string> = { claudeAgent: "claude", codex: "codex", opencode: "opencode" };
const harnessOf = (provider: string) =>
  HARNESS[provider] ?? (provider.startsWith("antigravity") ? "antigravity" : provider.startsWith("codex") ? "codex" : provider);

const T3_TOOL: Record<string, string> = {
  command_execution: "Bash",
  file_change: "Edit",
  web_search: "WebSearch",
  file_search: "Grep",
  subagent: "Agent",
  todo_list: "TodoWrite",
  proposed_plan: "ExitPlanMode",
  user_input_request: "AskUserQuestion",
};

// ---------- T3 Code v2 ----------
function t3v2(machine: string, path: string) {
  const db = new Database(path, { readonly: true });
  const projects = new Map(
    db.query<{ project_id: string; title: string; workspace_root: string }, []>("select project_id, title, workspace_root from projection_projects").all().map((p) => [p.project_id, p]),
  );
  const threads = db.query<{ thread_id: string; project_id: string; default_provider: string; payload_json: string }, []>(
    "select thread_id, project_id, default_provider, payload_json from orchestration_v2_projection_threads",
  ).all();

  const mine = new Map<string, Session>();
  for (const t of threads) {
    const p = json(t.payload_json) ?? {};
    const lineage = (p.lineage ?? {}) as Rec;
    const delegated = p.delegatedFrom as Rec | undefined;
    const harness = harnessOf(t.default_provider);
    if (lineage.relationshipToParent === "subagent" && str(lineage.parentThreadId)) {
      pendingSubagents.push({ parent: lineage.parentThreadId as string, type: `${harness}-podagent` });
      continue;
    }
    if (delegated && typeof delegated === "object") {
      if (str(delegated.threadId)) pendingSubagents.push({ parent: delegated.threadId as string, type: `delegate-${harness}` });
      continue;
    }
    if (lineage.workflowStep === true) continue;
    const proj = projects.get(t.project_id);
    const cwd = proj?.workspace_root ?? str(p.worktreePath) ?? "";
    mine.set(t.thread_id, newSession(t.thread_id, harness, machine, proj?.title ?? "bez-projektu", cwd, `t3v2:${machine}`));
  }

  // Karchiho prompty: napísal ich on (createdBy user) cez appku, nie server pri presune či pokračovaní.
  for (const m of db.query<{ thread_id: string; created_at: string; payload_json: string }, []>(
    "select thread_id, created_at, payload_json from orchestration_v2_projection_messages where role = 'user' and streaming = 0",
  ).all()) {
    const s = mine.get(m.thread_id);
    const p = json(m.payload_json);
    if (!s || !p || p.createdBy !== "user" || p.creationSource === "server") continue;
    const text = str(p.text);
    if (!text || text === ATTACH_ONLY) continue;
    userEv(s, m.created_at, text);
  }

  const runModel = new Map<string, string>();
  const rootRun = new Map<string, string>();
  for (const r of db.query<{ run_id: string; payload_json: string }, []>("select run_id, payload_json from orchestration_v2_projection_runs").all()) {
    const p = json(r.payload_json) ?? {};
    const model = str((p.modelSelection as Rec | undefined)?.model);
    if (model) runModel.set(r.run_id, model);
    if (str(p.rootNodeId)) rootRun.set(p.rootNodeId as string, r.run_id);
  }

  for (const it of db.query<{ thread_id: string; run_id: string | null; type: string; updated_at: string; payload_json: string }, []>(
    "select thread_id, run_id, type, updated_at, payload_json from orchestration_v2_projection_turn_items where type not in ('reasoning','checkpoint','user_message','notification','system_notice','compaction','error','run_interrupt_result','handoff','link_request','secret_request','approval_request')",
  ).all()) {
    const s = mine.get(it.thread_id);
    if (!s) continue;
    const p = json(it.payload_json) ?? {};
    const ts = str(p.startedAt) ?? it.updated_at;
    const model = it.run_id ? runModel.get(it.run_id) : undefined;
    const failed = p.status === "failed";
    if (it.type === "run_interrupt_request") interruptEv(s, ts);
    else if (it.type === "assistant_message") assistantEv(s, ts, model, []);
    else if (it.type === "dynamic_tool") assistantEv(s, ts, model, [{ name: str(p.toolName) ?? "?", input: (p.input as Rec | undefined) ?? {}, failed }]);
    else if (it.type === "command_execution") assistantEv(s, ts, model, [{ name: "Bash", input: { command: str(p.input) ?? "" }, failed }]);
    else if (it.type === "file_change" && str(p.fileName)) assistantEv(s, ts, model, [{ ...fromDiff(p.fileName as string, str(p.diffStr) ?? ""), failed }]);
    else if (it.type === "file_change" && Array.isArray(p.changes))
      assistantEv(s, ts, model, (p.changes as Rec[]).map((c) => ({ name: c.operation === "add" ? "Write" : "Edit", input: { file_path: str(c.path) ?? "" }, failed })));
    else if (T3_TOOL[it.type]) assistantEv(s, ts, model, [{ name: T3_TOOL[it.type]!, failed }]);
  }

  // Tokeny: T3 drží pri každom ťahu poskytovateľa len posledné volanie modelu (vstup = kontext v tej chvíli),
  // nie súčet všetkých volaní ťahu; skutočná spotreba je vyššia.
  for (const pt of db.query<{ thread_id: string; node_id: string; completed_at: string | null; started_at: string | null; payload_json: string }, []>(
    "select thread_id, node_id, completed_at, started_at, payload_json from orchestration_v2_projection_provider_turns",
  ).all()) {
    const s = mine.get(pt.thread_id);
    const p = json(pt.payload_json) ?? {};
    const u = (p.tokenUsage ?? {}) as Rec;
    const num = (v: unknown) => (typeof v === "number" ? v : 0);
    const usage = { input: num(u.inputTokens), cached: num(u.cachedInputTokens), output: num(u.outputTokens) };
    const ts = pt.completed_at ?? pt.started_at;
    if (!s || !ts || !tokens(usage)) continue;
    const run = rootRun.get(pt.node_id);
    assistantEv(s, ts, str(p.model) ?? (run ? runModel.get(run) : undefined), [], usage);
  }
  db.close();
  for (const s of mine.values()) keep(s);
  summarize(`t3v2:${machine}`, [...mine.values()]);
}

// ---------- T3 Code v1 (archív) ----------
function t3v1(machine: string, path: string) {
  const db = new Database(path, { readonly: true });
  const projects = new Map(
    db.query<{ project_id: string; title: string; workspace_root: string }, []>("select project_id, title, workspace_root from projection_projects").all().map((p) => [p.project_id, p]),
  );
  const providers = new Map(
    db.query<{ thread_id: string; provider_name: string | null }, []>("select thread_id, provider_name from projection_thread_sessions").all().map((r) => [r.thread_id, r.provider_name ?? "claudeAgent"]),
  );
  const mine = new Map<string, Session>();
  for (const t of db.query<{ thread_id: string; project_id: string; worktree_path: string | null; model_selection_json: string | null }, []>(
    "select thread_id, project_id, worktree_path, model_selection_json from projection_threads",
  ).all()) {
    const sel = json(t.model_selection_json) ?? {};
    const proj = projects.get(t.project_id);
    const provider = str(sel.instanceId) ?? providers.get(t.thread_id) ?? "claudeAgent";
    const s = newSession(t.thread_id, harnessOf(provider), machine, proj?.title ?? "bez-projektu", proj?.workspace_root ?? t.worktree_path ?? "", `t3v1:${machine}`);
    (s as Session & { model?: string }).model = str(sel.model);
    mine.set(t.thread_id, s);
  }
  for (const m of db.query<{ thread_id: string; role: string; text: string; created_at: string }, []>(
    "select thread_id, role, text, created_at from projection_thread_messages where role in ('user','assistant') and is_streaming = 0",
  ).all()) {
    const s = mine.get(m.thread_id) as (Session & { model?: string }) | undefined;
    if (!s) continue;
    if (m.role === "user") {
      if (m.text && m.text !== ATTACH_ONLY) userEv(s, m.created_at, m.text);
    } else assistantEv(s, m.created_at, s.model, []);
  }
  for (const a of db.query<{ thread_id: string; created_at: string; payload_json: string }, []>(
    "select thread_id, created_at, payload_json from projection_thread_activities where kind = 'tool.completed'",
  ).all()) {
    const s = mine.get(a.thread_id) as (Session & { model?: string }) | undefined;
    const p = json(a.payload_json) ?? {};
    const name = str((p.data as Rec | undefined)?.toolName) ?? T3_TOOL[str(p.itemType) ?? ""];
    if (s && name) assistantEv(s, a.created_at, s.model, [name]);
  }
  db.close();
  for (const s of mine.values()) keep(s);
  summarize(`t3v1:${machine}`, [...mine.values()]);
}

// ---------- Claude Code (.jsonl) ----------
// Relácie z T3 (entrypoint t3-code, sdk-ts) sú už v databáze T3 a `claude -p` (sdk-cli) sú automatické behy.
const SKIP_ENTRY = new Set(["t3-code", "sdk-ts", "sdk-cli"]);
function claude(machine: string, root: string) {
  const mine: Session[] = [];
  for (const dir of readdirSync(root)) {
    const projectDir = join(root, dir);
    if (!statSync(projectDir).isDirectory()) continue;
    for (const f of readdirSync(projectDir)) {
      if (!f.endsWith(".jsonl")) continue;
      const path = join(projectDir, f);
      const id = f.slice(0, -6);
      let entry: string | undefined;
      let cwd = "";
      let prompts = 0;
      const recs: Rec[] = [];
      for (const line of readFileSync(path, "utf8").split("\n")) {
        if (!line.startsWith('{"parentUuid"') && !line.startsWith('{"type":"user"') && !line.startsWith('{"type":"assistant"') && !line.startsWith('{"type":"system"')) continue;
        const r = json(line);
        if (!r || !["user", "assistant", "system"].includes(r.type as string)) continue;
        entry ??= str(r.entrypoint);
        cwd ||= str(r.cwd) ?? "";
        if (str(r.uuid) && !firstSeen(seenUuid, r.uuid as string)) continue;
        const origin = r.origin as Rec | null | undefined;
        const content = (r.message as Rec | undefined)?.content;
        if (r.type === "user" && typeof content === "string" && r.isMeta !== true && r.isSidechain !== true && !("toolUseResult" in r)) {
          const src = r.promptSource;
          if (origin?.kind === "human" || (origin == null && src === "typed") || src === "queued" || src === "suggestion_accepted") {
            if (!firstSeen(seenPrompt, promptKey(content, str(r.timestamp) ?? ""))) continue;
            prompts++;
          } else if (!content.startsWith("[Request interrupted by user")) r.isMeta = true; // napísal ho agent či systém, nie Karchi
        }
        recs.push(r);
      }
      if (entry && SKIP_ENTRY.has(entry)) continue;
      if (!recs.length) continue;
      const harness = entry === "claude-desktop" || entry === "local-agent" ? "claude-desktop" : "claude-code";
      const s = newSession(id, harness, machine, basename(cwd || dir), cwd, `claude:${machine}`);
      for (const r of recs) if ("cwd" in r) r.cwd = s.cwd;
      s.lines = recs.map((r) => JSON.stringify(r));
      s.prompts = prompts;
      s.events = recs.map((r) => ({ ts: str(r.timestamp) ?? "", rec: {} }));
      const sub = join(projectDir, id, "subagents");
      if (existsSync(sub)) {
        for (const m of readdirSync(sub)) {
          if (m.endsWith(".meta.json")) s.subagents.push(str(json(readFileSync(join(sub, m), "utf8"))?.agentType) ?? "unknown");
          else if (m.endsWith(".jsonl") && !existsSync(join(sub, m.replace(/\.jsonl$/, ".meta.json")))) s.subagents.push("unknown");
        }
      }
      mine.push(s);
      // Tá istá relácia v dvoch zálohách: nové záznamy z druhej sa pripoja k prvej.
      const old = sessions.get(id);
      if (old?.lines) {
        old.lines.push(...s.lines);
        old.prompts += s.prompts;
        old.events.push(...s.events);
      } else keep(s);
    }
  }
  summarize(`claude:${machine}`, mine);
}

// ---------- Codex (.jsonl) ----------
function walk(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name.endsWith(".jsonl")) out.push(p);
  }
  return out;
}
// Volanie nástroja v Codexe (response_item *_call) → nástroj Claude Code so vstupom.
function codexTool(p: Rec): Tool {
  const name = str(p.name);
  const args = json(p.arguments) ?? ((p.action ?? {}) as Rec);
  const cmd = args.cmd ?? args.command;
  if (name === "apply_patch" || (p.type === "custom_tool_call" && /^\*\*\* Begin Patch/.test(str(p.input) ?? ""))) {
    const patch = str(p.input) ?? str(args.input) ?? "";
    const file = patch.match(/^\*\*\* (?:Update|Add) File: (.+)$/m)?.[1] ?? "";
    return fromDiff(file, patch.replace(/^\*\*\* Add File:.*$/m, "--- /dev/null"));
  }
  if (p.type === "local_shell_call" || name === "shell" || name === "exec_command" || name === "shell_command")
    return { name: "Bash", input: { command: Array.isArray(cmd) ? cmd.join(" ") : (str(cmd) ?? "") } };
  if (p.type === "web_search_call") return { name: "WebSearch", input: {} };
  return { name: name ?? (p.type as string), input: args };
}
const CODEX_ITEM: Record<string, string> = { CommandExecution: "Bash", FileChange: "Edit", ImageView: "Read", Extension: "WebSearch", Plan: "ExitPlanMode" };
function codex(machine: string, root: string) {
  const mine: Session[] = [];
  for (const path of walk(root)) {
    let s: Session | undefined;
    let model: string | undefined;
    let usage: Usage | undefined;
    let lastTs = "";
    const eventPrompts: Ev[] = [];
    const itemPrompts: Ev[] = [];
    for (const line of readFileSync(path, "utf8").split("\n")) {
      const r = json(line);
      if (!r) continue;
      const p = (r.payload ?? {}) as Rec;
      const ts = str(r.timestamp) ?? lastTs;
      lastTs = ts;
      if (r.type === "session_meta") {
        // Guardian a iné podagenty majú rodiča: ich prompty písal agent, nie Karchi.
        if (p.parent_thread_id || (p.source && typeof p.source === "object")) {
          if (str(p.parent_thread_id)) pendingSubagents.push({ parent: p.parent_thread_id as string, type: "codex-podagent" });
          s = undefined;
          break;
        }
        const cwd = str(p.cwd) ?? "";
        s = newSession(str(p.id) ?? basename(path, ".jsonl"), "codex", machine, basename(cwd), cwd, `codex:${machine}`);
      } else if (!s) continue;
      else if (r.type === "turn_context") model = str(p.model) ?? model;
      else if (r.type === "event_msg" && p.type === "user_message" && str(p.message)) eventPrompts.push({ ts, rec: { text: p.message } });
      else if (r.type === "event_msg" && p.type === "item_completed") {
        const item = (p.item ?? {}) as Rec;
        const t = str(item.type) ?? "";
        if (t === "UserMessage") {
          const text = ((item.content as Rec[] | undefined) ?? []).map((c) => str(c.text) ?? "").join("");
          if (text && !text.startsWith("<")) itemPrompts.push({ ts, rec: { text } });
        } else if (t === "AgentMessage") assistantEv(s, ts, model, []);
        else if (CODEX_ITEM[t]) assistantEv(s, ts, model, [CODEX_ITEM[t]!]);
      }
      else if (r.type === "event_msg" && p.type === "turn_aborted") interruptEv(s, ts);
      else if (r.type === "event_msg" && p.type === "token_count") {
        const t = ((p.info as Rec | undefined)?.total_token_usage ?? {}) as Rec;
        if (typeof t.output_tokens === "number")
          usage = { input: Number(t.input_tokens) || 0, cached: Number(t.cached_input_tokens) || 0, output: t.output_tokens };
      } else if (r.type === "response_item" && p.type === "message" && p.role === "assistant") assistantEv(s, ts, model, []);
      else if (r.type === "response_item" && /call$/.test(str(p.type) ?? "") && !/output/.test(str(p.type) ?? ""))
        assistantEv(s, ts, model, [codexTool(p)]);
    }
    if (!s) continue;
    // Starší Codex píše prompt ako event user_message, novší ako item UserMessage; každý prompt raz.
    for (const e of eventPrompts.length ? eventPrompts : itemPrompts) userEv(s, e.ts, e.rec.text as string);
    if (usage) assistantEv(s, lastTs, model, [], usage);
    mine.push(s);
    keep(s);
  }
  summarize(`codex:${machine}`, mine);
}

// ---------- OpenCode ----------
function opencode(machine: string, path: string) {
  const db = new Database(path, { readonly: true });
  const mine = new Map<string, Session>();
  for (const r of db.query<{ id: string; parent_id: string | null; directory: string }, []>("select id, parent_id, directory from session").all()) {
    if (r.parent_id) {
      pendingSubagents.push({ parent: r.parent_id, type: "opencode-podagent" });
      continue;
    }
    mine.set(r.id, newSession(r.id, "opencode", machine, basename(r.directory.replace(/\\/g, "/")), r.directory, `opencode:${machine}`));
  }
  const msgs = new Map<string, { role: string; model?: string; usage?: Usage; ts: string; session: string }>();
  for (const m of db.query<{ id: string; session_id: string; time_created: number; data: string }, []>("select id, session_id, time_created, data from message").all()) {
    const d = json(m.data) ?? {};
    const model = str((d.model as Rec | undefined)?.modelID) ?? str(d.modelID);
    const t = (d.tokens ?? {}) as Rec;
    const cached = Number((t.cache as Rec | undefined)?.read) || 0;
    // OpenCode ráta input bez cache, tokens() ju odpočíta, preto sa tu pripočíta.
    const usage = { input: (Number(t.input) || 0) + cached, cached, output: Number(t.output) || 0 };
    msgs.set(m.id, { role: str(d.role) ?? "", model, usage, ts: iso(m.time_created), session: m.session_id });
  }
  const userText = new Map<string, string>();
  for (const p of db.query<{ message_id: string; session_id: string; time_created: number; data: string }, []>(
    "select message_id, session_id, time_created, data from part order by time_created",
  ).all()) {
    const d = json(p.data) ?? {};
    const m = msgs.get(p.message_id);
    const s = mine.get(p.session_id);
    if (!m || !s) continue;
    if (m.role === "user" && d.type === "text" && !d.synthetic && str(d.text)) userText.set(p.message_id, (userText.get(p.message_id) ?? "") + (d.text as string));
    if (m.role === "assistant" && d.type === "tool") {
      const state = (d.state ?? {}) as Rec;
      assistantEv(s, iso(p.time_created), m.model, [{ name: str(d.tool) ?? "?", input: (state.input as Rec | undefined) ?? {}, failed: state.status === "error" }]);
    }
  }
  for (const [id, m] of msgs) {
    const s = mine.get(m.session);
    if (!s) continue;
    if (m.role === "user" && userText.has(id)) userEv(s, m.ts, userText.get(id)!);
    if (m.role === "assistant") assistantEv(s, m.ts, m.model, [], m.usage);
  }
  db.close();
  for (const s of mine.values()) keep(s);
  summarize(`opencode:${machine}`, [...mine.values()]);
}

// ---------- zápis ----------
const [outDir, ...sources] = process.argv.slice(2);
if (!outDir || !sources.length) {
  console.error("bun zber.ts <výstup> <druh>:<stroj>:<cesta> ...");
  process.exit(2);
}
const handlers: Record<string, (machine: string, path: string) => void> = { t3v2, t3v1, claude, codex, opencode };
for (const src of sources) {
  const [kind, machine, ...rest] = src.split(":");
  const handler = handlers[kind ?? ""];
  if (!handler || !machine || !rest.length) throw new Error(`zlý zdroj: ${src}`);
  handler(machine, rest.join(":"));
}

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });
for (const { parent, type } of pendingSubagents) sessions.get(parent)?.subagents.push(type);

let files = 0;
for (const s of sessions.values()) {
  if (!s.prompts) continue; // len relácie, v ktorých Karchi niečo napísal
  const dir = join(outDir, slug(`${s.harness}-${s.machine}-${s.project}`));
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${s.id}.jsonl`);
  if (s.lines) writeFileSync(file, s.lines.join("\n") + "\n");
  else
    writeFileSync(
      file,
      s.events
        .sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0))
        .map((e) => JSON.stringify(e.rec))
        .join("\n") + "\n",
    );
  s.subagents.forEach((type, i) => {
    const sub = join(dir, s.id, "subagents");
    mkdirSync(sub, { recursive: true });
    writeFileSync(join(sub, `agent-${i}.meta.json`), JSON.stringify({ agentType: type }));
  });
  files++;
}

// Agents Wrapped (--import): jeden riadok na prompt či krok agenta, s menom harnessu, aby rozdelil roky podľa agentov.
// Nie „Claude Code“: to meno Agents Wrapped berie len zo svojej čítačky ~/.claude a import pod ním zahodí.
const AGENT: Record<string, string> = { "claude-code": "Claude", claude: "Claude", "claude-desktop": "Claude Desktop", codex: "Codex", opencode: "OpenCode", antigravity: "Antigravity" };
const aw: string[] = [];
for (const s of sessions.values()) {
  if (!s.prompts) continue;
  const agent = AGENT[s.harness] ?? s.harness.slice(0, 24);
  const recs = s.lines ? s.lines.map((l) => JSON.parse(l) as Rec) : s.events.map((e) => e.rec);
  for (const r of recs) {
    const m = (r.message ?? {}) as Rec;
    const time = str(r.timestamp);
    if (!time || r.isSidechain === true) continue;
    if (r.type === "user" && typeof m.content === "string" && r.isMeta !== true && !m.content.startsWith("[Request interrupted"))
      aw.push(JSON.stringify({ time, role: "user", agent, session: s.id, text: m.content }));
    else if (r.type === "assistant") {
      const u = (m.usage ?? {}) as Rec;
      const tools = ((m.content as Rec[] | undefined) ?? []).filter((b) => b?.type === "tool_use").map((b) => str(b.name) ?? "?");
      const row: Rec = { time, role: "assistant", agent, session: s.id, id: str(r.uuid) ?? `${s.id}-${aw.length}`, tools };
      if (str(m.model)) row.model = m.model;
      const input = (Number(u.input_tokens) || 0) + (Number(u.cache_read_input_tokens) || 0) + (Number(u.cache_creation_input_tokens) || 0);
      if (input) row.input_tokens = input;
      if (Number(u.output_tokens)) row.output_tokens = Number(u.output_tokens);
      aw.push(JSON.stringify(row));
    }
  }
}
writeFileSync(join(outDir, "..", "agents-wrapped.jsonl"), aw.join("\n") + "\n");
// Priečinky projektov podľa stroja: `paxel` z nich vezme git históriu (commity pre paxel-local a Agents Wrapped).
const paths = new Set([...sessions.values()].filter((s) => s.prompts && s.cwd).map((s) => `${s.machine}\t${s.cwd}`));
writeFileSync(join(outDir, "..", "cesty.tsv"), [...paths].sort().join("\n") + "\n");

const tsv = ["zdroj\trelácie s promptom\tprompty\tod\tdo", ...report.map((r) => `${r.source}\t${r.sessions}\t${r.prompts}\t${r.from}\t${r.to}`)].join("\n");
writeFileSync(join(outDir, "..", "zdroje.tsv"), tsv + "\n");
console.log(tsv);
console.log(`\n${files} relácií zapísaných do ${outDir} (po odstránení duplikátov)`);
