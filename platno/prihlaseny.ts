// bun prihlaseny.ts <outDir> with STATE=<Playwright storageState of a DEMO account> (log in with the password read from a request_secret file, never printed).
// Demo screens of the signed-in system for the canvas, whole page, 2/3 scale. Covered with a solid grey before the
// shot (a blur is not enough, names could be guessed from it): the bottom bar
// (signed-in name, firm, IČO), posts written by real users (a block that starts with „date time“), and with
// DEMO_PLACE=<the demo's made-up place> every table row without that place in a table that has it (test entries
// at real addresses). Also measures the app's design elements into app-prvky.json.
import { chromium } from "playwright";
import { writeFileSync } from "node:fs";
const out = process.argv[2];
const b = await chromium.launch({ executablePath: "/usr/bin/chromium" });
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 / 3, storageState: process.env.STATE });
const p = await ctx.newPage();
await p.addInitScript((pl) => { (window as unknown as { DEMO_PLACE?: string }).DEMO_PLACE = pl; }, process.env.DEMO_PLACE ?? "");
const pages = ["prehlad", "elektrina", "elektrina/om", "elektrina/faktury", "elektrina/naklady", "elektrina/prehladspotreby"];
const agg: Record<string, Record<string, number>> = { styles: {}, bg: {}, fg: {}, radius: {}, borders: {}, buttons: {}, inputs: {} };
for (const path of pages) {
  await p.goto(`https://www.enex.sk/${path}`, { waitUntil: "networkidle" }).catch(() => {});
  await p.waitForTimeout(2000);
  const masked = await p.evaluate(() => {
    let n = 0;
    const css = document.createElement("style");
    css.textContent = ".zakryte, .zakryte * { color: transparent !important; background: #D9D9D9 !important; border-color: #D9D9D9 !important; text-shadow: none !important; } .zakryte :is(img, svg, i) { visibility: hidden !important; }";
    document.head.append(css);
    const place = (window as unknown as { DEMO_PLACE?: string }).DEMO_PLACE;
    if (place) for (const t of [...document.querySelectorAll("table")]) {
      const rows = [...t.querySelectorAll<HTMLElement>("tbody tr, tr:not(:first-child)")];
      if (!rows.some((r) => r.textContent!.includes(place))) continue;
      for (const r of rows) if (!r.textContent!.includes(place) && r.querySelector("td")) { r.classList.add("zakryte"); n++; }
    }
    for (const e of [...document.querySelectorAll<HTMLElement>("body *")]) {
      const er = e.getBoundingClientRect();
      if (er.top > innerHeight - 60 && /IČO/.test(e.textContent ?? "") && er.height < 60 && !e.querySelector(".zakryte")) { e.classList.add("zakryte"); n++; }
      const r = e.getBoundingClientRect();
      const own = [...e.childNodes].filter((c) => c.nodeType === 3);
      for (const t of own) {
        const s = (t.textContent ?? "").trim();
        // the signed-in person's name in the bottom bar
        if (r.top > innerHeight - 60 && /^[A-ZÁČĎÉÍĹĽŇÓÔŔŠŤÚÝŽ][a-záäčďéíĺľňóôŕšťúýž]+ [A-ZÁČĎÉÍĹĽŇÓÔŔŠŤÚÝŽ][a-záäčďéíĺľňóôŕšťúýž]+$/.test(s)) { t.textContent = "Ukážkový používateľ"; n++; }
        // a forum post header „date time - Name“: cover the whole post
        if (/^\d{1,2}\.\d{1,2}\.\d{4} \d{1,2}:\d{2}/.test(s) && e.parentElement) { e.parentElement.classList.add("zakryte"); n++; }
      }
    }
    return n;
  });
  const m = await p.evaluate(() => {
    const hex = (c: string) => { const x = c.match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?/); if (!x || (x[4] !== undefined && +x[4] < 0.5)) return null; return "#" + [x[1], x[2], x[3]].map((v) => Math.round(+v).toString(16).padStart(2, "0")).join("").toUpperCase(); };
    const fam = (s: CSSStyleDeclaration) => s.fontFamily.split(",")[0].replace(/["']/g, "").trim();
    const o: Record<string, Record<string, number>> = { styles: {}, bg: {}, fg: {}, radius: {}, borders: {}, buttons: {}, inputs: {} };
    const add = (k: string, v: string, w = 1) => { o[k][v] = (o[k][v] ?? 0) + w; };
    for (const e of [...document.querySelectorAll<HTMLElement>("body *:not(.zakryte, .zakryte *)")]) {
      const s = getComputedStyle(e); const r = e.getBoundingClientRect(); if (!r.width || !r.height || s.visibility === "hidden") continue;
      const b = hex(s.backgroundColor); if (b) add("bg", b, Math.round(r.width * r.height / 100));
      const own = [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent ?? "").join("").trim();
      if (own) { add("styles", `${fam(s)} ${s.fontSize}/${s.fontWeight}${s.textTransform === "uppercase" ? " VEĽKÉ" : ""} ${hex(s.color)} ${e.tagName.toLowerCase()}`, own.length); const f = hex(s.color); if (f) add("fg", f, own.length); }
      if (s.borderTopLeftRadius !== "0px" && (b || s.borderStyle !== "none")) add("radius", s.borderTopLeftRadius);
      if (s.borderTopStyle !== "none" && s.borderTopWidth !== "0px") add("borders", `${s.borderTopWidth} ${hex(s.borderTopColor)}`);
      if (e.matches("a, button, input[type=submit], input[type=button]") && r.height >= 20 && r.height <= 80 && r.width < 500 && (b || s.borderStyle !== "none"))
        add("buttons", `„${(e.innerText || (e as HTMLInputElement).value || "").trim().slice(0, 24)}“ bg ${b} fg ${hex(s.color)} border ${s.borderStyle !== "none" ? s.borderTopWidth + " " + hex(s.borderTopColor) : "-"} r ${s.borderTopLeftRadius} h ${Math.round(r.height)} pad ${s.padding} ${s.fontSize}/${s.fontWeight} ${s.textTransform}`);
      if (e.matches("input[type=text], input:not([type]), select, input[type=search]")) add("inputs", `h ${Math.round(r.height)} r ${s.borderTopLeftRadius} border ${s.borderTopWidth} ${hex(s.borderTopColor)} bg ${hex(s.backgroundColor)} ${s.fontSize}`);
    }
    return o;
  });
  for (const k of Object.keys(agg)) for (const [v, n] of Object.entries(m[k])) agg[k][v] = (agg[k][v] ?? 0) + n;
  await p.screenshot({ path: `${out}/demo-${path.replace("/", "-")}.jpg`, type: "jpeg", quality: 72, fullPage: true });
  console.log(path, "zakryté:", masked);
}
const top = (o: Record<string, number>, n: number) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n);
writeFileSync(`${out}/app-prvky.json`, JSON.stringify(Object.fromEntries(Object.entries(agg).map(([k, v]) => [k, top(v, k === "styles" ? 30 : 14)])), null, 1));
await b.close();
