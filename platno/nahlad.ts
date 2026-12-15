// Render a sheet written to Paper (the w-<key>.json that gen-dnes.ts makes) as a PNG in Chromium, without Paper:
// for checking a sheet when Paper's weekly MCP limit is used up. Tokens are the canvas's values (get_basic_info).
// bun nahlad.ts <w-key.json> <out.png>
/** @jsx h */
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
const [inFile, outFile] = process.argv.slice(2);
const tokens: Record<string, string> = { "--color-canvas": "#F4F7F7", "--color-ink": "#0B3340", "--color-ink-muted": "#4A6670", "--color-line-strong": "#B7C9CD", "--font-sans": '"Atkinson Hyperlegible Next", sans-serif', "--font-mono": '"Atkinson Hyperlegible Mono", monospace' };
const unitless = new Set(["fontWeight", "flexShrink", "flexGrow", "opacity", "zIndex", "lineHeight"]);
const css = (o: Record<string, string | number>) => Object.entries(o).map(([k, v]) => `${k.replace(/[A-Z]/g, (m) => "-" + m.toLowerCase())}:${typeof v === "number" && !unitless.has(k) ? v + "px" : v}`).join(";");
const attr = (v: string) => v.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
const h = (tag: string, props: Record<string, unknown> | null, ...kids: unknown[]): string => {
  const a = Object.entries(props ?? {}).map(([k, v]) => k === "style" ? ` style="${attr(css(v as Record<string, string | number>))}"` : ` ${k}="${attr(String(v))}"`).join("");
  return `<${tag}${a}>${tag === "img" ? "" : kids.flat(9).join("") + `</${tag}>`}`;
};
const jsx: string = JSON.parse(readFileSync(inFile, "utf8")).jsx;
const code = new Bun.Transpiler({ loader: "jsx", tsconfig: { compilerOptions: { jsx: "react", jsxFactory: "h", jsxFragmentFactory: "frag" } } }).transformSync(`export default (${jsx});`);
const body = new Function("h", "frag", code.replace(/export default/, "return").replace(/import[^;]*;/g, ""))(h, null) as string;
const html = `<!doctype html><meta charset=utf-8><style>:root{${Object.entries(tokens).map(([k, v]) => `${k}:${v}`).join(";")}}*{box-sizing:border-box;margin:0}body{width:1440px;background:var(--color-canvas)}</style>${body}`;
const b = await chromium.launch({ executablePath: "/usr/bin/chromium" });
const p = await b.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 0.5 });
await p.setContent(html, { waitUntil: "load" });
await p.screenshot({ path: outFile, fullPage: true });
await b.close();
console.log(outFile);
