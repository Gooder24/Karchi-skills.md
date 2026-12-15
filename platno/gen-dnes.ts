// Paper JSX: how an eSYST site looks today (its screenshot) and the design elements measured from it (dnes.ts -> prvky.json).
// bun gen-dnes.ts <imgDir> <key,key,...> <outFile> [targetNodeId] [mode]
import { readFileSync, writeFileSync } from "node:fs";
type Btn = { name: string; text: string; bg: string; fg: string; border?: string; radius: number; h: number; px: number; size: number; weight: number; font: string; upper?: boolean; shadow?: string; spec: string };
type Site = { key: string; title: string; url: string; what: string; built: string; font: string; type: string[]; colors: [string, string][]; buttons: Btn[]; radius: string; other: string[] };
const S: Site[] = [
  { key: "esyst", title: "esyst.sk", url: "esyst.sk", what: "Titulka firemného webu.", built: "Tailwind CSS (komponenty shadcn/ui)",
    font: "Systémové bezpätkové písmo (Tailwind ui-sans-serif: na Windows Segoe UI). Logo eSYST má vlastné písmo.",
    type: ["Nadpis časti 30 px, tučné 700, #020817", "Podnadpis 24 px, 400, biely na prechode", "Text #64748B, nadpisy #020817"],
    colors: [["#1D4772", "prechod úvodu, tmavý koniec"], ["#1D83A5", "prechod úvodu, stred"], ["#28B1BD", "prechod úvodu, svetlý koniec"], ["#0E7490", "hlavné tlačidlo"], ["#1CA0F2", "odkazy a tlačidlá cookies a chatu"], ["#3F546E", "tmavý pás"], ["#020817", "nadpisy"], ["#64748B", "text"], ["#F8FAFC", "pozadie sekcií"]],
    buttons: [
      { name: "Hlavné", text: "Vstup na stránku", bg: "#0E7490", fg: "#FFFFFF", radius: 10, h: 44, px: 32, size: 14, weight: 500, font: "Arial", spec: "#0E7490, biely text, 44 px, zaoblenie 10 px, 14 px/500" },
      { name: "Vedľajšie", text: "Viac informácií", bg: "#FFFFFF", fg: "#020817", border: "1px solid #E2E8F0", radius: 10, h: 44, px: 32, size: 14, weight: 500, font: "Arial", spec: "biele, rám 1 px #E2E8F0, 44 px, zaoblenie 10 px" },
    ],
    radius: "10 px tlačidlá, 12 a 16 px karty, úplne okrúhle ikony a štítky",
    other: ["Úvod: prechod #1D4772 → #28B1BD s tyrkysovým svetlom #3CDDDD", "Logá systémov v kartách, každé v inom štýle"] },
  { key: "enex", title: "ENEX", url: "www.enex.sk", what: "Verejná stránka s prihlásením. Systém za prihlásením tu nie je.", built: "Vlastné CSS, rovnaká šablóna ako ProLex",
    font: "Open Sans", type: ["Hlavný nadpis 88 px, extra tučné 800, veľké písmená, #FCAF17", "Nadpis časti 20 px, 600, #000000", "Text 16 px, 400, #000000; menu 24 px, veľké písmená"],
    colors: [["#FCAF17", "hlavná oranžová: nadpis, tlačidlá, ilustrácia"], ["#F4F2F3", "pozadie stránky (s obrázkom plameňa)"], ["#000000", "text"], ["#808080", "sivý text (menu je #999999)"], ["#686869", "rám tlačidla"], ["#184FD0", "odkaz"]],
    buttons: [{ name: "Hlavné", text: "PRIHLÁSIŤ SA", bg: "#FCAF17", fg: "#FFFFFF", border: "1px solid #686869", radius: 8, h: 55, px: 32, size: 24, weight: 600, font: "Open Sans", shadow: "0px 1px 3px rgba(0,0,0,0.15)", spec: "#FCAF17, biely text, rám 1 px #686869, 55 px, zaoblenie 8 px, 24 px/600, veľké písmená, jemný tieň" }],
    radius: "8 px tlačidlá, inak hranaté", other: ["Izometrická ilustrácia notebooku vo farbe systému", "Logo: plameň s bleskom, čiarová kresba"] },
  { key: "quantio", title: "QUANTIO", url: "www.quantio.sk", what: "Verejná stránka systému. Systém za prihlásením tu nie je.", built: "Tailwind CSS (komponenty shadcn/ui)",
    font: "Systémové bezpätkové písmo (Tailwind ui-sans-serif: na Windows Segoe UI)",
    type: ["Hlavný nadpis 60 px, tučné 700, modrý prechod #124DA1", "Nadpis časti 36 px, 700, #1D2530", "Úvodný text 24 px, 400, #6C7C93"],
    colors: [["#124DA1", "hlavná modrá: tlačidlá, nadpis"], ["#1D2530", "nadpisy"], ["#6C7C93", "text"], ["#F9FAFB", "pozadie stránky"], ["#FFFFFF", "karty"], ["#DCE0E5", "rámy"], ["#16A34A", "stav v poriadku"], ["#DD3C3C", "stav chyba"]],
    buttons: [
      { name: "Hlavné", text: "Demo profil", bg: "#124DA1", fg: "#FFFFFF", radius: 10, h: 44, px: 32, size: 18, weight: 500, font: "Arial", spec: "#124DA1, biely text, 44 px, zaoblenie 10 px, 18 px/500" },
      { name: "Vedľajšie", text: "Zistiť viac", bg: "#F9FAFB", fg: "#1D2530", border: "1px solid #DCE0E5", radius: 10, h: 44, px: 32, size: 18, weight: 500, font: "Arial", spec: "#F9FAFB, rám 1 px #DCE0E5, 44 px, zaoblenie 10 px" },
    ],
    radius: "12 px karty, 10 px tlačidlá, 8 px menšie prvky, okrúhle štítky", other: ["Nadpis s prechodom #124DA1 do 60 % priehľadnosti"] },
  { key: "prolex", title: "ProLex", url: "www.prolex.sk", what: "Verejná stránka s prihlásením. Systém za prihlásením tu nie je.", built: "Vlastné CSS, rovnaká šablóna ako ENEX",
    font: "Open Sans", type: ["Hlavný nadpis 88 px, extra tučné 800, biely", "Nadpis časti 20 px, 600, #2A7D97", "Text 16 px, 400; menu 24 px, veľké písmená"],
    colors: [["#2A7D97", "pozadie stránky (s obrázkom paragrafu)"], ["#266086", "tlačidlá"], ["#FFFFFF", "nadpis (menu je #DDDDDD)"], ["#EFEFEF", "text na modrom"], ["#D2DBFF", "svetlý text"]],
    buttons: [{ name: "Hlavné", text: "VSTÚPIŤ", bg: "#266086", fg: "#FFFFFF", border: "1px solid #2A7D97", radius: 8, h: 55, px: 30, size: 24, weight: 600, font: "Open Sans", spec: "#266086, biely text, rám 1 px #2A7D97, 55 px, zaoblenie 8 px, 24 px/600, veľké písmená" }],
    radius: "8 px tlačidlá, inak hranaté", other: ["Izometrická ilustrácia (váhy, dokumenty) bielou čiarou", "Logo: paragraf, čiarová kresba"] },
  { key: "tendernet", title: "TENDERnet", url: "www.tendernet.sk", what: "Verejná stránka so zákazkami.", built: "Vlastné CSS",
    font: "Ubuntu", type: ["Nadpis 20 px, tučné 700, #000000", "Nadpis časti 16 px, 700", "Menu 14 px, 700, oranžové na tmavom"],
    colors: [["#F9B233", "hlavná žltooranžová: dlaždice kategórií"], ["#E9A013", "položky menu"], ["#3C3C3B", "tmavé bočné menu"], ["#9E938F", "sivohnedá plocha"], ["#000000", "text"], ["#FFFFFF", "pozadie obsahu"]],
    buttons: [
      { name: "Dlaždica", text: "Stavebníctvo", bg: "#F9B233", fg: "#000000", border: "0 30px 0 0 solid #3C3C3B", radius: 0, h: 46, px: 20, size: 14, weight: 600, font: "Ubuntu", spec: "#F9B233, čierny text, tmavý pás 30 px vpravo, 46 px, hranatá, 14 px/600" },
      { name: "Tlačidlo", text: "Registrovať sa", bg: "#3C3C3C", fg: "#DDDDDD", radius: 0, h: 34, px: 20, size: 13, weight: 700, font: "Ubuntu", spec: "#3C3C3C, svetlosivý text, 34 px, hranaté, 13 px/700" },
    ],
    radius: "žiadne, všetko hranaté", other: ["Rozloženie s pevnou šírkou a bočným menu vľavo", "Fotografia v hlavičke"] },
  { key: "evisio", title: "eVISIO", url: "www.evisio.sk", what: "Verejná stránka s prihlásením. Systém za prihlásením tu nie je.", built: "Tailwind CSS (komponenty shadcn/ui)",
    font: "Systémové bezpätkové písmo (Tailwind ui-sans-serif: na Windows Segoe UI)",
    type: ["Hlavný nadpis 96 px, najtučnejšie 900, #020817", "Podnadpis 30 px, 600, #020817", "Text 20 px, 500, #607085"],
    colors: [["#435270", "hlavná bridlicová: tlačidlo, zvýraznené slová"], ["#020817", "nadpisy"], ["#607085", "text"], ["#FFFFFF", "pozadie"], ["#F1F5F9", "plochy"], ["#E8EDF7", "rámy"]],
    buttons: [
      { name: "Hlavné", text: "Cenová ponuka", bg: "#435270", fg: "#FAFAFA", radius: 10, h: 40, px: 16, size: 14, weight: 500, font: "Arial", spec: "#435270, svetlý text, 40 px, zaoblenie 10 px, 14 px/500" },
      { name: "Vedľajšie", text: "Prihlásenie", bg: "#FCFCFD", fg: "#020817", border: "1px solid #E8EDF7", radius: 10, h: 40, px: 16, size: 14, weight: 500, font: "Arial", spec: "#FCFCFD, rám 1 px #E8EDF7, 40 px, zaoblenie 10 px" },
    ],
    radius: "16 px karty, 10 px tlačidlá, okrúhle štítky", other: ["Prihlasovací formulár priamo na titulke"] },
  { key: "traffex", title: "TRAFFEX", url: "www.traffex.sk", what: "Verejná stránka systému. Názov v karte prehliadača je „obec-traffic-view“.", built: "Tailwind CSS (komponenty shadcn/ui)",
    font: "Systémové bezpätkové písmo (Tailwind ui-sans-serif: na Windows Segoe UI)",
    type: ["Hlavný nadpis 72 px, tučné 700, #020817 a prechod #2563EB → #9333EA", "Nadpis časti 36 px, 700, #111827", "Text 20 px, 400, #4B5563"],
    colors: [["#2563EB", "modrá: prechod, obrys tlačidla"], ["#9333EA", "fialová: prechod"], ["#3B82F6", "hlavné tlačidlo"], ["#111827", "nadpisy"], ["#4B5563", "text"], ["#EFF6FF", "pozadie úvodu (prechod do #FAF5FF)"], ["#FFFFFF", "pozadie"]],
    buttons: [
      { name: "Hlavné", text: "Získať ponuku", bg: "linear-gradient(to right, #2563EB, #9333EA)", fg: "#FFFFFF", radius: 6, h: 64, px: 32, size: 18, weight: 500, font: "Arial", spec: "prechod modrá → fialová, biely text, 64 px, zaoblenie 6 px, 18 px/500" },
      { name: "Obrys", text: "Prihlásiť", bg: "#FFFFFF", fg: "#2563EB", border: "1px solid #2563EB", radius: 6, h: 40, px: 16, size: 14, weight: 500, font: "Arial", spec: "biele, modrý text a rám 1 px #2563EB, 40 px, zaoblenie 6 px" },
    ],
    radius: "8 px, 16 px karty, 6 px tlačidlá, okrúhle prvky", other: ["Logo: štít v štvorci s prechodom", "Hviezdičky hodnotenia „Dôveruje nám 200+ obcí“"] },
];
const [imgDir, keys, outFile, target, mode] = process.argv.slice(2);
const F = "fontFamily: 'var(--font-sans)'";
const M = "fontFamily: 'var(--font-mono)'";
const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/{/g, "&#123;").replace(/}/g, "&#125;");
const p = (style: string, t: string) => `<p style={{ ${F}, color: 'var(--color-ink)', ${style} }}>${esc(t)}</p>`;
const label = (t: string) => p("fontSize: 13, fontWeight: 700, color: 'var(--color-ink-muted)', textTransform: 'uppercase', letterSpacing: '0.04em'", t);
const group = (name: string, inner: string) => `<div layer-name="${name}" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>${label(name)}${inner}</div>`;
const line = (t: string) => p("fontSize: 14, lineHeight: '20px'", t);
const btn = (b: Btn) => {
  const isGrad = b.bg.startsWith("linear");
  const border = b.border?.startsWith("0 30px") ? "borderRight: '30px solid #3C3C3B'" : b.border ? `border: '${b.border}'` : "";
  return `<div layer-name="Tlačidlo ${esc(b.name)}" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
<div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', alignSelf: 'flex-start', height: ${b.h}, paddingLeft: ${b.px}, paddingRight: ${b.px}, ${isGrad ? `backgroundImage: '${b.bg}'` : `backgroundColor: '${b.bg}'`}, borderRadius: ${b.radius}${border ? ", " + border : ""}${b.shadow ? `, boxShadow: '${b.shadow}'` : ""} }}>
<p style={{ fontFamily: '${b.font}', fontSize: ${b.size}, fontWeight: ${b.weight}, color: '${b.fg}', whiteSpace: 'nowrap' }}>${esc(b.text)}</p></div>
${p("fontSize: 13, lineHeight: '18px', color: 'var(--color-ink-muted)'", `${b.name}: ${b.spec}`)}</div>`;
};
const swatch = ([hex, role]: [string, string]) => `<div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
<div style={{ width: 22, height: 22, flexShrink: 0, borderRadius: 4, backgroundColor: '${hex}', border: '1px solid var(--color-line-strong)' }} />
<p style={{ ${M}, fontSize: 13, color: 'var(--color-ink)', width: 70, flexShrink: 0 }}>${hex}</p>
${p("fontSize: 13, lineHeight: '18px', color: 'var(--color-ink-muted)'", role)}</div>`;
const section = (s: Site) => {
  const img = readFileSync(`${imgDir}/${s.key}.jpg`).toString("base64");
  return `<div layer-name="${esc(s.title)} – dnes" style={{ display: 'flex', flexDirection: 'column', gap: 20, padding: 48, backgroundColor: 'var(--color-canvas)' }}>
<div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
${p("fontSize: 28, fontWeight: 750, lineHeight: '34px'", `${s.title} – ako vyzerá dnes`)}
${p("fontSize: 15, lineHeight: '22px', color: 'var(--color-ink-muted)'", `${s.url}, odfotené 15. 12. 2026 v šírke 1 440 px. ${s.what} Nič tu nie je prerobené, hodnoty vpravo sú namerané zo stránky.`)}
</div>
<div style={{ display: 'flex', gap: 40, alignItems: 'flex-start' }}>
<img layer-name="Snímka ${esc(s.url)}" src="data:image/jpeg;base64,${img}" style={{ width: 960, height: 600, flexShrink: 0, borderRadius: 8, border: '1px solid var(--color-line-strong)' }} />
<div layer-name="Dizajnové prvky" style={{ display: 'flex', flexDirection: 'column', gap: 18, width: 344, flexShrink: 0 }}>
${p("fontSize: 20, fontWeight: 700", "Dizajnové prvky")}
${group("Postavené na", line(s.built))}
${group("Písmo", line(s.font))}
${group("Veľkosti písma", s.type.map(line).join(""))}
${group("Farby", s.colors.map(swatch).join(""))}
${group("Tlačidlá", `<div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>${s.buttons.map(btn).join("")}</div>`)}
${group("Zaoblenia", line(s.radius))}
${group("Ďalej", s.other.map(line).join(""))}
</div></div></div>`;
};
const chosen = keys.split(",").map((k) => S.find((s) => s.key === k)!);
const jsx = chosen.length === 1 ? section(chosen[0]) : `<div layer-name="Systémy – dnes" style={{ display: 'flex', flexDirection: 'column' }}>${chosen.map(section).join("")}</div>`;
writeFileSync(outFile, target ? JSON.stringify({ fileId: "01M9W719RYY45K5ZNVAZDX757S", targetNodeId: target, mode: mode ?? "replace", jsx }) : jsx);
console.log(outFile, (jsx.length / 1024).toFixed(0), "kB");
