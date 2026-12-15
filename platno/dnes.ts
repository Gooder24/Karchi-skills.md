// Screenshot every eSYST site above the fold and measure the design elements it uses (computed styles).
// bun dnes.ts <outDir>
import { chromium } from "playwright";
import { writeFileSync } from "node:fs";
const out = process.argv[2];
const sites: [string, string][] = [
  ["esyst", "https://esyst.sk/"], ["enex", "https://www.enex.sk/"], ["quantio", "https://www.quantio.sk/"],
  ["prolex", "https://www.prolex.sk/"], ["tendernet", "https://www.tendernet.sk/"], ["evisio", "https://www.evisio.sk/"],
  ["traffex", "https://www.traffex.sk/"],
];
const b = await chromium.launch({ executablePath: "/usr/bin/chromium" });
const all: Record<string, unknown> = {};
for (const [key, url] of sites) {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 / 3, locale: "sk-SK" });
  const p = await ctx.newPage();
  try {
    await p.goto(url, { waitUntil: "networkidle", timeout: 60000 });
  } catch (e) { console.error(key, "goto", String(e).slice(0, 120)); }
  await p.waitForTimeout(1500);
  // A cookie banner is not part of the look: refuse it when the site shows one.
  const no = p.getByRole("button", { name: /Odmietnuť všetky/i });
  if (await no.count()) { await no.first().click(); await p.waitForTimeout(800); }
  await p.screenshot({ path: `${out}/${key}.jpg`, type: "jpeg", quality: 72 });
  const info = await p.evaluate(() => {
    const hex = (c: string) => {
      const m = c.match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?/);
      if (!m || (m[4] !== undefined && Number(m[4]) < 0.5)) return null;
      return "#" + [m[1], m[2], m[3]].map((v) => Math.round(Number(v)).toString(16).padStart(2, "0")).join("");
    };
    const els = [...document.querySelectorAll<HTMLElement>("body *")].filter((e) => {
      const r = e.getBoundingClientRect(); const s = getComputedStyle(e);
      return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none";
    });
    const bg: Record<string, number> = {}, fg: Record<string, number> = {}, radius: Record<string, number> = {}, fonts: Record<string, number> = {}, shadow: Record<string, number> = {};
    for (const e of els) {
      const s = getComputedStyle(e); const r = e.getBoundingClientRect();
      const b = hex(s.backgroundColor); if (b) bg[b] = (bg[b] ?? 0) + r.width * r.height;
      const own = [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent ?? "").join("").trim();
      if (own) { const f = hex(s.color); if (f) fg[f] = (fg[f] ?? 0) + own.length; fonts[s.fontFamily.split(",")[0].replace(/["']/g, "").trim()] = (fonts[s.fontFamily.split(",")[0].replace(/["']/g, "").trim()] ?? 0) + own.length; }
      if (s.borderRadius !== "0px" && (b || s.borderStyle !== "none")) radius[s.borderTopLeftRadius] = (radius[s.borderTopLeftRadius] ?? 0) + 1;
      if (s.boxShadow !== "none") shadow[s.boxShadow] = (shadow[s.boxShadow] ?? 0) + 1;
    }
    const grad: Record<string, number> = {};
    for (const e of els) { const g = getComputedStyle(e).backgroundImage; if (g.includes("gradient")) { const k = `${e.tagName.toLowerCase()} "${e.innerText.trim().replace(/\s+/g, " ").slice(0, 30)}": ${g.replace(/rgba?\([^)]*\)/g, (c) => hex(c) ?? "transparent")}`; grad[k] = (grad[k] ?? 0) + 1; } }
    const top = (o: Record<string, number>, n: number) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n);
    const type = (sel: string) => { const e = document.querySelector<HTMLElement>(sel); if (!e) return null; const s = getComputedStyle(e);
      return { text: e.innerText.trim().replace(/\s+/g, " ").slice(0, 60), font: s.fontFamily.split(",")[0].replace(/["']/g, ""), size: s.fontSize, weight: s.fontWeight, color: hex(s.color) }; };
    const btns: Record<string, { n: number; text: string; s: Record<string, string | null> }> = {};
    for (const e of els.filter((e) => e.matches("button, a, input[type=submit]"))) {
      const s = getComputedStyle(e); const b = hex(s.backgroundColor); const border = s.borderStyle !== "none" && s.borderWidth !== "0px";
      if (!b && !border) continue;
      const r = e.getBoundingClientRect(); if (r.height < 24 || r.height > 90) continue;
      const sig = { bg: b, color: hex(s.color), border: border ? `${s.borderWidth} ${hex(s.borderColor)}` : null, radius: s.borderTopLeftRadius, height: `${Math.round(r.height)}px`, padding: s.padding, weight: s.fontWeight, size: s.fontSize };
      const k = JSON.stringify(sig); btns[k] = btns[k] ?? { n: 0, text: e.innerText.trim().replace(/\s+/g, " ").slice(0, 40), s: sig }; btns[k].n++;
    }
    const cls = [...document.querySelectorAll("[class]")].slice(0, 400).map((e) => e.getAttribute("class")).join(" ");
    const hints = [/\b(sm|md|lg):/.test(cls) && "Tailwind", /\bcol-(md|lg|sm)-\d/.test(cls) && "Bootstrap", /\belementor/.test(cls) && "Elementor (WordPress)", /wp-content/.test(document.documentElement.innerHTML) && "WordPress", document.querySelector("meta[name=generator]")?.getAttribute("content")].filter(Boolean);
    return {
      title: document.title, height: document.documentElement.scrollHeight, hints,
      fonts: top(fonts, 4), text: top(fg, 6), backgrounds: top(bg, 6).map(([c, a]) => [c, Math.round(a)]),
      radius: top(radius, 5), gradients: top(grad, 6).map(([g]) => g.slice(0, 220)), shadow: top(shadow, 3),
      h1: type("h1"), h2: type("h2"), h3: type("h3"), body: type("p"), nav: type("nav a, header a"),
      buttons: Object.values(btns).sort((a, b) => b.n - a.n).slice(0, 4),
    };
  });
  all[key] = { url: p.url(), ...info };
  console.error(key, "ok", p.url());
  await ctx.close();
}
writeFileSync(`${out}/prvky.json`, JSON.stringify(all, null, 1));
await b.close();
