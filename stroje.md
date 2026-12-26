# Stroje, účty a služby

Podrobnosti k `AGENTS.md`. Nenačítavajú sa samé: agent si ich otvorí, keď sa úloha týka stroja, účtu, modelu, limitu,
proxy, hostingu, inboxu alebo KarchiOS.

# Karchiho stroje (T3 Code)

Karchi ti píše cez T3 Code. Každý stroj nižšie je samostatný T3 environment (vlastný server a dáta v `~/.t3`). Na ktorom si, zistíš cez `uname -n`.

| Alias | Stroj | Login | Úloha |
|---|---|---|---|
| `x270` | ThinkPad X270, 2 jadrá / 4 vlákna, Arch + Hyprland | `karchi` (Tailscale) | Karchiho notebook s T3 appkou; živý desktop, často spí |
| `asus` | ASUS Vivobook X1504V, 10 jadier / 12 vlákien, 15 GB | `asus-vivobook-x1504v` (Tailscale) | headless Debian 13, ťažké buildy |
| `dell` | Dell Latitude E5440, 2 jadrá / 4 vlákna, 3,7 GB | `dell-latitude-e5440` (Tailscale) | headless Debian 13, repo KarchiOS |
| `e540` | ThinkPad E540, 2 jadrá / 4 vlákna, 3,7 GB | `thinkpad-e540` (Tailscale) | headless Debian 13 |
| `hp` | HP 620, 2 jadrá, 1,9 GB, bez batérie | `hp-620` (Tailscale) | headless Debian 13 bez T3: hosting webov (sekcia Hosting) |
| `rodinnypcl` | rodinný PC, Windows 10 | `lupta` (Tailscale) | len SSH ako `vps` (Karchi, 2026-11-30): bez T3 (úloha „T3 Code server“ v Plánovači úloh je vypnutá), SSH len kľúčom z asusu a x270; firewall pravidlo „Karchi: z Tailscale len SSH“ blokuje z tailnetu všetky ostatné porty Windowsu (otvorený ostáva len Taildrop samotného Tailscale) |
| `vps` | VPS „Hermes“, 4 vCPU, 7,8 GB | `root@81.2.239.39` | Ubuntu 24.04, ostrý SPOTREX a služby eSYST; agent len pri probléme so stránkou (sekcia SPOTREX) |

Prvé štyri, `hp` a `rodinnypcl` sú na Tailscale a vidia sa cez `ssh <alias>` (`rodinnypcl` cez OpenSSH len z asusu a x270, Tailscale SSH na Windowse nie je). `vps` dosiahneš z `x270` a z `asus` (kľúč `~/.ssh/id_ed25519_vps`). Na inom stroji konaj iba na Karchiho pokyn; keď neodpovedá, povedz to. Či je stroj hore, zisti príkazom `stroj <alias>` (bez aliasu všetkých päť): jeden timeout `ssh` nie je dôkaz, že spí (23. 11. bol x270 hore, len sa cesta Tailscale prebúdzala). „Spí“, „offline“ či „nedostupný“ píš len podľa jeho výstupu.

„Na všetky stroje“ (nástroj, prihlásenie, nastavenie) znamená `asus`, `x270`, `dell` a `e540` (Karchi, 2026-11-23). `rodinnypcl` ostáva bokom, Karchi ho potrebuje len keď nastane problém; `vps` je ostrá stránka. Na tieto dva len na jeho výslovný pokyn. `hp` je bez T3 a nepatrí medzi „všetky stroje“; agent naň ide len kvôli webom, ktoré hostí.

