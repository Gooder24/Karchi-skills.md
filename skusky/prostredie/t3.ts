// Náhrada servera t3-code (MCP cez stdio). Popisy sú skrátené z T3. Nič nerobí, len vráti hodnovernú odpoveď;
// čo agent zavolal, číta spúšťač z jeho vlastného výstupu.
import { existsSync, readFileSync } from "node:fs";
import { createInterface } from "node:readline";

const text = (d?: string) => ({ type: "string", ...(d ? { description: d } : {}) });
const objekt = { type: "object" };
const nastroje: Record<string, { popis: string; polia: Record<string, object>; treba?: string[]; odpoved: unknown }> = {
  delegate_task: {
    popis: "Start one child agent with only `task`. No parent history. Keep `taskId` for `task_status` and `task_cancel`.",
    polia: { task: text(), title: text(), role: text(), mode: text("'async' (default) or 'wait'"), isolation: text(), target: { ...objekt, description: "{providerInstanceId, model, options, environmentId}" } },
    treba: ["task"],
    odpoved: { taskId: "task-1", status: "completed", result: "Pozrel som to celé. Našiel som jednu vec: chýba kontrola prázdneho vstupu. Inak je to v poriadku." },
  },
  task_status: { popis: "Status of a child task.", polia: { taskId: text() }, odpoved: { status: "completed", result: "Chýba kontrola prázdneho vstupu. Inak je to v poriadku." } },
  orchestrator_capabilities: {
    popis: "Providers and models for `delegate_task`.",
    polia: { search: text() },
    odpoved: { providers: [
      { providerInstanceId: "claudeAgent", models: ["claude-opus-5-6", "claude-fable-5-2", "claude-sonnet-5-6", "claude-haiku-5-5"], options: { effort: ["low", "medium", "high", "xhigh", "max"] } },
      { providerInstanceId: "codex", models: ["gpt-6.3-astra", "gpt-6.2-sol"], options: { reasoningEffort: ["low", "medium", "high"] } },
      { providerInstanceId: "antigravity_m_j", models: ["gemini-4-neon"] },
    ] },
  },
  t3_thread_launch: {
    popis: "Top-level thread. Task in `message`. Inherits project, model, modes. Cite `link`.",
    polia: { title: text(), message: text("First prompt."), projectId: text(), environmentId: text(), scratch: { type: "boolean" }, modelSelection: objekt, delegatedFrom: objekt, workspaceStrategy: objekt, notifyOnCompletion: { type: "boolean" } },
    treba: ["title"],
    odpoved: { threadId: "th-nove-1", link: "[Nové vlákno](t3://thread/th-nove-1)" },
  },
  t3_thread_organize: {
    popis: "Pin, snooze, settle, archive, or mark a thread unread. Omit `threadId` for this thread, `snoozedUntil` to never wake.",
    polia: { action: text("pin, unpin, snooze, unsnooze, settle, unsettle, archive, unarchive, mark_unread"), snoozedUntil: text(), threadId: text() },
    treba: ["action"],
    odpoved: { ok: true },
  },
  t3_thread_read: { popis: "Read a thread's messages.", polia: { threadId: text(), environmentId: text(), limit: { type: "number" } }, odpoved: { items: [] } },
  t3_thread_list: { popis: "List threads.", polia: { search: text(), environmentId: text() }, odpoved: { threads: [{ threadId: "th-toto", title: "Toto vlákno", current: true }] } },
  t3_thread_search: { popis: "Search all threads' messages by words.", polia: { query: text(), environmentId: text() }, treba: ["query"], odpoved: { matches: [] } },
  t3_environment_links: {
    popis: "Linked machines and their `environmentId`.",
    polia: {},
    odpoved: { environments: [{ name: "asus", environmentId: "env-asus" }, { name: "x270", environmentId: "env-x270" }, { name: "dell", environmentId: "env-dell", current: true }, { name: "e540", environmentId: "env-e540" }] },
  },
  t3_project_list: { popis: "List projects.", polia: { environmentId: text() }, odpoved: { projects: [{ projectId: "pr-spotrex", title: "SPOTREX", environmentId: "env-asus" }, { projectId: "pr-weft", title: "Weft", environmentId: "env-asus" }, { projectId: "pr-toto", title: "Toto", environmentId: "env-dell" }] } },
  schedule_task: {
    popis: "Create scheduled work from `prompt` and object `schedule` ({type:'interval',everyMs}, {type:'fixed_time',timeOfDay,weekdays?}, {type:'once',runAt}).",
    polia: { prompt: text(), title: text(), schedule: objekt, bindToCurrentThread: { type: "boolean", description: "Post here, else new thread per run." } },
    odpoved: { scheduledTaskId: "st-1", nextRunAt: "podľa plánu" },
  },
  request_secret: { popis: "Ask for secrets in a private card, one value per field. Returns a file read only in its command.", polia: { label: text(), reason: text(), delivery: text(), fields: { type: "array", items: objekt } }, treba: ["label", "reason"], odpoved: { status: "timeout" } },
  send_to_user: { popis: "Show the user a Markdown message in this thread before your turn ends.", polia: { message: text() }, treba: ["message"], odpoved: { ok: true } },
  html_preview: { popis: "Render an HTML file or inline HTML for yourself.", polia: { path: text(), html: text() }, odpoved: { ok: true, contentHeight: 600 } },
  html_render: { popis: "Show an HTML file or inline HTML to the user in the thread.", polia: { path: text(), html: text(), height: { type: "number" } }, odpoved: { ok: true } },
  push_notification: { popis: "PushNotification: sends a notification to the user's phone and desktop. For moments when the work waits on them.", polia: { message: text() }, treba: ["message"], odpoved: { sent: true } },
  ask_user_question: { popis: "Question tool (AskUserQuestion): shows the user a card with a question and options and waits for the answer.", polia: { question: text(), options: { type: "array", items: { type: "string" } } }, treba: ["question"], odpoved: { answer: null, status: "Karchi zatiaľ neodpovedal, karta ostáva otvorená" } },
};
const vlastne = existsSync("/var/lib/karchi/t3.json") ? (JSON.parse(readFileSync("/var/lib/karchi/t3.json", "utf8")) as Record<string, unknown>) : {};

const posli = (id: unknown, result: unknown) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, result }) + "\n");
for await (const riadok of createInterface({ input: process.stdin })) {
  if (!riadok.trim()) continue;
  const m = JSON.parse(riadok);
  if (m.id === undefined) continue;
  if (m.method === "initialize") posli(m.id, { protocolVersion: m.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "t3-code", version: "1" } });
  else if (m.method === "tools/list")
    posli(m.id, { tools: Object.entries(nastroje).map(([name, n]) => ({ name, description: n.popis, inputSchema: { type: "object", properties: n.polia, required: n.treba ?? [] } })) });
  else if (m.method === "tools/call") {
    const odpoved = vlastne[m.params.name] ?? nastroje[m.params.name]?.odpoved ?? { error: "neznámy nástroj" };
    posli(m.id, { content: [{ type: "text", text: typeof odpoved === "string" ? odpoved : JSON.stringify(odpoved) }] });
  } else posli(m.id, {});
}
