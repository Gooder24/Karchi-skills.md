#!/usr/bin/env bun
// Renders a poster page to PNG: bun ~/.work/karchi-skills/postery/render.ts plagat.html [plagat.png]
// The page sets its size in CSS px with <meta name="poster-size" content="700x990"> (default 700x990);
// the PNG is 2x that. Fonts from Google Fonts need the network; the page gets 15 s to load them.
import { $ } from "bun";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { rmSync } from "node:fs";

const [src, outArg] = Bun.argv.slice(2);
if (!src) {
  console.error("použitie: bun render.ts plagat.html [plagat.png]");
  process.exit(1);
}
const abs = resolve(src);
const html = await Bun.file(abs).text();
const size = html.match(/name="poster-size"\s+content="(\d+)x(\d+)"/);
const [w, h] = size ? [Number(size[1]), Number(size[2])] : [700, 990];
const out = resolve(outArg ?? `${abs.replace(/\.[^./]*$/, "")}.png`);
if (out === abs) {
  console.error("výstup by prepísal vstupný súbor; daj iný názov PNG");
  process.exit(1);
}

rmSync(out, { force: true });
await $`chromium --headless=new --no-sandbox --hide-scrollbars --force-device-scale-factor=2 --window-size=${w},${h} --virtual-time-budget=15000 --screenshot=${out} ${pathToFileURL(abs).href}`.quiet();
if (!(await Bun.file(out).exists())) {
  console.error(`chromium nezapísal ${out}`);
  process.exit(1);
}
console.log(out);
