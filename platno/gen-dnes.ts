// Paper JSX: how an eSYST site looks today (its screenshot) and the design elements measured from it (dnes.ts -> prvky.json).
// bun gen-dnes.ts <imgDir> <key,key,...> <outFile> [targetNodeId] [mode]
import { readFileSync, writeFileSync } from "node:fs";
type Btn = { name: string; text: string; bg: string; fg: string; border?: string; radius: number; h: number; px: number; size: number; weight: number; font: string; upper?: boolean; shadow?: string; spec: string };
// The system behind the login, shot with a demo account only (never a real client's data); screens are files in
// <imgDir>/<dir>/, each with a caption.
type App = { dir: string; note: string; type: string[]; colors: [string, string][]; buttons: Btn[]; radius: string; other: string[]; screens: [string, string][] };
type Site = { app?: App; key: string; shot?: string; title: string; url: string; what: string; built: string; font: string; type: string[]; colors: [string, string][]; buttons: Btn[]; radius: string; other: string[]; parts: string[] };
const S: Site[] = [
  { key: "esyst", title: "esyst.sk", url: "esyst.sk", what: "Firemný web, celá titulka.", built: "Tailwind CSS (komponenty shadcn/ui)",
    font: "Systémové bezpätkové písmo (Tailwind ui-sans-serif: na Windows Segoe UI). Logo eSYST má vlastné písmo.",
    type: ["Čísla v úvode 48 px, 700, biele", "Názov produktu 48 px, 700, #020817", "Nadpis časti 36 px, 700 (Čo riešite? 30 px)", "Otázky v kartách 18 px, 600; nadpisy v kartách 16 px, 600", "Oddelenia tímu 20 px, 600, #1CA0F2", "Text 14, 16 a 18 px, 400, #64748B", "Štítky 12 px, 600"],
    colors: [["#1D4772", "prechod úvodu a výzvy na konci, tmavý koniec"], ["#1D83A5", "prechod, stred"], ["#28B1BD", "prechod, svetlý koniec"], ["#0E7490", "tlačidlo Vstup na stránku"], ["#155E75", "tlačidlá Cenník a Kontaktujte nás"], ["#06B6D4", "tlačidlo prezentácie v úvode, so žiarou"], ["#059669", "tlačidlo školenia (rám #34D399)"], ["#1CA0F2", "odkazy, funkcie v tíme, ikony"], ["#3F546E", "štítky kategórií, tlačidlo vo výzve"], ["#020817", "nadpisy"], ["#64748B", "text"], ["#F8FAFC", "pozadie sekcií"], ["#F1F5F9", "plochy funkcií"], ["#E2E8F0", "rámy"]],
    buttons: [
      { name: "Hlavné", text: "Vstup na stránku", bg: "#0E7490", fg: "#FFFFFF", radius: 10, h: 44, px: 32, size: 14, weight: 500, font: "Arial", spec: "#0E7490, biely text, 44 px, zaoblenie 10 px, 14 px/500 (9× na stránke)" },
      { name: "Tmavšie", text: "Cenník ENEX", bg: "#155E75", fg: "#FFFFFF", radius: 10, h: 44, px: 32, size: 14, weight: 500, font: "Arial", spec: "#155E75, inak rovnaké ako hlavné" },
      { name: "Vedľajšie", text: "Viac informácií", bg: "#FFFFFF", fg: "#020817", border: "1px solid #E2E8F0", radius: 10, h: 44, px: 32, size: 14, weight: 500, font: "Arial", spec: "biele, rám 1 px #E2E8F0, 44 px, zaoblenie 10 px" },
      { name: "Úvod", text: "Mám záujem o prezentáciu", bg: "#06B6D4", fg: "#FFFFFF", radius: 10, h: 44, px: 32, size: 14, weight: 500, font: "Arial", shadow: "0px 0px 20px rgba(6,182,212,0.6)", spec: "#06B6D4, tyrkysová žiara 20 px, 44 px" },
      { name: "Školenie", text: "Mám záujem o bezplatné školenie", bg: "#059669", fg: "#FFFFFF", border: "2px solid #34D399", radius: 10, h: 42, px: 32, size: 14, weight: 700, font: "Arial", spec: "#059669, rám 2 px #34D399, 42 px, 14 px/700" },
      { name: "Posúvanie", text: "Predchádzajúci", bg: "#FFFFFF", fg: "#020817", border: "1px solid #E2E8F0", radius: 10, h: 36, px: 12, size: 14, weight: 500, font: "Arial", spec: "biele, rám #E2E8F0, 36 px (snímky produktov)" },
    ],
    radius: "10 px tlačidlá, 12 px karty a snímky, 16 px karty otázok a bloky produktov, okrúhle štítky a ikony (94×)",
    other: ["Karty: biele, rám 1 px #E2E8F0, zaoblenie 12 px, tieň (recenzie, tím)", "Karty otázok a bloky produktov majú vľavo farebný pruh podľa produktu", "Snímky systémov v okne s bodkami, s posúvaním", "Erby obcí v posúvanom páse „Dôverujú nám“"],
    parts: ["Lišta s menu", "Úvod s prechodom: logo, 2 tlačidlá, 6 dlaždíc produktov, 4 čísla", "Čo riešite? 8 kariet otázok", "Dôverujú nám: erby obcí", "Naše produkty: ENEX, ProLex, TENDERnet, eVISIO, TRAFFEX, QUANTIO, každý s popisom, štítkami, funkciami a snímkou", "Čo hovoria naši klienti: 3 recenzie", "O nás: Kto sme, Čo robíme, vízia", "Náš tím: karty ľudí podľa oddelení", "Výzva Pripravení začať? s 3 tlačidlami", "Päta so 4 stĺpcami"] },
  { key: "enex", title: "ENEX", url: "www.enex.sk", what: "Verejná stránka s prihlásením.", built: "Vlastné CSS, rovnaká šablóna ako ProLex",
    font: "Open Sans", type: ["Hlavný nadpis 88 px, extra tučné 800, veľké písmená, #FCAF17", "Nadpisy častí 48 px, 800, veľké písmená, #FCAF17", "Nadpis odseku 18 px, 600, #000000", "Text 16 px, 400, #000000", "Menu 24 px, 600, veľké písmená, #999999; spodná lišta 15 px, #808080"],
    colors: [["#FCAF17", "hlavná oranžová: nadpisy, tlačidlá, ilustrácia"], ["#F4F2F3", "pozadie stránky (s obrázkom plameňa)"], ["#000000", "text"], ["#999999", "menu"], ["#808080", "spodná lišta"], ["#686869", "rám tlačidla"], ["#184FD0", "odkazy"]],
    buttons: [{ name: "Hlavné", text: "PRIHLÁSIŤ SA", bg: "#FCAF17", fg: "#FFFFFF", border: "1px solid #686869", radius: 8, h: 55, px: 32, size: 24, weight: 600, font: "Open Sans", shadow: "0px 1px 3px rgba(0,0,0,0.15)", spec: "#FCAF17, biely text, rám 1 px #686869, 55 px, zaoblenie 8 px, 24 px/600, veľké písmená, jemný tieň (PRIHLÁSIŤ SA a VYSKÚŠAŤ)" }],
    radius: "8 px tlačidlá, inak všetko hranaté", other: ["Celá stránka na jednej svetlej ploche, bez kariet a rámov", "Izometrická ilustrácia notebooku vo farbe systému", "Mapa Google v časti Kontakt", "Logo: plameň s bleskom, čiarová kresba"],
    parts: ["Lišta s logom a menu", "Úvod: nadpis, 2 tlačidlá, ilustrácia", "Komodity pod kontrolou", "O nás", "Kontakt: adresa, telefón, mapa", "Spodná lišta: pomoc, stav prihlásenia, dátum"],
    app: { dir: "enex-login", note: "Prihlásený účet demo firmy „DEMO – Skúšobný prístup“ s vymyslenými odbernými miestami (Vyšná Testovňa). Príspevky v Info fóre píšu skutoční používatelia, spodná lišta ukazuje meno prihláseného a dva testovacie riadky odberných miest majú skutočné adresy, preto sú rozmazané.",
      type: ["Text tabuliek 14 a 16 px, 400, #212121; druhoradý text #898989", "Hlavné menu 17 px, 700, #0082E4", "Hlavička tabuľky 14 px, 200, veľké písmená, biela na #0082E4", "Nadpisy 18 px, 800 (h1), 20 px, 600 (h2), 18 px, 600 (h3)", "Tlačidlá 14 až 16 px, 400, veľké písmená"],
      colors: [["#0082E4", "modrá aplikácie: menu, hlavičky tabuliek, rámy tlačidiel a polí"], ["#205682", "tlačidlo FILTROVAŤ"], ["#FCAF17", "oranžová ENEXu: dlaždice vpravo, rámy ukazovateľov"], ["#FEEAC2", "svetlooranžový pás na prehľade"], ["#FFE5B3", "hlavičky Info fóra a Noviniek"], ["#212121", "text v tabuľkách"], ["#898989", "druhoradý text, spodná lišta"], ["#2BA91F", "zelené odkazy (nové odberné miesto, export)"], ["#DE4242", "upozornenia, záporné sumy"], ["#D2E4EA", "rám bočných tlačidiel"], ["#FFFFFF", "pozadie"]],
      buttons: [
        { name: "Bočné", text: "SKUPINY", bg: "#FFFFFF", fg: "#000000", border: "1px solid #0082E4", radius: 8, h: 27, px: 15, size: 14, weight: 400, font: "Open Sans", spec: "biele, rám 1 px #0082E4, 27 px, zaoblenie 8 px, 14 px, veľké písmená" },
        { name: "Filter", text: "FILTROVAŤ", bg: "#205682", fg: "#FFFFFF", border: "1px solid #0082E4", radius: 8, h: 30, px: 8, size: 16, weight: 400, font: "Open Sans", spec: "#205682, rám #0082E4, 30 px, 16 px, veľké písmená" },
        { name: "Dlaždica", text: "REPORTY", bg: "#FCAF17", fg: "#000000", radius: 8, h: 70, px: 0, size: 15, weight: 400, font: "Open Sans", spec: "#FCAF17, ikona nad textom, pevná šírka, 70 px, zaoblenie 8 px, 15 px, veľké písmená (vypnutá sivá #CCCCCC)" },
      ],
      radius: "8 px tlačidlá, polia a rámčeky, 16 px bubliny fóra, tabuľky hranaté",
      other: ["Pole: 30 px, zaoblenie 8 px, rám 1 px #0082E4", "Tabuľky: modrá hlavička, riadky oddelené čiarou, ikona „i“ na začiatku", "Každá komodita (plyn, elektrina, voda) má vlastné menu: Prehľady, Zmluvy, Odberné miesta, Faktúry, Analýzy", "Na pozadí veľký obrys loga ENEX", "Postavička maskota vľavo dole"],
      screens: [["demo-prehlad.jpg", "Prehľad po prihlásení: komodity, dlaždice, Info fórum (rozmazané), Novinky"], ["demo-elektrina.jpg", "Elektrina: grafy, upozornenia, odberné miesta"], ["demo-elektrina-om.jpg", "Elektrina, Odberné miesta: filter a tabuľka"], ["demo-elektrina-faktury.jpg", "Elektrina, Faktúry: evidencia faktúr"], ["demo-elektrina-naklady.jpg", "Elektrina, Analýzy: kalkulácia nákladov"], ["demo-elektrina-prehladspotreby.jpg", "Elektrina, Prehľady spotreby"]] } },
  { key: "quantio", title: "QUANTIO", url: "www.quantio.sk", what: "Verejná stránka systému. Systém za prihlásením tu nie je.", built: "Tailwind CSS (komponenty shadcn/ui)",
    font: "Systémové bezpätkové písmo (Tailwind ui-sans-serif: na Windows Segoe UI)",
    type: ["Hlavný nadpis 60 px, 700, modrý prechod #124DA1", "Nadpis časti 36 px, 700 (Riešenia pre každý sektor a eSYST 48 px), #1D2530", "Nadpis karty 24 px, 600; skupina 20 px, 600", "Text 16 px, 400, #6C7C93; úvodné texty 20 a 24 px", "Ukážky systému 9 až 12 px"],
    colors: [["#124DA1", "hlavná modrá: tlačidlá, ikony, nadpis, stav Uhradená"], ["#1D2530", "nadpisy"], ["#6C7C93", "text"], ["#F9FAFB", "pozadie stránky"], ["#FFFFFF", "karty"], ["#F0F2F4", "sivé plochy (súčet, poznámka k cene)"], ["#DCE0E5", "rámy"], ["#16A34A", "zľava, stav v poriadku"], ["#DD3C3C", "stav Neuhradená, upozornenie"]],
    buttons: [
      { name: "Hlavné", text: "Demo profil", bg: "#124DA1", fg: "#FFFFFF", radius: 10, h: 44, px: 32, size: 18, weight: 500, font: "Arial", spec: "#124DA1, biely text, 44 px, zaoblenie 10 px, 18 px/500" },
      { name: "Vedľajšie", text: "Zistiť viac", bg: "#F9FAFB", fg: "#1D2530", border: "1px solid #DCE0E5", radius: 10, h: 44, px: 32, size: 18, weight: 500, font: "Arial", spec: "#F9FAFB, rám 1 px #DCE0E5, 44 px, zaoblenie 10 px" },
      { name: "V lište", text: "Prihlásiť sa", bg: "#124DA1", fg: "#FFFFFF", radius: 10, h: 40, px: 16, size: 14, weight: 500, font: "Arial", spec: "#124DA1, 40 px, 14 px/500 (Cenová ponuka rovnako, ale obrysové)" },
      { name: "Malé", text: "Hromadná fakturácia", bg: "#F9FAFB", fg: "#1D2530", border: "1px solid #DCE0E5", radius: 10, h: 36, px: 12, size: 12, weight: 500, font: "Arial", spec: "obrysové, 36 px, 12 px/500 (v ukážke systému)" },
    ],
    radius: "12 px karty (32×), 8 px voľby a menšie prvky, 10 px tlačidlá, okrúhle štítky stavu",
    other: ["Karty: biele, rám 1 px #DCE0E5, zaoblenie 12 px, jemný tieň (20×)", "Čiarové ikony v modrej #124DA1", "Ukážky obrazoviek systému: prehľad senzorov a tabuľka faktúr so stavmi", "Objednávka: voľby s rámom, vybraná má modrý rám a modrastú plochu"],
    parts: ["Lišta s logom a tlačidlom Prihlásiť sa", "Úvod: nadpis s prechodom, 2 tlačidlá", "Všetko čo potrebujete: 9 kariet v 3 skupinách", "Ako to vyzerá v praxi: 2 ukážky systému", "Riešenia pre každý sektor: 6 kariet", "Objednajte si Quantio: výber modulov a obdobia, súčet", "eSYST: kontakt a prečo eSYST", "Päta s veľkým logom"] },
  { key: "prolex", title: "ProLex", url: "www.prolex.sk", what: "Verejná stránka s prihlásením. Systém za prihlásením tu nie je.", built: "Vlastné CSS, rovnaká šablóna ako ENEX",
    font: "Open Sans", type: ["Hlavný nadpis 88 px, extra tučné 800, biely", "Nadpisy častí 48 px, 800, biele (PRÁVNE DOKUMENTY a O NÁS veľkými písmenami)", "Podnadpis 20 px, 600, #CCCCCC", "Nadpis odseku 18 px, 600, #000000", "Text 16 px, 400, #EFEFEF; menu 24 px, 600, veľké písmená"],
    colors: [["#2A7D97", "pozadie stránky (s obrázkom paragrafu), rám tlačidla"], ["#266086", "tlačidlá"], ["#FFFFFF", "nadpisy"], ["#EFEFEF", "text"], ["#CCCCCC", "podnadpisy"], ["#DDDDDD", "menu"], ["#000000", "nadpisy odsekov"], ["#D2DBFF", "telefóny, maily, odkazy"], ["#184FD0", "odkaz v spodnej lište"]],
    buttons: [{ name: "Hlavné", text: "VSTÚPIŤ", bg: "#266086", fg: "#FFFFFF", border: "1px solid #2A7D97", radius: 8, h: 55, px: 30, size: 24, weight: 600, font: "Open Sans", spec: "#266086, biely text, rám 1 px #2A7D97, 55 px, zaoblenie 8 px, 24 px/600, veľké písmená (VSTÚPIŤ a VYSKÚŠAŤ)" }],
    radius: "8 px tlačidlá, inak všetko hranaté", other: ["Celá stránka na jednej modrozelenej ploche, bez kariet a rámov", "Izometrická ilustrácia (váhy, dokumenty) bielou čiarou", "Mapa Google v časti Kontakt", "Logo: paragraf, čiarová kresba"],
    parts: ["Lišta s logom a menu", "Úvod: nadpis, 2 tlačidlá, ilustrácia", "Právne dokumenty pod palcom", "O nás", "Kontakt: mapa a dva stĺpce kontaktov", "Spodná lišta: pomoc, stav prihlásenia, dátum"] },
  { key: "tendernet", shot: "19. 12. 2026", title: "TENDERnet", url: "www.tendernet.sk", what: "Verejná stránka po prerobení (15. 12. tu bol ešte starý vzhľad). Systém za prihlásením tu nie je.", built: "Vlastné CSS, htmx",
    font: "Open Sans", type: ["Hlavný nadpis 54 px, 700, #1A1A19", "Nadpis časti 38 px, 700", "Nadpis karty 24, 21 alebo 18 px, 700", "Úvodný text 18 a 17 px, 400, #3C3C3A", "Text 16 a 15 px, 400, #3C3C3A", "Drobný text 14 a 13 px, 400, #55554F", "Nadtitulok časti 14 px, 700, so žltou čiarkou vľavo"],
    colors: [["#F9B233", "hlavná žltooranžová: tlačidlá, podčiarknutie, ilustrácia"], ["#FFF4E3", "svetlá oranžová: ikony, pás o nákupe pod 50 000 €, vybraná voľba"], ["#1A1A19", "nadpisy, text tlačidiel"], ["#3C3C3A", "text"], ["#55554F", "drobný text, rám štítkov na tmavej"], ["#FFFFFF", "pozadie, karty"], ["#F6F5F2", "sivobéžové pozadie každej druhej časti"], ["#E6E3DC", "rámy kariet"], ["#CFCBC2", "rámy polí"], ["#2B2B29", "tmavá časť pre dodávateľov"], ["#353533", "karty na tmavej"], ["#1F1F1D", "päta"]],
    buttons: [
      { name: "Hlavné", text: "Vyžiadať ponuku", bg: "#F9B233", fg: "#1A1A19", radius: 12, h: 54, px: 28, size: 17, weight: 700, font: "Open Sans", spec: "#F9B233, text #1A1A19, 54 px, zaoblenie 12 px, 17 px/700 (v lište 40 px, 15 px)" },
      { name: "Vedľajšie", text: "Vyžiadať ponuku", bg: "#FFFFFF", fg: "#1A1A19", border: "1px solid #C9C5BC", radius: 12, h: 47, px: 22, size: 16, weight: 700, font: "Open Sans", spec: "bez výplne, rám 1 px #C9C5BC, 47 px, 16 px/700" },
      { name: "Na tmavej", text: "Všetky výzvy", bg: "#2B2B29", fg: "#FFFFFF", border: "1px solid #6B6B64", radius: 12, h: 47, px: 22, size: 16, weight: 700, font: "Open Sans", spec: "bez výplne, biely text, rám 1 px #6B6B64, 47 px" },
      { name: "Oblasť zákaziek", text: "Stavebníctvo", bg: "#2B2B29", fg: "#ECEAE5", border: "1px solid #55554F", radius: 999, h: 42, px: 15, size: 14, weight: 400, font: "Open Sans", spec: "okrúhly štítok, rám 1 px #55554F, 42 px, 14 px/400 (18×)" },
    ],
    radius: "12 px tlačidlá, 10 px polia, 14 px ikony a tmavé karty, 18 px biele karty, 20 px formulár, 28 px ilustrácia, okrúhle štítky",
    other: ["Pole formulára: 51 px, zaoblenie 10 px, rám 1 px #CFCBC2, popis nad poľom", "Voľba vo formulári: okrúhla, 45 px, vybraná má plochu #FFF4E3 a rám #F9B233", "Karty: biele, rám 1 px #E6E3DC, bez tieňa, vnútorný okraj 30 px", "Ikony: tenké čiary v štvorci 52 px #FFF4E3", "Kroky: čiara 2 px hore, číslo 01 až 03", "Žlté podčiarknutie slov „bez stresu“ a odkazov", "Plochá ilustrácia monitora v žltom ráme, jemný tieň"],
    parts: ["Lišta s logom, menu, Prihlásiť sa a Vyžiadať ponuku", "Úvod: nadpis, 2 odkazy, čísla, ilustrácia", "Softvér TENDERnet: 5 kariet a pás o nákupe pod 50 000 €", "Ako začať: 3 kroky a ukážka vyhodnotenia", "Pomoc so zákazkou a Obstarávanie za vás: 2 karty", "Pre dodávateľov (tmavá): 18 oblastí, 9 zákaziek", "Za TENDERnetom stojí eSYST: čísla a odkazy na systémy", "Vyžiadať ponuku: kontakt a formulár", "Tmavá päta s menu a logom HOUR"] },
  { key: "evisio", title: "eVISIO", url: "www.evisio.sk", what: "Verejná stránka s prihlásením. Systém za prihlásením tu nie je.", built: "Tailwind CSS (komponenty shadcn/ui)",
    font: "Systémové bezpätkové písmo (Tailwind ui-sans-serif: na Windows Segoe UI)",
    type: ["Hlavný nadpis 96 px, najtučnejšie 900, #020817", "Nadpis časti 48 px, 700, tmavý prechod", "Podnadpis 30 px, 600", "Nadpis karty 20 px, 700 alebo 18 px, 600; cena 24 px, 700, #435270", "Text 16 px, 400, #607085; úvod 20 px, 500", "Štítky 14 px, 500, #435270"],
    colors: [["#435270", "hlavná bridlicová: tlačidlá, ikony, ceny, zvýraznené slová"], ["#020817", "nadpisy"], ["#607085", "text"], ["#FFFFFF", "pozadie, karty"], ["#FCFCFD", "polia formulára, vedľajšie tlačidlá"], ["#F1F5F9", "štítky, plochy"], ["#E8EDF7", "rámy"], ["#D1DBF0", "deliaca čiara"]],
    buttons: [
      { name: "Hlavné", text: "Cenová ponuka", bg: "#435270", fg: "#FAFAFA", radius: 10, h: 40, px: 16, size: 14, weight: 500, font: "Arial", spec: "#435270, svetlý text, 40 px, zaoblenie 10 px, 14 px/500" },
      { name: "Veľké", text: "Objednať službu", bg: "#435270", fg: "#FAFAFA", radius: 10, h: 48, px: 16, size: 18, weight: 500, font: "Arial", spec: "#435270, 48 px, 18 px/500, na celú šírku karty" },
      { name: "Vedľajšie", text: "Požiadať o ponuku", bg: "#FCFCFD", fg: "#020817", border: "1px solid #E8EDF7", radius: 10, h: 44, px: 32, size: 18, weight: 500, font: "Arial", spec: "#FCFCFD, rám 1 px #E8EDF7, 44 px, 18 px/500 (Prihlásenie 40 px, 14 px)" },
    ],
    radius: "16 px karty, 12 px karty s tieňom a ikony, 10 px tlačidlá a polia, okrúhle štítky",
    other: ["Pole formulára: 40 px, zaoblenie 10 px, rám #E8EDF7, plocha #FCFCFD", "Ikony v tmavých štvorcoch #435270 s tieňom", "Okrúhle štítky nad nadpismi (Systém eVISIO, Hlavné funkcie, Výhody)", "Prihlasovací formulár priamo na titulke"],
    parts: ["Lišta s logom a 2 tlačidlami", "Úvod: štítok, nadpis, 2 tlačidlá, prihlásenie", "Komplexný systém správy: 4 karty", "Prečo si vybrať náš systém: 6 kariet", "Začnite ešte dnes: cena a 3 kroky", "O spoločnosti eSYST: kontakt", "Päta"] },
  { key: "traffex", title: "TRAFFEX", url: "www.traffex.sk", what: "Verejná stránka systému. Názov v karte prehliadača je „obec-traffic-view“.", built: "Tailwind CSS (komponenty shadcn/ui)",
    font: "Systémové bezpätkové písmo (Tailwind ui-sans-serif: na Windows Segoe UI)",
    type: ["Hlavný nadpis 72 px, 700, #020817 a prechod #2563EB → #9333EA", "Nadpis časti 36 px, 700, #111827", "Nadpis karty 20 px, 700; časť formulára 18 px, 600", "Text 20 px (úvod) a 16 px, 400, #4B5563", "Popisky polí 14 px, 500; drobný text 12 px, #64748B"],
    colors: [["#2563EB", "modrá: prechod, obrys tlačidla"], ["#9333EA", "fialová: prechod"], ["#3B82F6", "tlačidlo formulára, posuvník, suma"], ["#111827", "nadpisy, päta"], ["#4B5563", "text"], ["#64748B", "drobný text"], ["#9CA3AF", "text v päte"], ["#EFF6FF", "pozadie úvodu (prechod cez #EEF2FF do #FAF5FF)"], ["#E2E8F0", "rámy polí"], ["#FFFFFF", "pozadie"]],
    buttons: [
      { name: "Hlavné", text: "Získať ponuku", bg: "linear-gradient(to right, #2563EB, #9333EA)", fg: "#FFFFFF", radius: 6, h: 64, px: 32, size: 18, weight: 500, font: "Arial", spec: "prechod modrá → fialová, biely text, 64 px, zaoblenie 6 px, 18 px/500" },
      { name: "Vedľajšie", text: "Prihlásiť sa do systému", bg: "#FFFFFF", fg: "#020817", border: "2px solid #D1D5DB", radius: 6, h: 64, px: 32, size: 18, weight: 500, font: "Arial", spec: "biele, rám 2 px #D1D5DB, 64 px" },
      { name: "Obrys", text: "Prihlásiť", bg: "#FFFFFF", fg: "#2563EB", border: "1px solid #2563EB", radius: 6, h: 40, px: 16, size: 14, weight: 500, font: "Arial", spec: "biele, modrý text a rám 1 px #2563EB, 40 px, zaoblenie 6 px" },
      { name: "Formulár", text: "Odoslať žiadosť o cenovú ponuku", bg: "#3B82F6", fg: "#FFFFFF", radius: 12, h: 56, px: 16, size: 18, weight: 600, font: "Arial", spec: "#3B82F6, 56 px, zaoblenie 12 px, 18 px/600, na celú šírku formulára" },
    ],
    radius: "8 px karty a polia, 6 px tlačidlá (tlačidlo formulára 12 px), 16 px veľké plochy, okrúhle prvky",
    other: ["Pole formulára: 48 px, zaoblenie 8 px, rám 1 px #E2E8F0", "Karty funkcií: každá má inú farbu ikony a jemný farebný nádych (modrá, fialová, zelená, oranžová, červená, indigová)", "Logo: štít v štvorci s prechodom", "Hviezdičky hodnotenia „Dôveruje nám 200+ obcí“"],
    parts: ["Lišta s logom, menu a tlačidlom Prihlásiť", "Úvod: hodnotenie, nadpis s prechodom, 2 tlačidlá", "Všetko čo potrebujete na jednom mieste: 6 kariet", "Konfigurátor cenovej ponuky: formulár, posuvník, cena", "Tmavá päta"] },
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
// Width and height from the JPEG's frame header, so the whole-page screenshot keeps its proportions.
const jpegSize = (b: Buffer) => {
  for (let i = 2; i < b.length;) {
    const m = b[i + 1]; const len = b.readUInt16BE(i + 2);
    if (m >= 0xc0 && m <= 0xc3) return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) };
    i += 2 + len;
  }
  throw new Error("not a JPEG");
};
const section = (s: Site) => {
  const buf = readFileSync(`${imgDir}/${s.key}.jpg`);
  const { w, h } = jpegSize(buf);
  const img = buf.toString("base64");
  const whole = h > w * 0.7;
  return `<div layer-name="${esc(s.title)} – dnes" style={{ display: 'flex', flexDirection: 'column', gap: 20, padding: 48, backgroundColor: 'var(--color-canvas)' }}>
<div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
${p("fontSize: 28, fontWeight: 750, lineHeight: '34px'", `${s.title} – ako vyzerá dnes`)}
${p("fontSize: 15, lineHeight: '22px', color: 'var(--color-ink-muted)'", `${s.url}, odfotené ${s.shot ?? "15. 12. 2026"} v šírke 1 440 px, ${whole ? `celá stránka odhora po pätu (${Math.round(h * 1.5)} px)` : "len prvá obrazovka"}. ${s.what} Nič tu nie je prerobené, hodnoty vpravo sú namerané z celej stránky.`)}
</div>
<div style={{ display: 'flex', gap: 40, alignItems: 'flex-start' }}>
<img layer-name="Snímka ${esc(s.url)}" src="data:image/jpeg;base64,${img}" style={{ width: 960, height: ${Math.round(h * 960 / w)}, flexShrink: 0, borderRadius: 8, border: '1px solid var(--color-line-strong)' }} />
<div layer-name="Dizajnové prvky" style={{ display: 'flex', flexDirection: 'column', gap: 18, width: 344, flexShrink: 0 }}>
${p("fontSize: 20, fontWeight: 700", "Dizajnové prvky")}
${group("Postavené na", line(s.built))}
${group("Písmo", line(s.font))}
${group("Veľkosti písma", s.type.map(line).join(""))}
${group("Farby", s.colors.map(swatch).join(""))}
${group("Tlačidlá", `<div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>${s.buttons.map(btn).join("")}</div>`)}
${group("Zaoblenia", line(s.radius))}
${group("Ďalej", s.other.map(line).join(""))}
${s.parts.length ? group("Časti stránky odhora", s.parts.map((t, i) => line(`${i + 1}. ${t}`)).join("")) : ""}
</div></div>${s.app ? appPart(s, s.app) : ""}</div>`;
};
const shot = (file: string, caption: string) => {
  const buf = readFileSync(file); const { w, h } = jpegSize(buf);
  return `<div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
${p("fontSize: 15, fontWeight: 700, lineHeight: '20px'", caption)}
<img layer-name="${esc(caption)}" src="data:image/jpeg;base64,${buf.toString("base64")}" style={{ width: 960, height: ${Math.round(h * 960 / w)}, flexShrink: 0, borderRadius: 8, border: '1px solid var(--color-line-strong)' }} /></div>`;
};
const appPart = (s: Site, a: App) => `<div layer-name="${esc(s.title)} po prihlásení" style={{ display: 'flex', flexDirection: 'column', gap: 20, paddingTop: 40 }}>
<div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
${p("fontSize: 28, fontWeight: 750, lineHeight: '34px'", `${s.title} po prihlásení – demo firma`)}
${p("fontSize: 15, lineHeight: '22px', color: 'var(--color-ink-muted)'", `Odfotené 15. 12. 2026 v šírke 1 440 px. ${a.note} Hodnoty vpravo sú namerané zo všetkých šiestich obrazoviek.`)}
</div>
<div style={{ display: 'flex', gap: 40, alignItems: 'flex-start' }}>
<div style={{ display: 'flex', flexDirection: 'column', gap: 32, width: 960, flexShrink: 0 }}>${a.screens.map(([f, c]) => shot(`${imgDir}/../${a.dir}/${f}`, c)).join("")}</div>
<div layer-name="Dizajnové prvky po prihlásení" style={{ display: 'flex', flexDirection: 'column', gap: 18, width: 344, flexShrink: 0 }}>
${p("fontSize: 20, fontWeight: 700", "Dizajnové prvky")}
${group("Písmo", line(s.font))}
${group("Veľkosti písma", a.type.map(line).join(""))}
${group("Farby", a.colors.map(swatch).join(""))}
${group("Tlačidlá", `<div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>${a.buttons.map(btn).join("")}</div>`)}
${group("Zaoblenia", line(a.radius))}
${group("Ďalej", a.other.map(line).join(""))}
</div></div></div>`;
const chosen = keys.split(",").map((k) => S.find((s) => s.key === k)!);
const jsx = chosen.length === 1 ? section(chosen[0]) : `<div layer-name="Systémy – dnes" style={{ display: 'flex', flexDirection: 'column' }}>${chosen.map(section).join("")}</div>`;
writeFileSync(outFile, target ? JSON.stringify({ fileId: "01M9W719RYY45K5ZNVAZDX757S", targetNodeId: target, mode: mode ?? "replace", jsx }) : jsx);
console.log(outFile, (jsx.length / 1024).toFixed(0), "kB");
