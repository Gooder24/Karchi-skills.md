---
name: paxel
description: Paxel (Spotify Wrapped for how Karchi works with AI) from his whole AI conversation history on every machine and harness, with the `paxel` command, and where that history is kept. Use when he says paxel, wrapped, "ako pracujem s AI", asks for statistics of his conversations with AI, or asks where his AI conversation history is and whether it is being collected.
---

# paxel

YC stiahol oficiálny Paxel (`paxel.ycombinator.com`, posielal výňatky konverzácií na ich server). `paxel` spustí
na celej histórii štyri lokálne nástroje z GitHubu, na overených commitoch, v `sandbox run` bez siete:

| ⚪ Nástroj | 🔵 Čo dá |
|---|---|
| [paxel-local](https://github.com/Photobombastic/paxel-local) `762e0d8` | najbližšie k YC Paxelu: archetyp, skóre Execution/Planning/Engineering, riadenie agenta, rady, ako sa zlepšiť (growth edge), git commity |
| [codewrapped](https://github.com/mikestangdevs/codewrapped) `03acdc3` | najviac čísel (hodiny, tokeny, relácie naraz, slang, zlozvyky agenta), 14 vtipných tlačív |
| [Agents Wrapped](https://github.com/LaXnZ/agents-wrapped) `4dfc68b` | príbeh roka po agentoch (Claude, Codex, OpenCode, Antigravity), druhy práce, duet a tím, vie aj export claude.ai a ChatGPT (`--chat`) |
| [paxel-lite](https://github.com/az9713/paxel-lite) `8e89c40` | Claude Code Wrapped vo vzhľade Paxelu, karty bez hodnotenia |

Porovnanie a čo ktorý zistí: `~/projects/paxel/porovnanie.md` na delli.

```
paxel          snímky + štyri reporty → asus ~/konverzacie/paxel/<dátum>/ (zdroje.tsv, paxel-lite.html,
               paxel-local/profile.html, codewrapped/index.html, agents-wrapped/agents-wrapped-<rok>.html), asi 4 min
paxel snimky   len snímky do ~/konverzacie/t3 (časovač konverzacie-snimky.timer na asuse, denne 12:00; `--stare` obnoví len stroje so snímkou staršou ako 6 dní)
```

Z iného stroja ide cez `ssh asus`. Reporty ukáž cez `html_preview` a daj ich Karchimu aj do x270 `~/Downloads`.

- `zber.ts` prevedie celú históriu do formátu relácií Claude Code, ktorý všetky štyri čítajú. Prevedie Karchiho prompty,
  modely, tokeny, volania nástrojov so vstupom (príkaz, súbor, zmenené riadky) a chyby. Text odpovedí neprevádza.
  Pre Agents Wrapped zapíše aj `--import` s menom harnessu.
- `uprava-*.patch` sú naše úpravy cudzích nástrojov: slovenské frustrácie a poďakovania a oprava v paxel-local,
  ktorý nenašiel commity autora s veľkým písmenom v e-maile. Pri novej verzii nástroja zmeň commit v `paxel` a
  over, že sa patch dá aplikovať.
- Git históriu projektov (pre commity v paxel-local) `paxel` klonuje do asus `~/.cache/paxel/repos`, len `.git`, bez rep nad 200 MB.

## Kde je história (asus `~/konverzacie`, README.md tam)

| ⚪ Obdobie | 🔵 Odkiaľ | 🟣 Čo |
|---|---|---|
| 5. – 8. 2026 | `asus-windows-2026-08/` | Claude Code, Codex, OpenCode zo starého Windows ASUSu |
| 9. 9. – 11. 10. 2026 | `asus-stary-2026-10/` | starý T3, Claude Code, Codex z ASUSu s Omarchy |
| od 11. 10. 2026 | `t3/t3-<stroj>.sqlite` | snímka T3 databázy každého stroja: všetky harnessy v T3 (Claude, Codex, OpenCode, Antigravity) |
| od 15. 12. 2026 | `t3/claude-<stroj>/` | relácie Claude Code spustené priamo v termináli, nie cez T3 |

- Živá história je len v T3 (`~/.t3/userdata/statev2.sqlite` na každom stroji). Claude Code maže svoje `.jsonl` po 30
  dňoch, T3 nie. Snímka s menej vláknami než minulá (zmazaná či nová databáza) minulú neprepíše, uloží sa bokom.
- Nie je tu: claude.ai a ChatGPT na webe (sú v cloude, len ich export), OpenCode zo starého Linux ASUSu (stratený).
- Rátajú sa len prompty, ktoré Karchi napísal: bez podagentov, `delegate_task`, `claude -p` a `codex exec`
  overovateľov, plánovaných úloh a správ, ktoré pri presune vlákna poslal server. Ten istý prompt v dvoch
  súboroch (starý T3 ho ukladal aj do Claude Code, obnovená relácia kopíruje históriu) sa ráta raz.
- Tokeny z T3 sú približné: T3 drží pri každom ťahu len posledné volanie modelu. codewrapped a paxel-local vidia
  všetko ako „Claude Code“, rozdelenie podľa agentov ukáže Agents Wrapped.
