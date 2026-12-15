// Screenshot every eSYST site from top to bottom and measure the design elements the whole page uses (computed styles).
// bun dnes.ts <outDir> [key,key]   -> <key>.jpg (whole page, 2/3 scale: 1440 px wide page = 960 px image) and prvky.json
import { chromium } from "playwright";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
const out = process.argv[2];
const only = process.argv[3]?.split(",");
const sites: [string, string][] = [
  ["esyst", "https://esyst.sk/"], ["enex", "https://www.enex.sk/"], ["quantio", "https://www.quantio.sk/"],
  ["prolex", "https://www.prolex.sk/"], ["tendernet", "https://www.tendernet.sk/"], ["evisio", "https://www.evisio.sk/"],
  ["traffex", "https://www.traffex.sk/"],
];
const b = await chromium.launch({ executablePath: "/usr/bin/chromium" });
// Measuring only some sites keeps the others' earlier entries.
const all: Record<string, unknown> = only && existsSync(`${out}/prvky.json`) ? JSON.parse(readFileSync(`${out}/prvky.json`, "utf8")) : {};
for (const [key, url] of sites.filter(([k]) => !only || only.includes(k))) {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 / 3, locale: "sk-SK" });
  const p = await ctx.newPage();
  // A site that is down for a moment gets three more tries before its entry says so.
  for (let i = 0; i < 4; i++) {
    try { await p.goto(url, { waitUntil: "networkidle", timeout: 60000 }); break; }
    catch (e) { console.error(key, "goto", i, String(e).slice(0, 100)); await p.waitForTimeout(20000); }
  }
  await p.waitForTimeout(1500);
  // A cookie banner is not part of the look: refuse it when the site shows one.
  const no = p.getByRole("button", { name: /Odmietnuť všetky/i });
  if (await no.count()) { await no.first().click(); await p.waitForTimeout(800); }
  // Some sites (ENEX, ProLex) keep their content in a fixed-height box that scrolls by itself: open it up so the
  // page screenshot shows everything in it.
  await p.evaluate(() => {
    let opened = 0;
    for (const e of [...document.querySelectorAll<HTMLElement>("body *")]) {
      const s = getComputedStyle(e);
      if (!/(auto|scroll)/.test(s.overflowY) || e.scrollHeight <= e.clientHeight + 40 || e.clientHeight < 300) continue;
      for (let a: HTMLElement | null = e; a; a = a.parentElement) { a.style.height = "auto"; a.style.maxHeight = "none"; a.style.overflow = "visible"; }
      if (/absolute|fixed/.test(s.position)) e.style.position = "static";
      opened++;
    }
    // A bar fixed to the bottom of the window would now sit in the middle of the page: put it after the content.
    if (opened) for (const e of [...document.querySelectorAll<HTMLElement>("body *")]) {
      if (/absolute|fixed/.test(getComputedStyle(e).position) && e.getBoundingClientRect().top > innerHeight / 2) e.style.position = "static";
    }
  });
  await p.waitForTimeout(500);
  // Scroll the whole page in steps so lazy images and fade-in-on-scroll sections are drawn, then go back up.
  const h0 = await p.evaluate(() => document.documentElement.scrollHeight);
  for (let y = 0; y < h0 + 900; y += 600) { await p.evaluate((y) => window.scrollTo(0, y), y); await p.waitForTimeout(250); }
  await p.waitForTimeout(1200);
  await p.evaluate(() => window.scrollTo(0, 0));
  await p.waitForTimeout(800);
  await p.screenshot({ path: `${out}/${key}.jpg`, type: "jpeg", quality: 70, fullPage: true });
  const info = await p.evaluate(() => {
    const hex = (c: string) => {
      const m = c.match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?/);
      if (!m || (m[4] !== undefined && Number(m[4]) < 0.5)) return null;
      return "#" + [m[1], m[2], m[3]].map((v) => Math.round(Number(v)).toString(16).padStart(2, "0")).join("").toUpperCase();
    };
    const fam = (s: CSSStyleDeclaration) => s.fontFamily.split(",")[0].replace(/["']/g, "").trim();
    const txt = (e: HTMLElement) => e.innerText.trim().replace(/\s+/g, " ").slice(0, 50);
    const els = [...document.querySelectorAll<HTMLElement>("body *")].filter((e) => {
      const r = e.getBoundingClientRect(); const s = getComputedStyle(e);
      return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none";
    });
    const bg: Record<string, number> = {}, fg: Record<string, number> = {}, radius: Record<string, number> = {}, fonts: Record<string, number> = {}, shadow: Record<string, number> = {}, borders: Record<string, number> = {};
    // Every text style on the page: font, size, weight, colour, with how many characters use it and one example.
    const styles: Record<string, { chars: number; tag: string; example: string }> = {};
    for (const e of els) {
      const s = getComputedStyle(e); const r = e.getBoundingClientRect();
      const b = hex(s.backgroundColor); if (b) bg[b] = (bg[b] ?? 0) + r.width * r.height;
      const own = [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent ?? "").join("").trim();
      if (own) {
        const f = hex(s.color) ?? (s.backgroundClip === "text" || s.webkitBackgroundClip === "text" ? "gradient" : null);
        if (f) fg[f] = (fg[f] ?? 0) + own.length;
        fonts[fam(s)] = (fonts[fam(s)] ?? 0) + own.length;
        const k = `${fam(s)} ${s.fontSize}/${s.fontWeight}${s.textTransform === "uppercase" ? " VEĽKÉ" : ""} ${f ?? s.color}`;
        styles[k] = styles[k] ?? { chars: 0, tag: e.tagName.toLowerCase(), example: own.replace(/\s+/g, " ").slice(0, 40) }; styles[k].chars += own.length;
      }
      if (s.borderRadius !== "0px" && (b || s.borderStyle !== "none" || s.backgroundImage !== "none")) radius[s.borderTopLeftRadius] = (radius[s.borderTopLeftRadius] ?? 0) + 1;
      if (s.boxShadow !== "none") shadow[s.boxShadow.replace(/rgba?\([^)]*\)/g, (c) => c.replace(/\s/g, ""))] = (shadow[s.boxShadow] ?? 0) + 1;
      if (s.borderTopStyle !== "none" && s.borderTopWidth !== "0px") { const k = `${s.borderTopWidth} ${hex(s.borderTopColor)}`; borders[k] = (borders[k] ?? 0) + 1; }
    }
    const grad: Record<string, number> = {};
    for (const e of els) { const g = getComputedStyle(e).backgroundImage; if (g.includes("gradient")) { const k = `${e.tagName.toLowerCase()} "${txt(e).slice(0, 30)}": ${g.replace(/rgba?\([^)]*\)/g, (c) => hex(c) ?? "transparent")}`; grad[k] = (grad[k] ?? 0) + 1; } }
    const top = <T,>(o: Record<string, T>, n: number, by: (v: T) => number) => Object.entries(o).sort((a, b) => by(b[1]) - by(a[1])).slice(0, n);
    // Every kind of button or filled link on the page.
    const btns: Record<string, { n: number; text: string; s: Record<string, string | null> }> = {};
    for (const e of els.filter((e) => e.matches("button, a, input[type=submit], input[type=button]"))) {
      const s = getComputedStyle(e); const b = hex(s.backgroundColor); const border = s.borderStyle !== "none" && s.borderWidth !== "0px";
      const g = s.backgroundImage.includes("gradient");
      if (!b && !border && !g) continue;
      const r = e.getBoundingClientRect(); if (r.height < 24 || r.height > 90 || r.width > 600) continue;
      const sig = { bg: g ? s.backgroundImage.replace(/rgba?\([^)]*\)/g, (c) => hex(c) ?? "transparent") : b, color: hex(s.color), border: border ? `${s.borderWidth} ${hex(s.borderColor)}` : null, radius: s.borderTopLeftRadius, height: `${Math.round(r.height)}px`, padding: s.padding, weight: s.fontWeight, size: s.fontSize, font: fam(s), upper: s.textTransform, shadow: s.boxShadow === "none" ? null : s.boxShadow };
      const k = JSON.stringify(sig); btns[k] = btns[k] ?? { n: 0, text: txt(e).slice(0, 40), s: sig }; btns[k].n++;
    }
    // Form fields.
    const inputs: Record<string, number> = {};
    for (const e of els.filter((e) => e.matches("input:not([type=submit]):not([type=button]):not([type=checkbox]):not([type=radio]):not([type=hidden]), select, textarea"))) {
      const s = getComputedStyle(e); const r = e.getBoundingClientRect();
      const k = `${Math.round(r.height)}px, radius ${s.borderTopLeftRadius}, border ${s.borderTopWidth} ${hex(s.borderTopColor)}, bg ${hex(s.backgroundColor)}, ${s.fontSize}`; inputs[k] = (inputs[k] ?? 0) + 1;
    }
    // Cards: boxes with a border, shadow or own background and a radius, bigger than a button.
    const cards: Record<string, { n: number; example: string }> = {};
    for (const e of els) {
      const s = getComputedStyle(e); const r = e.getBoundingClientRect();
      if (r.width < 180 || r.height < 120 || r.width > 1300) continue;
      const b = hex(s.backgroundColor); const border = s.borderTopStyle !== "none" && s.borderTopWidth !== "0px";
      if (!(border || s.boxShadow !== "none") || s.borderTopLeftRadius === "0px" && !border) continue;
      const k = `bg ${b ?? "none"}, radius ${s.borderTopLeftRadius}, border ${border ? `${s.borderTopWidth} ${hex(s.borderTopColor)}` : "none"}, shadow ${s.boxShadow === "none" ? "none" : "yes"}, padding ${s.padding}`;
      cards[k] = cards[k] ?? { n: 0, example: txt(e).slice(0, 40) }; cards[k].n++;
    }
    // Page bands from top to bottom: each wide block that starts a new background.
    const bands: string[] = [];
    let lastY = -1;
    for (const e of els) {
      const s = getComputedStyle(e); const r = e.getBoundingClientRect();
      if (r.width < 1200 || r.height < 120) continue;
      const b = hex(s.backgroundColor); const g = s.backgroundImage !== "none" ? (s.backgroundImage.includes("gradient") ? "prechod " + s.backgroundImage.replace(/rgba?\([^)]*\)/g, (c) => hex(c) ?? "transparent").slice(0, 90) : "obrázok") : null;
      if (!b && !g) continue;
      const y = Math.round(r.top + window.scrollY); if (y <= lastY) continue; lastY = y;
      bands.push(`${y}px ${Math.round(r.height)}px ${e.tagName.toLowerCase()} ${b ?? ""} ${g ?? ""} „${txt(e).slice(0, 30)}“`);
    }
    const heads = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)].filter((e) => e.getBoundingClientRect().height > 0).map((e) => { const s = getComputedStyle(e); return `${e.tagName.toLowerCase()} ${fam(s)} ${s.fontSize}/${s.fontWeight} ${hex(s.color) ?? "prechod"} „${txt(e).slice(0, 40)}“`; });
    const cls = [...document.querySelectorAll("[class]")].slice(0, 600).map((e) => e.getAttribute("class")).join(" ");
    const hints = [/\b(sm|md|lg):/.test(cls) && "Tailwind", /\bcol-(md|lg|sm)-\d/.test(cls) && "Bootstrap", /\belementor/.test(cls) && "Elementor (WordPress)", /wp-content/.test(document.documentElement.innerHTML) && "WordPress", document.querySelector("meta[name=generator]")?.getAttribute("content")].filter(Boolean);
    // An inner scroll box would hide content from a page screenshot: report it.
    const scrollers = els.filter((e) => { const s = getComputedStyle(e); return /(auto|scroll)/.test(s.overflowY) && e.scrollHeight > e.clientHeight + 40 && e.clientHeight > 300; }).map((e) => `${e.tagName.toLowerCase()}.${e.className} ${e.clientHeight}/${e.scrollHeight}`);
    return {
      title: document.title, height: document.documentElement.scrollHeight, hints, scrollers,
      fonts: top(fonts, 5, (v) => v), text: top(fg, 10, (v) => v), backgrounds: top(bg, 10, (v) => v).map(([c, a]) => [c, Math.round(a)]),
      radius: top(radius, 8, (v) => v), borders: top(borders, 6, (v) => v), shadow: top(shadow, 5, (v) => v), gradients: top(grad, 10, (v) => v).map(([g]) => g.slice(0, 220)),
      headings: heads("h1, h2, h3, h4"), styles: top(styles, 25, (v) => v.chars).map(([k, v]) => `${k} (${v.chars} zn., ${v.tag}) „${v.example}“`),
      buttons: Object.values(btns).sort((a, b) => b.n - a.n).slice(0, 12), inputs: top(inputs, 5, (v) => v), cards: top(cards, 8, (v) => v.n), bands,
      sections: [...document.querySelectorAll<HTMLElement>("section, header, footer, nav, main > div")].filter((e) => e.getBoundingClientRect().height > 60).map((e) => `${e.tagName.toLowerCase()} ${Math.round(e.getBoundingClientRect().height)}px „${txt(e).slice(0, 50)}“`).slice(0, 30),
    };
  });
  all[key] = { url: p.url(), ...info };
  console.error(key, "ok", p.url(), info.height, "scrollers:", info.scrollers.length);
  await ctx.close();
}
writeFileSync(`${out}/prvky.json`, JSON.stringify(all, null, 1));
await b.close();