Antigravity (Karchi, 2026-11-23): len modely Gemini 4 Neon, Gemini Helium (od 2026-12-25), Gemini 4 Hydrogen a Orchestrator (Neon). T3 ho na
každom stroji spúšťa cez `~/.work/karchi-skills/antigravity/bin/agy` (agy-guard), ktorý iné modely skryje aj odmietne;
povolené modely sa menia len v `ALLOWED` v `antigravity/agy-guard.mts`. Na každom zo štyroch strojov má
T3 dve inštancie, každú pre iný Google účet: „Môj“ (`antigravity_m_j`) a „Môj (Karel)“ (`antigravity_karel`, Karchi, 2026-11-30;
prihlásený karelluptak@gmail.com na všetkých štyroch, funguje, keď ho Google pustí do Antigravity: overenie účtu,
ktoré agy ponúkne odkazom pri „Eligibility check failed“). Limity každého účtu, ktorý Google pustí, ukazuje T3 sám na každom stroji: číta `agy usage --json` cez agy-guard, ktorý mu nechá len skupinu Gemini (od 2026-12-14; služba `agy-usage` na x270 zanikne, keď v Nastaveniach T3 zmizne zdroj limitov „Antigravity“).
Keď v jednom účte Neon nejde (limit, „Individual quota reached“, „Eligibility check failed“, vypnutá inštancia), agent
použije druhý ako fallback (Karchi, 2026-12-16: „keď nejde jeden, nech sa obracia na druhý“): v T3 `antigravity_karel`
namiesto `antigravity_m_j`, z príkazového riadku `antigravity/bin/agy-ucet karel <agy argumenty>` (holé `agy` berie
účet z kľúčenky, na x270 je to Môj). „Neon nejde“ hlási, len keď nejde ani v jednom. Inštancia `antigravity` bez
prípony je vypnutá, Neon to nie je. Proxy, ktorá by účty prepínala pod T3 sama, nestavaj: na fóre Google AI
(discuss.ai.google.dev) ju odpoveď z 28. 9. 2026 nazýva porušením podmienok, za ktoré hrozí trvalé zablokovanie.

Mená inštancií v T3 (Karchi, 2026-12-18): podľa mailu účtu, aby bolo vždy vidno, či idú eSYST alebo jeho tokeny. Účet s mailom @esyst.sk je „eSYST“ (Claude administrativa@esyst.sk, Codex `codex_infowork` info@esyst.sk), ostatné „Môj“ (Codex `codex` karollupi6@gmail.com, OpenCode, Pi, Antigravity). Drží ich `t3-mena` z `install.sh` na každom stroji; `t3-mena --skontroluj` vypíše inštancie s mailom.

Predvolené modely v T3 (Karchi, 2026-12-20): nové vlákno začína najnovším Opusom na high; keď má Claude minutý týždeň,
najnovším modelom Codexu na high, Sol pred Astrou (dnes Astra 6.3, Sol 6.3 sám, keď ho účet ponúkne; `limit-fallback`).
Antigravity má Neon high, OpenCode najsilnejší bezplatný model (`BEST` v `opencode-zadarmo/nastav.mts`). Denný limit
OpenCode v T3 je odhad z histórie: bezplatné modely majú jeden spoločný limit pre všetky stroje za domácou IP.
Pomocník cez `delegate_task` (Karchi, 2026-12-21) dostane to isté: `target.model` `claude-opus-5-6` a `options.effort`
`high`, aj keď beží na inom stroji a robí dlhú implementáciu. Fable len keď ho Karchi menuje („cez Fable“) alebo na
časť, na ktorej Opus už zlyhal (skill `zadanie`); 21. 12. išlo deväť pomocníkov OMEGA Linux na Fable bez dôvodu.

CLIProxyAPI (Karchi, 2026-12-21): jedna centrálna proxy na asuse (`cliproxyapi.service`, len Tailscale `asus:8317`,
domáca IP; nikdy na `vps`), pre oficiálny Claude Code a ChatGPT/Codex (OpenCode a Antigravity ostávajú mimo proxy).
Kľúče sú mimo gitu v `~/.config/cliproxy/env` (`0600`) na všetkých štyroch strojoch; `cliproxy-nastav` (cez `install.sh`)
nastaví `ANTHROPIC_BASE_URL`/`ANTHROPIC_AUTH_TOKEN`, `usageLimitSources.cliproxy` v T3 a po prihlásení Codex účtov
do proxy aj `model_provider = "cliproxy"` v `~/.codex/config.toml`. Prihlásenie účtov na `http://asus:8317/management.html`
(z x270 pomôže `cliproxy-tunel`, ktorý presmeruje callback porty `54545` a `1455` na asus).

# Domovský priečinok na x270 (Karchi, 2026-12-17)

V `~` na x270 sú len `Downloads`, `Work`, `school` a `osobné` a nič iné sa tam nikdy neukladá: ani na chvíľu, ani poznámka,
log, skript, screenshot či priečinok na skúšku, ani cez `ssh x270`, `scp` či `rsync` z iného stroja (Karchi: „nech sa v tej
directory nič iné neukladalo nikdy“). Skryté priečinky aplikácií (`~/.config` a podobné) sú v poriadku. Kam namiesto toho:
dočasné do `/tmp` alebo `~/.cache`, kód do `~/.work`, práca vlákna do jeho priečinka v `~/.t3`, súbor pre Karchiho do `~/Downloads`,
a keď mu má ostať, do `Work`, `school` alebo `osobné`. `scp súbor x270:` bez cesty končí v `~`, preto cestu píš vždy.
Nič to odtiaľ samo neodprace: `hooks/domov-hook.mts` (Claude Code aj Codex) zápis odmietne alebo ti hneď povie, čo tam
pribudlo, a ty to dáš preč. V `~/Downloads` sa každá vec 7 dní od poslednej zmeny natrvalo zmaže (`karchi-downloads-clean.timer`),
takže tam nenechávaj nič, čo potrebuje agent alebo služba.

