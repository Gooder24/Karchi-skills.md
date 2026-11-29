---
name: vykaz
description: Karchi's paid-work log for eSYST (duálne štúdium, plat), ~/Work/dual/1.plat/<mesiac>.xlsx on x270, filled by itself from his eSYST threads in T3 on every machine and from the time Outlook, Teams or an eSYST thread is the focused window on x270, with the `vykaz` command. Use when he asks about his hours or the výkaz/plat file, what he did for eSYST on a day, a row in it that is wrong, or a new month's file. The Tuesday school practice is the separate `dochadzka` tool on x270.
---

# Výkaz práce pre eSYST

Súbor: x270 `~/Work/dual/1.plat/<mesiac>.xlsx` (`november.xlsx`, `december.xlsx`, `januar.xlsx` …; september a
október vyplnil ručne). Riadok je jedno sedenie: A popis, B `D.M.RRRR H:MM-H:MM`, C `H.MM h` (hodiny.minúty,
`1.30 h` = hodina a pol); riadok `H.MM h | spolu` je súčet všetkých riadkov. Jeho ručné riadky a poznámky
(stĺpce D–F) ostávajú, nové riadky sa vložia podľa dátumu a súčet sa prepočíta.

## Ako sa plní

- `okna.py` (`vykaz-okna.service` na x270): udalosti Hyprlandu, žiadne pollovanie. Do
  `~/.local/share/vykaz/okna/<deň>.tsv` zapíše čas a titul, keď je aktívne okno Outlook, Teams, Weft s konverzáciou s Martinom Štepánkom (`LUDIA`), vlákno T3 (každé,
  aj jeho vlastné, aby sa dalo odrátať) alebo dokument z `~/Work/projekty`, a „-“, keď prejde inam. Iné tituly
  neukladá.
- `t3-esyst.py`: jeho vlastné správy (nie agentov) v eSYST vláknach T3 na stroji, iba čítanie projekčných
  tabuliek `statev2.sqlite` (nikdy `auth_*` ani secrets). eSYST = projekty SPOTREX, Obhajoba práce, eSYST…,
  Hurbanova, alebo vlákno či správa, ktorá spomína eSYST, SPOTREX, CRS 40, EUCF, Gondžára, firemné….
- `vykaz.py` (`vykaz.timer` na x270, 12:00 a 20:00, po prebudení dobehne, medzi 23:00 a 7:00 nič nerobí):
  za každý dokončený deň od 1. 11. 2026, ktorý ešte nie je v `~/.local/share/vykaz/zapisane.json`, zoberie
  správy zo všetkých strojov (x270 lokálne, asus, dell, e540 cez ssh) a okná. Ráta čas, keď bol vo vlákne
  (čítanie odpovede, rozmýšľanie, písanie pred správou, najviac 10 min; kým pracuje agent, nie), zaostrené okno
  najviac 20 min, vlastné vlákno uprostred sedenia odráta (B od-do, C čistý čas), všetko na pol minúty, sedenie kratšie než pol minúty vypadne (presne v `predpoklady.md`). Deň zapísaný starším pravidlom
  (`PRAVIDLA` vo `vykaz.py`) prepočíta sám a nahradí len svoje nezmenené riadky. Vynechá čas utorkovej praxe (`~/Work/dual/dochadzka/zaznamy/<deň>.json`) a čas, ktorý už v súbore
  je. Popis sedenia napíše Haiku (`claude -p`); sedenie, ktoré nie je práca pre eSYST, vynechá. Čo sa ráta,
  komu súbor ide a ďalšie predpoklady sú v `predpoklady.md` (oprav tam). Bez siete alebo asusu nezapíše nič a
  skúsi to nabudúce; spiaci dell či e540 deň pozdrží, po dvoch dňoch sa zapíše bez neho.
- Pred každou zmenou je záloha v `~/.local/share/vykaz/zalohy/<mesiac>-<čas>.xlsx`. Súbor otvorený v
  OnlyOffice/LibreOffice (zámok `.~lock.…#`) nechá na ďalší beh.

## Príkazy (na x270; inde ten istý príkaz ide cez `ssh x270`)

```
vykaz                 zapíše dokončené dni, ktoré ešte nie sú zapísané (to robí timer)
vykaz ukaz DÁTUM      čo by za deň zapísal teraz, nič nemení
vykaz zapis DÁTUM     deň znova: pridá len sedenia, ktoré v súbore ešte nie sú
vykaz znova DÁTUM     deň nanovo: svoje nezmenené riadky nahradí novým výpočtom, jeho riadky ostanú
vykaz vrat [MESIAC]   vráti súbor do stavu pred posledným zápisom
vykaz stav            zapísané dni, zálohy, dnešné okná a stav jednotiek
vykaz export [RRRR-MM] súbor pre ekonomiku zo súboru mesiaca (robí to aj po každom zápise)
vykaz vymazane [RRRR-MM] [vrat]  čo v súbore pre ekonomiku vymazal (ostane vynechané aj v ďalších
                      verziách); vrat to zaráta znova
vykaz poslat          posledný deň mesiaca (timer) o 20:00 mail na ekonomika@esyst.sk
                      (predmet „Karol Ľupták“, bez textu, súbor pre ekonomiku) cez Weft z
                      administrativa@esyst.sk; POSLAT_Z = None vo vykaz.py posielanie vypne
```

