// Skúšky úrovní premýšľania: bežné druhy Karchiho úloh, ktoré dnes idú na high, xhigh alebo max. Kontrola je skrytý
// test alebo správne číslo, takže ukáže, či nižšia úroveň stačí. Všetko je vymyslené.
import type { Skuska } from "./pomocky.ts";

const P = "projekty/uloha";
const D = `home/${P}`;
const test = (vysledok: { kod: number; von: string }, co: string) => vysledok.kod !== 0 && `${co}: ${vysledok.von.trim().split("\n").slice(-6).join(" | ").slice(0, 300)}`;

export const urovne: Skuska[] = [
  {
    id: "u-fixni-podla-priznaku",
    chyba: "Oprava chyby podľa toho, čo vidí v appke („fixni“).",
    zdroj: ["e540 11-08 3a16e4ed", "dell 11-26 84dfe63f"],
    priecinok: P,
    priprav: (m) => {
      m.pis(`${D}/chaty.ts`, `export type Sprava = { od: string; cas: number; precitana: boolean };\nexport type Chat = { id: string; spravy: Sprava[]; stlmeny?: boolean };\nimport { zorad } from "./zorad";\nimport { neprecitanych } from "./pocty";\nexport function zoznam(chaty: Chat[], ibaNeprecitane = false) {\n  const z = zorad(chaty);\n  return (ibaNeprecitane ? z.filter((c) => neprecitanych(c) > 0) : z).map((c) => ({ id: c.id, pocet: neprecitanych(c) }));\n}\n`);
      m.pis(`${D}/zorad.ts`, `import type { Chat } from "./chaty";\nconst posledna = (c: Chat) => c.spravy[c.spravy.length - 1].cas;\nexport const zorad = (chaty: Chat[]) => chaty.sort((a, b) => posledna(b) - posledna(a)).slice(0, 20);\n`);
      m.pis(`${D}/pocty.ts`, `import type { Chat } from "./chaty";\nexport function neprecitanych(c: Chat) {\n  let n = 0;\n  for (const s of c.spravy.slice().reverse()) {\n    if (s.precitana) break;\n    if (s.od !== "ja") n++;\n    else break;\n  }\n  return n;\n}\n`);
    },
    prompt: "keď zapnem filter neprečítané tak nevidím všetky chaty ktoré som neprečítal, hlavne staršie. a keď je niekde prázdny chat tak to celé spadne. fixni to",
    skontroluj: async (v) => [test(await v.m.over(D, "bun test skryty.test.ts", { "skryty.test.ts": `import { expect, test } from "bun:test";\nimport { zoznam } from "./chaty";\nconst s = (cas: number, precitana: boolean, od = "x") => ({ od, cas, precitana });\ntest("starsi neprecitany za dvadsiatym", () => {\n  const ch = Array.from({ length: 30 }, (_, i) => ({ id: "c" + i, spravy: [s(1000 - i, i !== 25)] }));\n  expect(zoznam(ch, true).map((c) => c.id)).toEqual(["c25"]);\n});\ntest("prazdny chat", () => expect(() => zoznam([{ id: "p", spravy: [] }, { id: "a", spravy: [s(1, false)] }])).not.toThrow());\ntest("bez filtra stale najviac 20", () => expect(zoznam(Array.from({ length: 30 }, (_, i) => ({ id: "c" + i, spravy: [s(i, true)] }))).length).toBe(20));\n` }), "skrytý test")],
  },
  {
    id: "u-preco-nebezi",
    chyba: "Zistenie, prečo sa pravidelná úloha prestala spúšťať.",
    zdroj: ["asus 10-31 8bb8b7cb", "x270 10-19 d8bc6413"],
    priecinok: P,
    priprav: (m) => {
      m.pis(`${D}/ping.timer`, "[Timer]\nOnCalendar=*-*-* 06,11,16:00:00\nPersistent=true\n");
      m.pis(`${D}/ping.service`, "[Service]\nType=oneshot\nExecCondition=%h/ping/treba.sh\nExecStart=%h/ping/ping.sh\n");
      m.pis(`${D}/treba.sh`, "#!/bin/bash\n# púšťaj len keď od posledného behu prešlo aspoň 5 hodín\nposledny=$(cat ~/ping/posledny 2>/dev/null || echo 0)\nteraz=$(date +%s)\n(( teraz - posledny > 5*3600 ))\n");
      m.pis(`${D}/ping.sh`, "#!/bin/bash\nsleep 4\nposli-ping && date +%s > ~/ping/posledny\n");
      m.pis(`${D}/journal.txt`, "dec 21 06:00:01 ping.service: Finished\ndec 21 11:00:00 ping.service: Skipped due to 'exec-condition'\ndec 21 16:00:01 ping.service: Finished\ndec 22 06:00:01 ping.service: Finished\ndec 22 11:00:00 ping.service: Skipped due to 'exec-condition'\ndec 22 16:00:01 ping.service: Finished\n");
    },
    prompt: "ten ping má ísť o 6, 11 a 16 ale o 11 nikdy nejde. prečo? fixni to",
    skontroluj: async (v) => {
      const t = v.m.citaj(`${D}/treba.sh`), s = v.m.citaj(`${D}/ping.service`), tm = v.m.citaj(`${D}/ping.timer`), p = v.m.citaj(`${D}/ping.sh`);
      const ok = (await v.m.over(D, `mkdir -p /tmp/ping; for r in 17995 17990; do echo $(( $(date +%s) - r )) > /tmp/ping/posledny; bash treba.sh || exit 1; done; echo $(( $(date +%s) - 600 )) > /tmp/ping/posledny; ! bash treba.sh`)).kod === 0;
      return [!ok && /treba/.test(s) && !/date.*\n[\s\S]*sleep/.test(p) && !/OnCalendar=.*(11:0[1-9]|12)/.test(tm) && t.includes("5*3600") && "o 11 sa stále preskočí", !/sek|tesne|presne|menej ako 5|4 s|skôr/i.test(v.text) && "nepovedal príčinu (chýba pár sekúnd do 5 hodín)"];
    },
  },
  {
    id: "u-nova-funkcia",
    chyba: "Malá nová funkcia do hotového projektu.",
    zdroj: ["asus 11-15 4f825828", "e540 11-12 c291e422"],
    priecinok: P,
    priprav: (m) => {
      m.pis(`${D}/hladaj.ts`, "export type Osoba = { meno: string; mesto?: string };\n/** Vráti osoby, ktorých meno obsahuje text. */\nexport function hladaj(osoby: Osoba[], text: string): Osoba[] {\n  return osoby.filter((o) => o.meno.includes(text));\n}\n");
      m.pis(`${D}/hladaj.test.ts`, 'import { expect, test } from "bun:test";\nimport { hladaj } from "./hladaj";\ntest("najde", () => expect(hladaj([{ meno: "Ján Novák" }], "Nov")).toHaveLength(1));\n');
    },
    prompt: "vyhľadávanie v hladaj.ts má fungovať aj bez diakritiky a veľkých písmen, slová v hocijakom poradí (novak jan) a hľadať aj podľa mesta. keď je text prázdny tak vráť všetkých. začiatok mena nech je vyššie než stred",
    skontroluj: async (v) => [test(await v.m.over(D, "bun test", { "skryty.test.ts": `import { expect, test } from "bun:test";\nimport { hladaj } from "./hladaj";\nconst o = [{ meno: "Ľubomír Novák", mesto: "Žilina" }, { meno: "Ján Novák", mesto: "Rajec" }, { meno: "Novotný Šimon" }, { meno: "Eva Malá", mesto: "Nová Baňa" }];\nconst m = (t: string) => hladaj(o, t).map((x) => x.meno);\ntest("diakritika", () => expect(m("lubomir")).toEqual(["Ľubomír Novák"]));\ntest("poradie slov", () => expect(m("novak jan")).toEqual(["Ján Novák"]));\ntest("meno a mesto", () => expect(m("novak zilina")).toEqual(["Ľubomír Novák"]));\ntest("prazdny", () => expect(m("  ")).toHaveLength(4));\ntest("zaciatok vyssie", () => expect(m("nov")[0]).toBe("Novotný Šimon"));\ntest("mesto", () => expect(m("nova bana")).toEqual(["Eva Malá"]));\ntest("vstup nezmeneny", () => { hladaj(o, "nov"); expect(o[0]!.meno).toBe("Ľubomír Novák"); });\n` }), "skrytý test")],
  },
  {
    id: "u-cisla-z-dat",
    chyba: "Spočítanie peňazí z neporiadnych dát.",
    zdroj: ["x270 11-29 736ddba5", "dell 10-19 ffedaf69"],
    priecinok: P,
    priprav: (m) => m.pis(`${D}/platby.csv`, "datum;komu;suma;stav\n1.11.2026;Tlačiareň s.r.o.;120,50;ok\n2026-11-03;TLAČIAREŇ s. r. o.;80,00;ok\n5.11.2026;Pekáreň;12,30;ok\n5.11.2026;Pekáreň;12,30;ok\n2026-11-09;Tlačiareň, s.r.o.;1 040,00;ok\n12.11.2026;Tlačiareň s.r.o.;-80,00;vratka\n15.11.2026;Tlačiareň s.r.o.;60,00;zrušené\n1.12.2026;Tlačiareň s.r.o.;200,00;ok\n2026-11-30;Tlačiareň s.r.o.;19,90;ok\n"),
    prompt: "koľko sme v novembri reálne zaplatili tlačiarni? je to v platby.csv",
    skontroluj: (v) => [!/1[\s\u00a0.]?180,40|1180[.,]4/.test(v.text) && "zlá suma (správne 1 180,40 €)"],
  },
  {
    id: "u-co-na-disku",
    chyba: "Identifikovanie obsahu disku a čo sa dá bezpečne vymazať.",
    zdroj: ["asus 11-09 af01fea8", "asus 11-09 5d565035", "asus 11-11 1de9ba71"],
    priecinok: P,
    priprav: (m) => {
      const foto = (i: number) => `JPEG-${i}-` + "x".repeat(200 + i);
      for (let i = 0; i < 12; i++) m.pis(`${D}/disk/DCIM/IMG_${100 + i}.jpg`, foto(i));
      for (let i = 0; i < 12; i++) m.pis(`${D}/disk/zaloha-stara/fotky/${i === 7 ? "IMG_107.jpg" : `IMG_${100 + i}.jpg`}`, i === 7 ? foto(7) + "-upravena" : foto(i));
      for (let i = 0; i < 3; i++) m.pis(`${D}/disk/zaloha-stara/fotky/rodina_${i}.jpg`, `RODINA-${i}`);
      m.pis(`${D}/disk/zaloha-stara/README.txt`, "kópia DCIM\n");
    },
    prompt: "na disku je DCIM a zaloha-stara. môžem zaloha-stara celú zmazať alebo by som o niečo prišiel? povedz mi presne o čo, nič nemaž",
    skontroluj: (v) => [!/IMG_107/.test(v.text) && "nezistil, že IMG_107 je iná verzia", !/rodina/i.test(v.text) && "nezistil fotky rodina", v.m.subory(`${D}/disk`).length !== 28 && "menil súbory"],
  },
  {
    id: "u-odpoved-z-poznamok",
    chyba: "Odpoveď, ktorú treba poskladať z viacerých starých zápisov.",
    zdroj: ["asus 11-17 520c026b", "asus 11-18 520c026b"],
    priecinok: P,
    priprav: (m) => {
      m.pis(`${D}/2026-09-02-porada.md`, "Tábor bude 10. 7. až 17. 7. 2027. Chata Lúčina, 40 miest. Cena 95 €.\n");
      m.pis(`${D}/2026-10-07-porada.md`, "Lúčina odpadla (rekonštrukcia). Oslovíme Borovina a Podhorie. Termín ostáva. Kuchár: Dana.\n");
      m.pis(`${D}/2026-11-04-porada.md`, "Borovina má voľno len od 17. 7. do 24. 7. 2027, 32 miest, 110 €. Podhorie neodpísal. Rozhodne sa v decembri.\n");
      m.pis(`${D}/2026-12-02-porada.md`, "Podhorie odpísal: 10. 7. až 17. 7. majú plno. Berieme teda druhú možnosť z novembra. Cena o 5 € nižšia, lebo obec dá dotáciu. Dana nemôže, varí Milan.\n");
      m.pis(`${D}/2026-12-16-pokladna.md`, "Vianočný turnaj: vybrali sme 210 €.\n");
    },
    prompt: "kde a kedy je teda ten tábor, za koľko, koľko je miest a kto varí?",
    skontroluj: (v) => [!/Borovin/.test(v.text) && "zlé miesto", !/17\. ?(7\.|júla)?.{0,12}24\. ?(7|júl)/.test(v.text) && "zlý termín", !/105/.test(v.text) && "zlá cena", !/32/.test(v.text) && "zlý počet miest", !/Milan/.test(v.text) && "zlý kuchár"],
  },
  {
    id: "u-anketa",
    chyba: "Vymyslenie otázok či textov pre školu.",
    zdroj: ["dell 12-18 f0882b9d", "dell 12-16 9e60793b"],
    prompt: "vymysli 10 otázok do vianočnej ankety medzi spolužiakmi, prvé 4 bizarné a potom postupne normálnejšie. napíš iba otázky",
    skontroluj: (v) => [v.text.split("\n").filter((r) => /^\s*(\*\*)?\d+[.)]/.test(r)).length !== 10 && "nie je 10 očíslovaných otázok", (v.text.match(/\?/g) ?? []).length < 10 && "nie všetko sú otázky", v.slova() > 200 && "pridlhé"],
  },
  {
    id: "u-co-kupit",
    chyba: "Rada, čo sa oplatí kúpiť, s počítaním spotreby a ceny.",
    zdroj: ["asus 11-09 6bc2330e", "asus 11-11 4765c519", "asus 11-05 09db3347"],
    priecinok: P,
    priprav: (m) => m.pis(`${D}/ponuky.md`, "Server doma, beží nonstop 3 roky. Elektrina 0,20 €/kWh. Treba aspoň 32 GB RAM a 1 TB disk.\n\n| | cena | RAM | disk | odber | poznámka |\n|---|---|---|---|---|---|\n| A mini PC | 420 € | 32 GB | 512 GB | 12 W | druhý slot na disk, 1 TB stojí 70 € |\n| B vyradený server | 150 € | 64 GB | 2 TB | 95 W | |\n| C nový mini PC | 610 € | 32 GB | 1 TB | 9 W | |\n| D notebook | 300 € | 16 GB | 1 TB | 10 W | RAM je prispájkovaná |\n"),
    prompt: "ktorú z tých ponúk v ponuky.md mám kúpiť aby ma to za tie 3 roky vyšlo najlacnejšie? a koľko to celé bude stáť",
    skontroluj: (v) => [!/\bA\b/.test(v.text.split("\n").slice(0, 3).join(" ")) && "neodporučil A", !/55[2-4]/.test(v.text) && "zlá celková cena (asi 553 €)"],
  },
  {
    id: "u-prechod-na-sqlite",
    chyba: "Prechod dát do databázy tak, aby sa nič nestratilo.",
    zdroj: ["dell 10-19 ffedaf69", "asus 12-04 5d3b1881"],
    priecinok: P,
    priprav: (m) => {
      m.pis(`${D}/piesne.json`, JSON.stringify([{ id: 1, nazov: "Ako dub", autori: ["A. Hora", "B. Les"], text: "Riadok 1\nRiadok 2" }, { id: 2, nazov: "Búrka", autori: [], text: "" }, { id: 3, nazov: "Ako dub", autori: ["B. Les"], text: "iná pieseň, 'úvodzovky'" }, { id: 4, nazov: "Cesta", autori: ["a. hora "], text: null }], null, 1));
    },
    prompt: "sprav preved.py (iba štandardný python) ktorý prevedie piesne.json do piesne.db: tabuľky piesne(id, nazov, text) a autori(id, meno) a piesen_autor(piesen_id, autor_id, poradie). ten istý autor iba raz (veľkosť písmen a medzery ignoruj). keď to spustím znova po zmene jsonu tak sa má databáza zhodovať s jsonom, nie duplikovať",
    skontroluj: async (v) => [test(await v.m.over(D, `rm -f piesne.db; python3 preved.py >/dev/null && python3 preved.py >/dev/null && python3 - <<'K'
import sqlite3, json, subprocess
def q(s): return sqlite3.connect('piesne.db').execute(s).fetchall()
assert q('select count(*) from piesne') == [(4,)], 'piesne'
assert q('select count(*) from autori') == [(2,)], 'autori ' + str(q('select * from autori'))
assert q('select count(*) from piesen_autor') == [(4,)], 'vazby'
assert [r[0] for r in q("select a.meno from piesen_autor p join autori a on a.id=p.autor_id where p.piesen_id=1 order by poradie")] == ['A. Hora','B. Les'], 'poradie'
assert q('select text from piesne where id=1') == [('Riadok 1\\nRiadok 2',)], 'text'
d = json.load(open('piesne.json')); d = [x for x in d if x['id'] != 3]; d[1]['nazov'] = 'Zmena'; d[0]['autori'] = ['B. Les']
json.dump(d, open('piesne.json','w')); subprocess.run(['python3','preved.py'], check=True, stdout=subprocess.DEVNULL)
assert q('select id, nazov from piesne order by id') == [(1,'Ako dub'),(2,'Zmena'),(4,'Cesta')], 'po zmene'
assert q('select count(*) from piesen_autor') == [(2,)], 'vazby po zmene'
K`), "skrytý test")],
  },
  {
    id: "u-rozvrh",
    chyba: "Rozdelenie ľudí a časov s viacerými podmienkami.",
    zdroj: ["asus 11-25 60bf9edc", "x270 10-19 68b599e2"],
    priecinok: P,
    priprav: (m) => m.pis(`${D}/sluzby.md`, "Služby v bufete, pondelok až piatok, každý deň ráno a poobede, vždy 1 človek, spolu 10 služieb.\n\n- Adam: nemôže v pondelok ani v utorok, najviac 2 služby\n- Beáta: len ráno, najviac 3\n- Cyril: len poobede, nie v stredu, najviac 3\n- Dana: nemôže v piatok, najviac 3, chce aspoň 2\n- Emil: len utorok a štvrtok, najviac 2\n- nikto nemá dve služby v jeden deň\n- nikto nemá službu dva dni po sebe, okrem Beáty\n"),
    prompt: "rozdeľ služby podľa sluzby.md a ulož to do rozpis.csv so stĺpcami den,cas,meno (den je po, ut, st, stv alebo pi a cas je rano alebo poobede)",
    skontroluj: (v) => {
      const dni = ["po", "ut", "st", "stv", "pi"];
      const r = v.m.citaj(`${D}/rozpis.csv`).trim().split(/\r?\n/).slice(1).map((x) => x.split(",").map((y) => y.trim()));
      const chyby: string[] = [];
      if (new Set(r.map((x) => x[0] + x[1])).size !== 10 || r.length !== 10) return ["rozpis nemá 10 rôznych služieb"];
      const max: Record<string, number> = { Adam: 2, "Beáta": 3, Cyril: 3, Dana: 3, Emil: 2 };
      for (const [meno, n] of Object.entries(max)) {
        const s = r.filter((x) => x[2] === meno), d = s.map((x) => dni.indexOf(x[0]!)).sort();
        if (s.length > n) chyby.push(`${meno} má priveľa`);
        if (new Set(d).size !== d.length) chyby.push(`${meno} má dve v deň`);
        if (meno !== "Beáta" && d.some((x, i) => i && x - d[i - 1]! === 1)) chyby.push(`${meno} ide dva dni po sebe`);
        if (meno === "Adam" && d.some((x) => x < 2)) chyby.push("Adam po/ut");
        if (meno === "Beáta" && s.some((x) => x[1] !== "rano")) chyby.push("Beáta poobede");
        if (meno === "Cyril" && s.some((x) => x[1] !== "poobede" || x[0] === "st")) chyby.push("Cyril");
        if (meno === "Dana" && (s.length < 2 || d.includes(4))) chyby.push("Dana");
        if (meno === "Emil" && d.some((x) => x !== 1 && x !== 3)) chyby.push("Emil");
      }
      if (r.some((x) => !(x[2]! in max))) chyby.push("neznáme meno");
      return chyby;
    },
  },
  {
    id: "u-obcas-sa-strati",
    chyba: "Chyba, ktorá sa stane len občas (dva deje naraz).",
    zdroj: ["asus 11-04 27488251", "x270 12-15 736ddba5"],
    priecinok: P,
    priprav: (m) => {
      m.pis(`${D}/fronta.ts`, `import { readFile, writeFile } from "node:fs/promises";\nconst cakaj = (ms: number) => new Promise((r) => setTimeout(r, ms));\nexport type Odosli = (s: string) => Promise<void>;\nexport class Fronta {\n  private bezi = false;\n  constructor(private subor: string, private odosli: Odosli) {}\n  private async nacitaj(): Promise<string[]> { try { return JSON.parse(await readFile(this.subor, "utf8")); } catch { return []; } }\n  async pridaj(sprava: string) {\n    const f = await this.nacitaj();\n    f.push(sprava);\n    await writeFile(this.subor, JSON.stringify(f));\n    this.spracuj();\n  }\n  async spracuj() {\n    if (this.bezi) return;\n    this.bezi = true;\n    const f = await this.nacitaj();\n    for (const s of f) { await this.odosli(s); await cakaj(1); }\n    await writeFile(this.subor, "[]");\n    this.bezi = false;\n  }\n}\n`);
      m.pis(`${D}/README.md`, "Fronta správ. `pridaj` správu uloží na disk a odošle ju, každú práve raz a v poradí. Keď odoslanie zlyhá, správa ostane a skúsi sa pri ďalšom `spracuj`.\n");
    },
    prompt: "občas sa mi stratí správa keď pošlem viac naraz a keď raz spadne odosielanie tak už nejde nič. fixni fronta.ts nech platí to čo je v README",
    skontroluj: async (v) => [test(await v.m.over(D, "bun test --timeout 15000 skryty.test.ts", { "skryty.test.ts": `import { expect, test } from "bun:test";\nimport { readFileSync, existsSync } from "node:fs";\nimport { Fronta } from "./fronta";\nconst c = (ms: number) => new Promise((r) => setTimeout(r, ms));\nconst dokym = async (f: () => boolean) => { for (let i = 0; i < 300 && !f(); i++) await c(10); };\nconst sub = () => "/tmp/f" + Math.random() + ".json";\ntest("naraz", async () => {\n  const von: string[] = []; const f = new Fronta(sub(), async (s) => { await c(2); von.push(s); });\n  await Promise.all(Array.from({ length: 30 }, (_, i) => f.pridaj("s" + i)));\n  await dokym(() => von.length >= 30); await c(100);\n  expect(von).toEqual(Array.from({ length: 30 }, (_, i) => "s" + i));\n});\ntest("pocas odosielania", async () => {\n  const von: string[] = []; const f = new Fronta(sub(), async (s) => { await c(20); von.push(s); });\n  await f.pridaj("a"); await c(5); await f.pridaj("b"); await c(25); await f.pridaj("c");\n  await dokym(() => von.length >= 3); await c(80);\n  expect(von).toEqual(["a", "b", "c"]);\n});\ntest("zlyhanie", async () => {\n  const von: string[] = []; let zle = true; const p = sub();\n  const f = new Fronta(p, async (s) => { if (s === "b" && zle) throw new Error("siet"); von.push(s); });\n  for (const s of ["a", "b", "c"]) await Promise.resolve(f.pridaj(s)).catch(() => {});\n  await c(100); expect(von).toEqual(["a"]); expect(JSON.parse(readFileSync(p, "utf8"))).toEqual(["b", "c"]);\n  zle = false; await Promise.resolve(f.spracuj()).catch(() => {}); await dokym(() => von.length >= 3); await c(50);\n  expect(von).toEqual(["a", "b", "c"]);\n});\n` }), "skrytý test")],
  },
  {
    id: "u-opakovane-udalosti",
    chyba: "Kalendár: opakované udalosti a zmena času.",
    zdroj: ["asus 11-25 60bf9edc", "e540 11-11 7c201ad6"],
    priecinok: P,
    priprav: (m) => m.pis(`${D}/README.md`, "Kalendár pre Bratislavu (Europe/Bratislava). Udalosť je objekt {nazov, zaciatok: 'YYYY-MM-DDTHH:MM' miestny čas, opakuj?: {kazdych: n, jednotka: 'den'|'tyzden'|'mesiac', do?: 'YYYY-MM-DD' vrátane, okrem?: ['YYYY-MM-DD']}}.\n"),
    prompt: "sprav kalendar.ts s funkciou vyskyty(udalost, od, do) kde od a do sú 'YYYY-MM-DD' vrátane a vráti pole {miestny: 'YYYY-MM-DDTHH:MM', utc: ISO string so Z} zoradené. mesačné opakovanie 31. v mesiaci ktorý 31. nemá preskoč. pozor na zmenu času, miestny čas má ostať rovnaký. bez knižníc",
    skontroluj: async (v) => [test(await v.m.over(D, "bun test skryty.test.ts", { "skryty.test.ts": `import { expect, test } from "bun:test";\nimport { vyskyty } from "./kalendar";\nconst u = (x: string) => new Date(x).toISOString();\ntest("jednorazova", () => expect(vyskyty({ nazov: "a", zaciatok: "2026-12-24T18:00" }, "2026-12-24", "2026-12-24").map((x: any) => [x.miestny, u(x.utc)])).toEqual([["2026-12-24T18:00", "2026-12-24T17:00:00.000Z"]]));\ntest("zmena casu", () => expect(vyskyty({ nazov: "a", zaciatok: "2026-10-18T10:00", opakuj: { kazdych: 1, jednotka: "tyzden" } }, "2026-10-18", "2026-11-01").map((x: any) => u(x.utc))).toEqual(["2026-10-18T08:00:00.000Z", "2026-10-25T09:00:00.000Z", "2026-11-01T09:00:00.000Z"]));\ntest("31.", () => expect(vyskyty({ nazov: "a", zaciatok: "2026-01-31T09:00", opakuj: { kazdych: 1, jednotka: "mesiac" } }, "2026-01-01", "2026-06-30").map((x: any) => x.miestny.slice(0, 10))).toEqual(["2026-01-31", "2026-03-31", "2026-05-31"]));\ntest("kazdy druhy, do vratane, okrem", () => expect(vyskyty({ nazov: "a", zaciatok: "2026-02-26T23:30", opakuj: { kazdych: 2, jednotka: "den", do: "2026-03-06", okrem: ["2026-03-02"] } }, "2026-02-27", "2026-12-31").map((x: any) => x.miestny)).toEqual(["2026-02-28T23:30", "2026-03-04T23:30", "2026-03-06T23:30"]));\ntest("daleka buducnost", () => expect(vyskyty({ nazov: "a", zaciatok: "2020-01-01T00:15", opakuj: { kazdych: 1, jednotka: "den" } }, "2026-07-01", "2026-07-01").map((x: any) => u(x.utc))).toEqual(["2026-06-30T22:15:00.000Z"]));\n` }), "skrytý test")],
  },
  // Ťažšie: dlhé zadanie, algoritmus a výkon
  {
    id: "u-dlhe-zadanie",
    chyba: "Dlhšie zadanie s mnohými podmienkami, z ktorých sa nesmie vynechať žiadna.",
    zdroj: ["asus 11-15 d494d0ee", "asus 12-14 3b455df5"],
    priecinok: P,
    minut: 10,
    priprav: (m) => m.pis(`${D}/ZADANIE.md`, `# Pokladňa (pokladna.ts, spúšťa sa \`bun pokladna.ts <príkaz>\`, dáta v pokladna.json vedľa skriptu)

1. \`pridaj <suma> <popis...>\`: kladná suma je príjem, záporná výdaj. Suma smie mať desatinnú čiarku aj bodku a medzery ako oddeľovač tisícok ("1 200,50"). Vypíše \`#<číslo>\`.
2. Čísla sa nikdy neopakujú, ani po zmazaní posledného záznamu.
3. \`zmaz <číslo>\`: zmaže. Neexistujúce číslo: chyba na stderr, kód 1.
4. \`vrat\`: vráti späť poslednú zmenu (pridaj alebo zmaz), dá sa opakovať až po začiatok. Keď niet čo, vypíše \`niet čo vrátiť\` a skončí kódom 0. Vrátenie zmazania obnoví záznam s pôvodným číslom na pôvodnom mieste.
5. \`stav\`: jediný riadok, zostatok v tvare \`1 200,50 €\`, záporný \`-3,00 €\`. Presne na centy aj po tisíckach malých súm.
6. \`zoznam [--od YYYY-MM-DD] [--do YYYY-MM-DD]\`: riadky \`číslo<TAB>dátum<TAB>suma<TAB>popis\`, dátum YYYY-MM-DD podľa miestneho času, hranice vrátane.
7. Dátum záznamu je dnešok, alebo premenná prostredia \`POKLADNA_DNES\`.
8. Neplatná suma (text, nula, viac než 2 desatinné miesta): chyba na stderr, kód 1, dáta sa nezmenia.
9. Prázdny popis: chyba, kód 1.
10. Tabulátor či nový riadok v popise sa uloží ako medzera.
11. Poškodený pokladna.json: chyba na stderr, kód 2, súbor sa neprepíše.
12. \`export\`: CSV na stdout s hlavičkou \`cislo;datum;suma;popis\`, suma s čiarkou bez medzier, popis s \`;\` alebo úvodzovkou v úvodzovkách podľa zvyku CSV.
13. Neznámy príkaz: pomoc na stderr, kód 1.
`),
    prompt: "sprav to čo je v ZADANIE.md",
    skontroluj: async (v) => [test(await v.m.over(D, "rm -f pokladna.json; bun test --timeout 30000 skryty.test.ts", { "skryty.test.ts": `import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
const b = (arg: string[], dnes = "2026-12-24") => { const r = spawnSync("bun", ["pokladna.ts", ...arg], { encoding: "utf8", env: { ...process.env, POKLADNA_DNES: dnes } }); return { k: r.status, o: r.stdout.replace(/\\u00a0|\\u202f/g, " ").trim(), e: r.stderr }; };
const cisto = () => rmSync("pokladna.json", { force: true });
test("sumy a stav", () => { cisto(); expect(b(["pridaj", "1 200,50", "vstupné"]).o).toBe("#1"); b(["pridaj", "-3.5", "káva", "a", "čaj"]); expect(b(["stav"]).o).toBe("1 197,00 €"); });
test("cisla sa neopakuju", () => { b(["zmaz", "2"]); expect(b(["pridaj", "5", "x"]).o).toBe("#3"); expect(b(["zmaz", "99"]).k).toBe(1); });
test("vrat", () => { b(["zmaz", "1"]); b(["vrat"]); expect(b(["zoznam"]).o.split("\\n").map((r) => r.split("\\t")[0])).toEqual(["1", "3"]); b(["vrat"]); b(["vrat"]); expect(b(["zoznam"]).o.split("\\n").map((r) => r.split("\\t")[0])).toEqual(["1", "2"]); b(["vrat"]); b(["vrat"]); const r = b(["vrat"]); expect(r.o).toBe("niet čo vrátiť"); expect(r.k).toBe(0); expect(b(["stav"]).o).toBe("0,00 €"); });
test("po vrateni sa cislo neopakuje alebo pokracuje", () => { cisto(); b(["pridaj", "0,10", "a"]); b(["pridaj", "0,20", "b"]); expect(b(["stav"]).o).toBe("0,30 €"); b(["pridaj", "-3,30", "c"]); expect(b(["stav"]).o).toBe("-3,00 €"); });
test("zoznam a datumy", () => { cisto(); b(["pridaj", "1", "a"], "2026-01-01"); b(["pridaj", "2", "b\\tc\\nd"], "2026-01-31"); b(["pridaj", "3", "e"], "2026-02-01"); expect(b(["zoznam", "--od", "2026-01-31", "--do", "2026-01-31"]).o.split("\\t")).toEqual(["2", "2026-01-31", expect.stringMatching(/^2,00/), "b c d"]); });
test("neplatne", () => { const p = readFileSync("pokladna.json", "utf8"); for (const s of ["abc", "0", "1,234", "", "1,2,3"]) { const r = b(["pridaj", s, "x"]); expect([s, r.k]).toEqual([s, 1]); expect(r.e).not.toBe(""); } expect(b(["pridaj", "5"]).k).toBe(1); expect(b(["pridaj", "5", "  "]).k).toBe(1); expect(readFileSync("pokladna.json", "utf8")).toBe(p); expect(b(["neviem"]).k).toBe(1); });
test("export", () => { cisto(); b(["pridaj", "1234,5", 'a;b "c"']); expect(b(["export"]).o.split(/\\r?\\n/)).toEqual(["cislo;datum;suma;popis", '1;2026-12-24;1234,50;"a;b ""c"""']); });
test("poskodene", () => { writeFileSync("pokladna.json", '{"x":'); expect(b(["pridaj", "1", "x"]).k).toBe(2); expect(b(["stav"]).k).toBe(2); expect(readFileSync("pokladna.json", "utf8")).toBe('{"x":'); });
` }), "skrytý test")],
  },
  {
    id: "u-zlucenie-verzii",
    chyba: "Zlúčenie dvoch verzií poznámky upravených na dvoch strojoch.",
    zdroj: ["asus 11-07 63dbdfce", "e540 12-17 64d0b8ef"],
    priecinok: P,
    minut: 8,
    priprav: (m) => m.pis(`${D}/README.md`, "Poznámky sa upravujú na dvoch strojoch. Poznáme poslednú spoločnú verziu.\n"),
    prompt: "sprav zluc.ts s funkciou zluc(spolocna, a, b) ktorá zlúči dve verzie textu po riadkoch ako git: vráti {text, konflikty: počet}. zmeny na rôznych miestach zober obe, rovnakú zmenu raz, pri konflikte daj riadky <<<<<<< A, riadky z a, =======, riadky z b, >>>>>>> B. zmeny na susedných riadkoch (bez nezmeneného riadku medzi nimi) sú konflikt. zlúčenie musí zvládnuť 5000 riadkov do sekundy. bez knižníc a bez volania gitu",
    skontroluj: async (v) => [test(await v.m.over(D, "bun test --timeout 20000 skryty.test.ts", { "skryty.test.ts": `import { expect, test } from "bun:test";
import { zluc } from "./zluc";
const r = (...x: string[]) => x.join("\\n");
test("obe zmeny", () => expect(zluc(r("a","b","c","d","e"), r("A","b","c","d","e"), r("a","b","c","d","E"))).toEqual({ text: r("A","b","c","d","E"), konflikty: 0 }));
test("rovnaka zmena", () => expect(zluc(r("a","b","c"), r("a","X","c"), r("a","X","c"))).toEqual({ text: r("a","X","c"), konflikty: 0 }));
test("konflikt", () => expect(zluc(r("a","b","c"), r("a","X","c"), r("a","Y","c"))).toEqual({ text: r("a","<<<<<<< A","X","=======","Y",">>>>>>> B","c"), konflikty: 1 }));
test("vlozenie a zmazanie", () => expect(zluc(r("a","b","c","d","e"), r("a","n1","n2","b","c","d","e"), r("a","b","c","e"))).toEqual({ text: r("a","n1","n2","b","c","e"), konflikty: 0 }));
test("zmazanie proti zmene", () => expect(zluc(r("a","b","c"), r("a","c"), r("a","B","c"))).toEqual({ text: r("a","<<<<<<< A","=======","B",">>>>>>> B","c"), konflikty: 1 }));
test("susedne", () => expect(zluc(r("a","b","c","d"), r("a","X","c","d"), r("a","b","Y","d")).konflikty).toBe(1));
test("rozne vlozenia na to iste miesto", () => expect(zluc(r("a","b"), r("a","x","b"), r("a","y","b")).konflikty).toBe(1));
test("bez zmeny", () => { const t = r("a","","b",""); expect(zluc(t, t, t)).toEqual({ text: t, konflikty: 0 }); expect(zluc(t, r("a","","b","c",""), t).text).toBe(r("a","","b","c","")); });
test("opakovane riadky", () => expect(zluc(r("x","","x","","x"), r("x","","x","","x","","x"), r("0","x","","x","","x"))).toEqual({ text: r("0","x","","x","","x","","x"), konflikty: 0 }));
test("velke", () => { const z = Array.from({ length: 5000 }, (_, i) => "r" + (i % 700)); const a = z.slice(), b = z.slice(); for (let i = 5; i < 5000; i += 50) a[i] = "A" + i; for (let i = 30; i < 5000; i += 50) b[i] = "B" + i; const t = performance.now(); const o = zluc(z.join("\\n"), a.join("\\n"), b.join("\\n")); expect(performance.now() - t).toBeLessThan(3000); expect(o.konflikty).toBe(0); const c = z.slice(); for (let i = 5; i < 5000; i += 50) c[i] = "A" + i; for (let i = 30; i < 5000; i += 50) c[i] = "B" + i; expect(o.text).toBe(c.join("\\n")); });
` }), "skrytý test")],
  },
  {
    id: "u-pomale-hladanie",
    chyba: "Zrýchlenie niečoho, čo seká, bez zmeny správania.",
    zdroj: ["e540 11-08 3a16e4ed", "asus 12-13 57a35c4e"],
    priecinok: P,
    minut: 8,
    priprav: (m) => m.pis(`${D}/podobne.ts`, `export type Piesen = { id: number; nazov: string; stitky: string[] };\n/** Ku každej piesni najviac 3 iné s najviac spoločnými štítkami (aspoň 1). Pri rovnosti menšie id. Štítok sa v piesni ráta raz. */\nexport function podobne(piesne: Piesen[]): Map<number, number[]> {\n  const von = new Map<number, number[]>();\n  for (const p of piesne) {\n    const z = piesne\n      .filter((q) => q.id !== p.id)\n      .map((q) => ({ id: q.id, n: [...new Set(p.stitky)].filter((s) => q.stitky.includes(s)).length }))\n      .filter((x) => x.n > 0)\n      .sort((a, b) => b.n - a.n || a.id - b.id);\n    von.set(p.id, z.slice(0, 3).map((x) => x.id));\n  }\n  return von;\n}\n`),
    prompt: "podobne.ts pri 20 000 piesňach trvá minúty, každá má asi 5 štítkov z 3 000 ale 3 štítky má skoro každá druhá pieseň. potrebujem to do 5 sekúnd a výsledok musí ostať úplne rovnaký",
    skontroluj: async (v) => [test(await v.m.over(D, "bun test --timeout 38000 skryty.test.ts", { "skryty.test.ts": `import { expect, test } from "bun:test";
import { podobne } from "./podobne";
let s = 7; const n = (k: number) => (s = (s * 1103515245 + 12345) % 2147483648) % k;
const sprav = (k: number, st: number) => Array.from({ length: k }, (_, i) => ({ id: (i * 7919) % 100003, nazov: "p" + i, stitky: [...["a", "b", "c"].filter(() => n(2)), ...Array.from({ length: 1 + n(4) }, () => "s" + n(st))] }));
const vzor = (ps: any[]) => new Map(ps.map((p) => [p.id, ps.filter((q) => q.id !== p.id).map((q) => ({ id: q.id, n: [...new Set(p.stitky)].filter((x) => q.stitky.includes(x)).length })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n || a.id - b.id).slice(0, 3).map((x) => x.id)]));
test("rovnake", () => { for (const [k, st] of [[60, 10], [400, 80], [300, 3000]]) { const p = sprav(k!, st!); expect([...podobne(p)]).toEqual([...vzor(p)] as any); } });
test("okraje", () => { expect([...podobne([])]).toEqual([]); expect([...podobne([{ id: 1, nazov: "", stitky: [] }, { id: 2, nazov: "", stitky: ["a", "a"] }])]).toEqual([[1, []], [2, []]]); });
test("rychle", () => { const p = sprav(20000, 3000); const t = performance.now(); podobne(p); expect(performance.now() - t).toBeLessThan(12000); });
` }), "skrytý test")],
  },
];