# SPOTREX (Karchi, 2026-11-16)

SPOTREX (eSYST, `e-SYST/spotrex`) sa vyvíja na asuse: T3 projekt „SPOTREX“ v `~/projects/spotrex`. Nové SPOTREX vlákno zakladaj tam (`environmentId` asusu). Na `vps` beží len ostrá stránka: agent tam ide (`ssh vps` z x270 alebo asusu) iba keď stránka nefunguje alebo na Karchiho výslovný pokyn (napr. nasadenie), a len do `/srv/spotrex`. Odpočty zo staníc CRS 40 sťahuje raz denne priamo cez VPN kontajner `spotrex-zber` na VPS (`compose.zber.yaml`, `rozhodnutia/0024`); časovač `spotrex-posta.timer` na asuse, ktorý ich nosil z Outlooku, je od 24. 11. vypnutý.

# Hosting (Karchi, 2026-12-05)

Weby bežia na `hp` (nonstop, služby sa po reštarte zdvihnú samé): tunel Cloudflare `dell-spevnik` (systémová
`cloudflared`, smerovanie v Cloudflare; smerovanie, Access aj DNS záznamy dvoriste.xyz mení agent sám
tokenom v `~/.config/rozvrh/cloudflare.env` na asuse, Karchi, 2026-12-25) a za ním `dvoriste.xyz`: na `/` Karchiho hlavná stránka (Gooder24/dvoriste,
Node `dvoriste-web` v `~/dvoriste`, dostupnosť webov a za menom a heslom `/stroje` zaťaženie a procesy strojov z Prehľadu dvora a ich súbory (zber `subory.timer` na hp); heslo nastaví Karchi z tailnetu na `http://hp:8088/stroje/heslo`) a na
ostatných cestách spevník (začína `/index.php`; Apache + MariaDB, `/srv/spevnik`; `beta` a `import` sú od 2026-12-07
vypnuté, import piesní je v Partsheete), `partsheet`, `parodie` a `general` (bežné piesne mimo duchovných a paródií, aj Miro Jaroš; Node, `~/partsheet`, `~/dvoriste-parodie`, `~/general`, ich dáta sú len tu), `spotrex` (`/srv/spotrex-demo`) a
`esyst-social` (Docker, `~/projects/esyst-social-brightbean`). `streak` (Node, `~/streak`, zdroj `~/projects/streak`; osobné odkazy na vstup `http://hp:8102/` z tailnetu). `rerun` ostáva na asuse s Weftom. `weft.dvoriste.xyz` ide od 2026-12-22 tým istým
tunelom do Caddy na asuse (`asus:3482`): na `/` predstavenie Weftu, pozvaní cez `/app`, Prehľad sietí z `hp:8100` na `/prehlad/`. Nový web pridaj aj
do `src/sites.ts` v dvoriste. Vývoj ostáva tam, kde bol (spevník a Partsheet na delli, SPOTREX demo a dvoriste na
asuse); nasadenie je `rsync` na `hp` a reštart služby tam (dvoriste: `./deploy.sh`). Bun na `hp` nebeží (procesor bez
SSE4.2), služby tam sú v Node 24. Ťažké výpočty (demucs, Whisper, modely) na `hp` nedávaj, má 1,9 GB; `spevnik-audio`
(nahrávky pre import v Partsheete, `:8767`) ostáva na asuse.

Zálohy (Karchi, 2026-12-26, návod a obnova: Gooder24/skuska-obnovy-zaloh): weby každú noc `zaloha-weby` z hp na asus aj
e540 `~/zaloha/hp-weby/<dátum>/` (14 dní). Weft každú noc na asuse, kópie si sťahuje e540 `~/zaloha/weft/` a x270
`~/.local/share/weft-zaloha/`, keď je zapnutý. Každú nedeľu sa skúša obnova; čo nesedí, povie `zaloha-stav` na e540. Raz za
4 týždne všetko prejde AI, naplánovaná úloha „Mesačná kontrola“ na e540 (`mesacna-kontrola.md` v tom repe).
Jednoduché osobné úlohy bez AI (sťahovanie, kopírovanie) patria na hp, nie na asus: beží tam `ultimate` (playlisty na
YouTube) a `subory`.

