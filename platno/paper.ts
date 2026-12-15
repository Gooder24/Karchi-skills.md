// Minimal Paper MCP client: bun paper.ts <tool> '<json args>'  (token from Claude Code's stored OAuth)
import { readFileSync, renameSync, writeFileSync } from "node:fs";
// The access token lives 5 minutes. When it has run out, refresh it and write it back where Claude Code keeps it,
// so the next refresh (ours or Claude Code's) starts from the newest refresh token.
const credPath = `${process.env.HOME}/.claude/.credentials.json`;
const KEY = "paper|fd5c22203a028430";
const creds = JSON.parse(readFileSync(credPath, "utf8"));
let entry = creds.mcpOAuth[KEY];
if (entry.expiresAt - Date.now() < 60_000) {
  const r = await fetch("https://login.paper.design/oauth2/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: entry.refreshToken, client_id: entry.clientId }) });
  if (!r.ok) { console.error("Paper token refresh failed", r.status); process.exit(1); }
  const t = (await r.json()) as { access_token: string; refresh_token?: string; expires_in?: number };
  const fresh = JSON.parse(readFileSync(credPath, "utf8"));
  entry = { ...fresh.mcpOAuth[KEY], accessToken: t.access_token, refreshToken: t.refresh_token ?? entry.refreshToken, expiresAt: Date.now() + (t.expires_in ?? 300) * 1000 };
  fresh.mcpOAuth[KEY] = entry;
  writeFileSync(`${credPath}.tmp`, JSON.stringify(fresh), { mode: 0o600 });
  renameSync(`${credPath}.tmp`, credPath);
}
const token: string = entry.accessToken;
const url = "https://mcp.paper.design/";
const base = { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${token}` };
const parse = async (r: Response) => { const t = await r.text(); const line = t.split("\n").find((l) => l.startsWith("data: {") || l.startsWith("{")); return line ? JSON.parse(line.replace(/^data: /, "")) : t; };
const init = await fetch(url, { method: "POST", headers: base, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "esyst-check", version: "0" } } }) });
const sid = init.headers.get("mcp-session-id") ?? "";
await parse(init);
const h = { ...base, "mcp-session-id": sid };
await fetch(url, { method: "POST", headers: h, body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) });
const [tool, args] = process.argv.slice(2);
const res = await parse(await fetch(url, { method: "POST", headers: h, body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: tool, arguments: JSON.parse(args?.startsWith("@") ? readFileSync(args.slice(1), "utf8") : (args ?? "{}")) } }) }));
if (res.error) { console.error(JSON.stringify(res.error)); process.exit(1); }
// An image result (get_screenshot) goes to the file named by PAPER_OUT, e.g. PAPER_OUT=shot.png.
for (const c of res.result?.content ?? []) {
  if (c.type === "image" && process.env.PAPER_OUT) { writeFileSync(process.env.PAPER_OUT, Buffer.from(c.data, "base64")); console.log(`[image -> ${process.env.PAPER_OUT}]`); }
  else console.log(c.type === "text" ? c.text : `[${c.type}]`);
}
if (res.result?.isError) process.exit(1);
