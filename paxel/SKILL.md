---
name: paxel
description: Paxel (Spotify Wrapped for how Karchi works with AI) from his whole AI conversation history on every machine and harness, with the `paxel` command, and where that history is kept. Use when he says paxel, wrapped, "ako pracujem s AI", asks for statistics of his conversations with AI, or asks where his AI conversation history is and whether it is being collected.
---

# paxel

YC stiahol oficiálny Paxel (`paxel.ycombinator.com`, posielal výňatky na ich server). `paxel` spúšťa jeho čistú
lokálnu kópiu [az9713/paxel-lite](https://github.com/az9713/paxel-lite) bez úprav, na overenom commite `8e89c40`,
v `sandbox run` (cudzí kód). paxel-lite číta len relácie Claude Code, preto `zber.ts` najprv prevedie celú
históriu do ich formátu: Karchiho prompty, model, mená nástrojov a podagentov; text odpovedí nie.

```
paxel          snímky + report → asus ~/konverzacie/paxel/paxel-<dátum>.html a zdroje-<dátum>.tsv (asi 3 min)
paxel snimky   len snímky do ~/konverzacie/t3 (časovač konverzacie-snimky.timer na asuse, nedeľa 12:00)
```

Z iného stroja ide cez `ssh asus`. Report ukáž cez `html_preview` a daj ho Karchimu aj do x270 `~/Downloads`.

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
- Tokeny z T3 sú približné (T3 drží posledný stav ťahu); karta „crash-out“ hľadá len anglické nadávky.