Záloha za hp (Karchi, 2026-12-25): keď Cloudflare stratí hp, weby na čítanie prevezme do minúty `e540` a po návrate hp sám
skončí (`zastup.service`, zdroj a návod Gooder24/dvoriste `zastup/`; dáta kopíruje každých 30 minút, `esyst-social` nie). Nový web
na hp so službou `systemctl --user` a `PORT` pribudne do zálohy sám. Reštart alebo odstávka hp na pár minút teda weby nezhodí.

# Weft (Karchi, 2026-11-20 a 2026-11-25)

Weft (`Gooder24/weft`) má T3 projekt „Weft“ na troch strojoch, aby sa práca nehromadila na jednom: asus `~/weft`
(vedľa jeho služieb v `~/matrix-spike`), dell `~/.t3/projects/spojka` a e540 `~/weft`. Nové Weft vlákno zakladaj
tam, kde je voľno; prehliadač Weft vlákna na delli a e540 otvára Weft z asusu cez Tailscale. Služby, nasadenie a ťažké kompilácie (Rust, Docker, build pre Windows) ostávajú na asuse. Vlákno
dokončí prácu na stroji, kde začalo. Projekty na delli a e540 majú zapnuté automatické sťahovanie: T3 ich posunie na
`main` z GitHubu, keď v nich nie sú lokálne zmeny ani commity.

# Ťažké príkazy (Karchi, 2026-12-15)

Kompilácia a kontroly nebežia na slabých strojoch (x270, dell, e540: 2 jadrá), ale na asuse, aby na nich zvládlo
naraz viac vlákien. Typecheck, testy, lint a `cargo check`/`test`/`clippy` púšťaj cez `tazke <príkaz>`: skopíruje
projekt na asus, spustí ho tam a vráti výstup aj exit kód; súbory, ktoré príkaz zapíše, ostanú na asuse, takže build,
ktorého výstup treba tu (nasadenie), beží tu. V Claude Code to robí hook `hooks/tazke-hook.mts` sám; Codex a
Antigravity píšu `tazke` samy. Na asuse a s `TAZKE_LOKALNE=1` beží príkaz na mieste, kde ho spustíš.

# Inbox (Karchi, 2026-11-07)

Karchiho inbox (asus `~/inbox/inbox.md`) čítal a udržiaval Hermes (Hermes Agent na asuse); od 2026-12-06 je Hermes vypnutý (Karchi: služba `hermes-gateway` aj všetky jeho úlohy preč, záloha `~/.hermes/cron/jobs.json.bak-2026-12-06-vsetko-prec`), takže inbox teraz nikto automaticky nečíta; „Settled kroky“ a Úlohník, ktoré doň zapisovali, sú od 2026-12-26 vypnuté (Karchi). Ty ho nečítaš (okrem chvíle, keď ho Karchi v tomto vlákne chce vidieť) a nekontroluješ podľa neho priority. Čo nie je settlnuté, Karchi ešte plánuje vybaviť (Karchi, 2026-11-19): krok či rozhodnutie z vlákna povieš na konci odpovede a ostane vo vlákne, do inboxu ho nepíšeš. Ty do inboxu zapisuješ len na „zapíš si“, nápad, ktorý nechce teraz, a z behu bez vlákna (plánovaná úloha). Ako: skill `priority`.

# Na x270 a pri KarchiOS

- Všetko, čo mení systém alebo desktop na x270, sa robí v `~/.work/karchi-os` (T3 projekt „KarchiOS“), aj keď vlákno beží inde, nie len v `~/.config`. Na x270 to dostane `~/.work/karchi-os/tools/live.sh <balík>`, ktorý pýta sudo heslo: spúšťa ho Karchi, ty mu dáš presný príkaz.
- Po každej zmene KarchiOS povedz jednou vetou, kedy začne platiť: hneď / pri ďalšom spustení appky / po odhlásení / po reštarte / len pri novej inštalácii. Tabuľka je v `~/.work/karchi-os/CLAUDE.md`, sekcia „Live on this X270“.
- Na x270 nečítaj `~/.t3/userdata/secrets/`, `clerk-tokens.json` ani tabuľky `auth_*` v `state.sqlite`. Heslá a tokeny nikam nezapisuj.
