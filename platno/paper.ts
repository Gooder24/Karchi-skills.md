// Minimal Paper MCP client: bun paper.ts <tool> '<json args>'  (token from Claude Code's stored OAuth)
import { readFileSync } from "node:fs";
const creds = JSON.parse(readFileSync(`${process.env.HOME}/.claude/.credentials.json`, "utf8"));
const token: string = creds.mcpOAuth["paper|fd5c22203a028430"].accessToken;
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
for (const c of res.result?.content ?? []) console.log(c.type === "text" ? c.text : `[${c.type}]`);
if (res.result?.isError) process.exit(1);
