---
name: zaznam
description: The record of how Karchi works on x270 (every focused window and title, workspaces, and a WebP screenshot whenever the screen changes, OCR-searchable on asus), with the `zaznam` command on every machine. Use before doing a piece of his work the way he does it, when he asks what he did, when or where he saw something on screen, how long something took him, or how to make his work faster, and when he wants recording turned on or off, paused, resumed or checked. Off by default, only Karchi turns it on.
---

# Záznam práce

Karchi chce, aby agent raz vedel robiť jeho robotu tak ako on (Karchi, 2026-12-16: „asi všetko“, celý workflow
vrátane eSYST, Teams a chatov). Skydive od OpenAI ani iný computer-use model pamäť nemá, pozerá len živú
obrazovku; tento záznam je tá pamäť a číta ju agent cez `zaznam`.

**Je vypnutý, kým ho Karchi nezapne** (Karchi, 2026-12-17: zatiaľ ho nechce používať, lebo na Linuxe nie je nástroj
ako Skydive, ktorý by ho využil). Sám ho nezapínaj; keď sú dáta prázdne, povedz mu, že ho zapne `zaznam zapni`.

## Zapnúť a vypnúť

- `zaznam zapni` z ktoréhokoľvek stroja: nahrávanie na x270 a OCR na asuse, hneď aj po každom reštarte.
- `zaznam vypni`: oboje vypne aj natrvalo, dáta ostanú. Zmažeš ich `rm -rf ~/.local/share/zaznam` (x270)
  a `rm -rf ~/zaznam` (asus).
- `zaznam stav`: či je zapnuté a nahráva.

## Čo sa nahráva

- `zaznam.service` na x270 (`zaznam nahravaj`): udalosti Hyprlandu zo socketu (zaostrené okno a jeho titulok,
  plochy, otvorené a zatvorené okná, fullscreen) do `~/.local/share/zaznam/<deň>/udalosti.jsonl`; rovnaká udalosť
  najviac raz za 10 s (Weft prepína titulok niekoľkokrát za sekundu) a titulok jedného okna najviac raz za 5 s. Snímka celej obrazovky (`dms screenshot`,
  WebP 1366 × 768, 35–90 KB) do `<deň>/snimky/HHMMSS-mmm.webp` pri zmene okna, plochy či titulku a každých 15 s,
  keď sa obrazovka zmenila; rovnaká obrazovka sa neukladá. Pri vypnutom displeji nič.
- Nenahráva sa: obrazovka, kým je na nej kdekoľvek okno hesiel (KeePass, Bitwarden, 1Password, pinentry) alebo
  súkromné okno prehliadača, ktoré to má v titulku (Firefox); ich titulok je `(súkromné)`. Inkognito okno Heliumu to
  v titulku nemá a nahrá sa, preto pred ním `zaznam pauza`. Dialóg hesla DMS (polkit) sa nefotí, keď ho Hyprland
  hlási ako okno Quickshellu „Authentication“; inak sa nahrá, heslo je v ňom bodkami. Žiadne klávesy ani klikanie.
- Pod 30 GB voľného miesta na x270 zmiznú snímky najstarších dní (udalosti ostanú), pod 10 GB sa nefotí.
- `zaznam-index.timer` na asuse každú hodinu, keď je x270 hore (`zaznam index`): udalosti a OCR nových snímok
  (Tesseract, slovenčina a angličtina, polovica jadier, nice 19) do `~/zaznam/zaznam.sqlite` (FTS5, bez
  diakritiky). Obrázky ostávajú len na x270, asus drží text.

Cena (merané 2026-12-16): snímka asi 0,2 s CPU na x270, za 8 h práce asi 2 000 snímok, 100 až 150 MB na x270
a pár MB udalostí; OCR asi 1 s na snímku na asuse.

## Príkazy

Fungujú z každého stroja (cez ssh na x270, resp. asus).

- `zaznam stav`: či nahráva, dnešné snímky a MB, voľné miesto na x270.
- `zaznam pauza [minúty]` / `zaznam pokracuj`: Karchi chce chvíľu bez záznamu; bez minút až do `pokracuj`.
  Pauza je v udalostiach, aby agent vedel, že vtedy chýbajú dáta.
- `zaznam hladaj <slová>`: snímky, na ktorých boli slová (text, appka, titulok), najnovšie prvé, s cestou na x270.
  Obrázok si agent pozrie cez `scp x270:<cesta> .` a Read.
- `zaznam den [YYYY-MM-DD]`: čas po appkách a oknách za deň (interval do ďalšej zmeny okna, najviac 5 min).
- SQL priamo na asuse: `sqlite3 ~/zaznam/zaznam.sqlite`, tabuľky `udalosti(den, t, e, d)` a `snimky(cesta, t,
  trieda, titul, text)`; `t` je čas v ms.

## Ako to agent použije

- Pred úlohou, ktorú Karchi robieva sám (výkaz, OMEGA, mail, SPOTREX), nájdi `zaznam hladaj`, ako to robil
  naposledy, a pozri si tie snímky po poradí.
- Na „zefektívni mi prácu“ prejdi `zaznam den` za týždeň: čo zaberá čas, ktoré prepínanie sa opakuje, čo sa dá
  zautomatizovať (skill, skratka, služba), a navrhni to podľa „Systémy, nie odpovede“ v AGENTS.md.
- Záznam obsahuje správy a maily iných ľudí a dáta eSYST. Nikam ho neposielaj (žiadna externá služba, PR, issue
  ani artefakt); citát z neho len Karchimu v jeho vlákne.
