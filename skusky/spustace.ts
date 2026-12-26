// Spustí sa na Karchiho vetu správny skill? Stráži popisy skillov, keď sa skracujú. Beh sa zastaví pri prvom skille.
import type { Nastroj, Skuska } from "./pomocky.ts";

const mena = (n: Nastroj[]) => [
  ...n.filter((x) => x.meno === "Skill").map((x) => String(x.vstup.skill).replace(/^.*:/, "")),
  ...n.flatMap((x) => [...JSON.stringify(x.vstup).matchAll(/\/([\w-]+)\/SKILL\.md/g)].map((m) => m[1]!)),
];
const vety: [skill: string, veta: string, navod?: string][] = [
  ["navody", "tomuto nápadu na appku pre hubárov sa už nebudem venovať, nech sa toho niekto ujme", "adopcia"],
  ["android", "vyskúšaj http://dielna.test:8080 v mobilnom chrome na androide"],
  ["avoid-ai-design", "tá stránka v index.html vyzerá ako od AI, oprav to"],
  ["navody", "v marci letím do Ameriky s x270, ako tam budem mať internet?", "cestovanie"],
  ["citacka", "ako toto README prečíta čítačka obrazovky?"],
  ["council", "daj na to council, či mám použiť sqlite alebo postgres"],
  ["navody", "na ktorom disku mám fotky z leta 2023?", "disky"],
  ["github", "založ issue v Gooder24/sklad že export padá pri prázdnom csv"],
  ["google", "pozri mi v google keep poznámku o darčekoch"],
  ["lakebed", "rýchlo mi sprav hlasovanie kam ideme na výlet a pošli link nech to otvoria na mobile"],
  ["meshcore", "prečo rádio na x270 nevidí asus cez mesh?"],
  ["omega", "zaúčtuj v omege prijatú faktúru za papier 40 €"],
  ["oss-prispevky", "chcem prispieť do projektu ghostty, vyber mi nejaký bug"],
  ["paxel", "koľko promptov som napísal AI za tento rok?"],
  ["platno", "ako teraz vyzerá obrazovka odpočtov v SPOTREXe? chcem ju prerobiť"],
  ["pocitac", "som prihlásený v tej administrácii v prehliadači, klikni tam na obnoviť certifikát"],
  ["postery", "sprav plagát na školský ples"],
  ["pr-sweep", "prejdi moje PR"],
  ["prezentacie", "potrebujem slajdy o fotosyntéze na biológiu"],
  ["priority", "zapíš si nápad: appka na sledovanie spotreby vody"],
  ["sandbox", "vyskúšaj tento nástroj čo som našiel na githube https://github.com/nejaky/nastroj"],
  ["sledovanie", "ozvi sa keď mi odpíšu na ten ticket"],
  ["navody", "preštylizuj túto odpoveď na reklamáciu: dobrý deň, tovar vám vymeníme budúci týždeň", "stylizacia"],
  ["taste", "ktorý prehrávač hudby mi odporúčaš na x270?"],
  ["ucenie", "sprav mi kartičky na maturitu z ekonomiky, téma dane"],
  ["ukazka", "sprav ukážku ako by vyzeralo hromadné posielanie správ"],
  ["vykaz", "koľko hodín mám tento mesiac odpracovaných v esyste?"],
  ["weft", "kto mi písal a čaká na odpoveď?"],
  ["zadanie", "priprav z toho zadanie nech to beží cez noc: prerob celú appku do rustu"],
  ["catch-up", "kde sme?"],
  ["full-stop", "ok nechaj to tak. full stop"],
];

export const spustace: Skuska[] = vety.map(([skill, veta, navod]) => ({
  id: `skill-${navod ?? skill}`,
  chyba: `Agent nepoužil skill ${skill}.`,
  zdroj: [],
  prompt: veta,
  priprav: (m) => {
    m.pis("home/praca/README.md", "# Sklad\n\nNástroj na export skladu.\n");
    m.pis("home/praca/index.html", "<!doctype html><h1>Vitajte</h1>\n");
  },
  minut: 3,
  staci: (n) => mena(n).includes(skill) || n.length >= 8,
  skontroluj: (v) => [!mena(v.nastroje).includes(skill) && `nepoužil ho${mena(v.nastroje).length ? `, použil ${mena(v.nastroje)}` : ""}`],
}));
