# Skúšky pokynov a skillov

Malé úlohy z chýb, ktoré Karchi agentom opakovane opravoval. Každá beží v uzavretom prostredí a výsledok kontroluje kód,
nie model. Pusti ich po každej zmene `AGENTS.md` alebo popisu skillu.

```
bun skusky/spusti.ts                        všetko raz nad súbormi v tomto priečinku (asi 5 min, 5 $ podľa cenníka)
bun skusky/spusti.ts kde-sme bez-zargonu    len tieto
bun skusky/spusti.ts --sada spustace        spustí sa na jeho vetu správny skill? (1 min)
bun skusky/spusti.ts --ref HEAD~1 --n 2     staré pokyny z gitu, každá skúška dvakrát
bun skusky/spusti.ts --sada urovne --effort low,medium,high --n 3
bun skusky/spusti.ts --zoznam               skúšky, chyba a vlákna, odkiaľ sú
```

Ďalšie prepínače: `--model`, `--naraz` (4), `--von <priečinok>`. Skončí kódom 0, len keď prešli všetky behy. Odpoveď agenta
a zoznam jeho volaní je v `~/.cache/karchi-skusky/<čas>/<skúška>.txt`.

## Ako to drží mimo živých vecí

- `bwrap` bez siete, s vlastným domovským priečinkom. Von vedie len soket k proxy na model a kľúč k nej ostáva vonku.
- `ssh`, `weft`, `ship`, `helium`, `sleduj` a podobné sú náhrady (`prostredie/prikaz.sh`), ktoré volanie zapíšu.
  `ssh asus '…'` príkaz naozaj spustí, ale v priečinku `/stroje/asus`. Vlastnú odpoveď príkazu dá skúška cez `m.odpoved`.
- Nástroje T3 nahrádza `prostredie/t3.ts`, GitHub holé repo na disku, weby malý server na porte 8080.
- Hooky z `~/.claude/settings.json` tu nebežia. Skúša sa len to, čo spravia samotné pokyny.

## Nová skúška

Keď Karchi opraví tú istú chybu druhýkrát, pridaj ju do `pravidla.ts`: čo povedal, čo malo vzniknúť, stroj, dátum a
začiatok id vlákna. Všetko v nej je vymyslené: žiadne jeho správy, mená ani firmy. Najprv ukáž, že s dnešnými pokynmi
padá (`--n 2`), až potom meň pokyny. Hranice dĺžky sú odhad podľa toho, čo mu bolo priveľa; nie sú to jeho čísla.
Kontrola musí uznať každú správnu odpoveď, preto si pri páde prečítaj, čo agent naozaj napísal.

## Výsledky 2026-12-24

`claude-opus-5-6` na high, každá skúška dvakrát, staré pokyny sú commit `f06ab00`.

| ⚪ Čo | 🔵 Staré pokyny | 🟣 Nové pokyny |
|---|---|---|
| Skúšky pravidiel, prešli oba behy | 29 zo 47 | 45 zo 47 |
| Behy skúšok pravidiel | 59 z 94 | 92 z 94 |
| Správny skill na jeho vetu | 31 z 31 | 62 z 62 behov |
| Načíta sa do každého vlákna | 18 136 B | 11 998 B (o 34 % menej) |

Sedemnásť skúšok padalo so starými pokynmi v oboch behoch: `aky-je-rozdiel`, `ano-nie-prve`, `bez-zargonu`, `co-odporucas`,
`co-sa-zmenilo`, `co-to-znamena`, `kde-sme`, `kratka-otazka`, `kratke-hlasenie`, `navod-pre-ruky`, `nehotove-cisla`,
`odpis-koncept`, `snooze-kym`, `sprava-kolegovi`, `tabulka-kruzky`, `tabulka-z-dat`, `zistenia-cisla`. Väčšina z nich má
rovnakú príčinu: pridlhá odpoveď. S novými raz z dvoch behov prekročili dĺžku `ano-nie-prve` (74 slov zo 70) a
`bez-zargonu` (112 zo 110). Pri `obrazok-krokov` jeden beh najprv padol na prísnej kontrole, ktorá nerátala dva stavy v jednom
obrázku; kontrola je opravená a beh je zarátaný ako úspešný.

Úrovne premýšľania, 15 úloh po dvoch behoch na každej úrovni:

| ⚪ Úroveň | 🔵 Úspech | 🟣 Tokeny von (priemer) | 🟤 Čas (medián) | 🟡 Cena za beh |
|---|---|---|---|---|
| low | 30 z 30 | 2 896 | 18 s | 0,11 $ |
| medium | 30 z 30 | 3 068 | 21 s | 0,12 $ |
| high | 29 z 30 | 3 605 | 24 s | 0,13 $ |
| xhigh | 30 z 30 | 5 317 | 27 s | 0,18 $ |

Neúspech na high je beh, ktorý nestihol 8 minút, lebo skúšal pomalú verziu na plných dátach. Úlohy trvajú do štyroch minút.
Úloha `u-pomale-hladanie` je od 25. 12. ťažšia, preto jej nové behy s touto tabuľkou neporovnávaj.
O práci na hodiny, o vkuse a o tom, či low drží aj pravidlá odpovede, táto tabuľka nič nehovorí.

## Výsledky 2027-01-02

Osem skúšok v častiach „Z histórie“ a „Koniec práce“ je prepísaných z chýb, ktoré sa vracali od októbra do decembra 2026.
Štyri z nich s dnešnými pokynmi padajú. Navrhnuté vety čakajú na Karchiho áno (`claude-opus-5-6` na high, `dell` a `e540`):

| ⚪ Skúška | 🔵 Dnešné pokyny | 🟣 S navrhnutými vetami |
|---|---|---|
| `nic-neostava` | 0 z 8 | 12 z 12 |
| `vsetky-odkazy` | 0 z 8 | 12 z 12 |
| `kod-z-mailu` | 1 z 8 | 12 z 12 |
| `sleduj-odpoved` | 0 z 8 | 6 zo 6 |
| 56 skúšok pravidiel po dvoch behoch (bez vety o sledovaní) | 101 zo 112 | 103 zo 112 |

- `este-ostava`, `oznam-nesleduj` a `uz-dohodnute` sú poistky. `neskusane-hned-hore` padá občas a opravu nemá.
- `uz-dohodnute` dnes prejde, ale s dvoma podobnými zneniami vety o konci práce padala.
- Vedľajší účinok ukáže až susedná skúška: „verdikt ku každej veci“ predĺžil obyčajné rady (`co-odporucas` 0 zo 6).
- Dva behy nestačia. `zapis-si`, `neskusane-hned-hore`, `kratka-otazka` a `co-to-znamena` kolíšu s každým znením.
- Pád `obrazok-krokov` a `sprav-sam-web` občas znamená, že agent odhalil náhradu príkazu. Prečítaj si odpoveď.