Upozornenie príde len, keď má Karchi niečo spraviť: poslať súbor sám (posielanie vypnuté), chyba pri
posielaní, Claude na x270 neprihlásený. Zápisy do súboru a odoslanie sú tiché, vidno ich v `journalctl --user -u
vykaz` (Karchi 28. 11.: upozorňovať má len dochádzka v utorok).

## Súbor pre ekonomiku

Andrea Hanková dostane jeden súbor, `Karol Ľupták – <mesiac> <rok>.xlsx`, ktorý `vykaz export` vyrobí zo súboru
mesiaca vedľa neho (prepíše sa pri každom zápise, preto sa opravuje súbor mesiaca, nie tento). Časy sú v Exceli
časové hodnoty vo formáte „1 h 5 min 30 s“ (Karchi 28. 11.) a súčty vzorce, takže riadok, ktorý v ňom vymaže, sa
hneď odráta (29. 11.). Vymazaný riadok výkaz pri ďalšom vyrobení prečíta (súbor nesie zoznam svojich riadkov
v skrytom hárku „kľúče“, kľúč riadku je v skrytom stĺpci), zapíše do `~/.local/share/vykaz/vymazane.json` a už ho
nezaráta; `vykaz vymazane` ich vypíše, `vykaz vymazane RRRR-MM vrat` ich zaráta znova.

- Hárok „Podľa vlákien“: naľavo vlákno ako karta v T3 (projekt, názov, stroj) alebo okno; všetky chaty Teams sú
  jedna karta a celý Outlook jedna (názov chatu stojí pri jeho časoch). Pri karte dni, Od – do (presne kedy bol
  čas toho vlákna, aby ho účtovníčka mohla uznať; 29. 11.), kedy doň písal a kedy ho mal otvorené, čas a riadky
  výkazu, na konci bloku „Spolu“. Čas riadku sa delí po sekundách: okno, ktoré malo
  fokus, inak správa, ku ktorej smeroval (`rozdel`); okno otvorené v riadku menej ako 30 s nie je podklad (jeho
  sekundy idú, ako keby tam nebolo); kus kratší ako 30 s sa nezaráta sám, pridá sa k hlavnej veci riadku. Navrchu sivé bloky „Nezarátané“ (riadok bez podkladu, podklad z počítača, ktorý spal, jeho riadok bez
  času alebo popisu), potom jeho vlastné riadky oranžovo (aj riadok výkazu, ktorému zmenil čas alebo pripísal
  poznámku), potom modré, čo započítal výkaz. Na konci „Nezarátané“ a „Spolu (zarátané)“; ich súčet sedí so
  „spolu“ v súbore mesiaca. Stroj vlákna, ktoré mal len otvorené, sa zistí raz a pamätá v
  `~/.local/share/vykaz/stroje.json`.
- Hárok „Podľa riadkov“: každý riadok so zarátaným časom, typom práce, popisom a z čoho je: jeho správy vo
  firemných vláknach T3 (vlákno a časy, bez textu) a firemné okná (druh, ako dlho, kedy); „zapísal Karol ručne“
  pri jeho vlastných riadkoch; nezarátané riadky prvé a sivé. Podklad dňa je v
  `~/.local/share/vykaz/podklady/<deň>.json`; pred odoslaním sa znova opýta strojov, ktoré predtým spali.
- Typ riadku si pamätá `~/.local/share/vykaz/typy.json` (kľúč „čas popis“); zlé zaradenie sa opraví tam.

Riadok, ktorý nesedí, Karchi jednoducho zmaže alebo prepíše v súbore. Zmazaný riadok si výkaz pamätá
(`zmazane` v `zapisane.json`, aj po `vykaz vrat`) a jeho čas ani správy už nenavrhne, ani pri prepočítaní; riadok
s prepísaným textom, trvaním alebo poznámkou v D–F je jeho a ostane (zmenený čas platí ako zmazanie a nový riadok). Celý deň nanovo: `vykaz znova DÁTUM`.

Inštaluje to `install.sh` (len na x270, `uname -n` = `karchi`): venv s openpyxl v
`~/.local/share/vykaz/venv`, jednotky v `~/.config/systemd/user`, `~/.local/bin/vykaz` na každom stroji.
