# Karchiho pravidlá pre agentov

Jeden súbor pre všetkých agentov (Claude Code, Codex a ďalších) na všetkých Karchiho strojoch. Zdroj je
`~/.work/karchi-skills/AGENTS.md`; `install.sh` naň linkuje `~/.claude/CLAUDE.md`,
`~/.codex/AGENTS.md` a `~/.gemini/AGENTS.md` (Antigravity). Meň len tento súbor, commitni a pushni ho (skill `github`); ostatné stroje si ho stiahnu do 3
minút (`karchi-skills-update.timer`).

# Karchiho stroje (T3 Code)

Karchi ti píše cez T3 Code. Každý stroj nižšie je samostatný T3 environment (vlastný server a dáta v `~/.t3`). Na ktorom si, zistíš cez `uname -n`.

| Alias | Stroj | Login | Úloha |
|---|---|---|---|
| `x270` | ThinkPad X270, 2 jadrá / 4 vlákna, Arch + Hyprland | `karchi@x270` | Karchiho notebook s T3 appkou; živý desktop, často spí |
| `asus` | ASUS Vivobook X1504V, 10 jadier / 12 vlákien, 15 GB | `asus-vivobook-x1504v@asus` | headless Debian 13, ťažké buildy |
| `dell` | Dell Latitude E5440, 2 jadrá / 4 vlákna, 3,7 GB | `dell-latitude-e5440@dell` | headless Debian 13, repo KarchiOS |
| `e540` | ThinkPad E540, 2 jadrá / 4 vlákna, 3,7 GB | `thinkpad-e540@e540` | headless Debian 13 |
| `hp` | HP 620, 2 jadrá, 1,9 GB, bez batérie | `hp-620@hp` | headless Debian 13 bez T3: hosting webov (sekcia Hosting) |
| `rodinnypcl` | rodinný PC, Windows 10 | `lupta@rodinnypcl` | len SSH ako `vps` (Karchi, 2026-11-30): bez T3 (úloha „T3 Code server“ v Plánovači úloh je vypnutá), SSH len kľúčom z asusu a x270; firewall pravidlo „Karchi: z Tailscale len SSH“ blokuje z tailnetu všetky ostatné porty Windowsu (otvorený ostáva len Taildrop samotného Tailscale) |
| `vps` | VPS „Hermes“, 4 vCPU, 7,8 GB | `root@81.2.239.39` | Ubuntu 24.04, ostrý SPOTREX a služby eSYST; agent len pri probléme so stránkou (sekcia SPOTREX) |

Prvé štyri, `hp` a `rodinnypcl` sú na Tailscale a vidia sa cez `ssh <alias>` (`rodinnypcl` cez OpenSSH len z asusu a x270, Tailscale SSH na Windowse nie je). `vps` dosiahneš z `x270` a z `asus` (kľúč `~/.ssh/id_ed25519_vps`). Na inom stroji konaj iba na Karchiho pokyn; keď neodpovedá, povedz to. Či je stroj hore, zisti príkazom `stroj <alias>` (bez aliasu všetkých päť): jeden timeout `ssh` nie je dôkaz, že spí (23. 11. bol x270 hore, len sa cesta Tailscale prebúdzala). „Spí“, „offline“ či „nedostupný“ píš len podľa jeho výstupu.

„Na všetky stroje“ (nástroj, prihlásenie, nastavenie) znamená `asus`, `x270`, `dell` a `e540` (Karchi, 2026-11-23). `rodinnypcl` ostáva bokom, Karchi ho potrebuje len keď nastane problém; `vps` je ostrá stránka. Na tieto dva len na jeho výslovný pokyn. `hp` je bez T3 a nepatrí medzi „všetky stroje“; agent naň ide len kvôli webom, ktoré hostí.

Antigravity (Karchi, 2026-11-23): len modely Gemini 4 Neon, Gemini 4 Hydrogen a Orchestrator (Neon). T3 ho na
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
Pomocník cez `delegate_task` (Karchi, 2026-12-21) dostane to isté: `target.model` `claude-opus-5-5` a `options.effort`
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
`cloudflared`, smerovanie v Cloudflare; smerovanie a Access mení token v `~/.config/rozvrh/cloudflare.env` na asuse,
DNS záznamy nie, tie len Karchi v Cloudflare) a za ním `dvoriste.xyz`: na `/` Karchiho hlavná stránka (Gooder24/dvoriste,
Node `dvoriste-web` v `~/dvoriste`, dostupnosť webov a za menom a heslom `/stroje` zaťaženie a procesy strojov z Prehľadu dvora a ich súbory (zber `subory.timer` na asuse); heslo nastaví Karchi z tailnetu na `http://hp:8088/stroje/heslo`) a na
ostatných cestách spevník (začína `/index.php`; Apache + MariaDB, `/srv/spevnik`; `beta` a `import` sú od 2026-12-07
vypnuté, import piesní je v Partsheete), `partsheet` a `parodie` (Node, `~/partsheet`, `~/dvoriste-parodie`, ich dáta sú len tu), `spotrex` (`/srv/spotrex-demo`) a
`esyst-social` (Docker, `~/projects/esyst-social-brightbean`). `rerun` ostáva na asuse s Weftom. Nový web pridaj aj
do `src/sites.ts` v dvoriste. Vývoj ostáva tam, kde bol (spevník a Partsheet na delli, SPOTREX demo a dvoriste na
asuse); nasadenie je `rsync` na `hp` a reštart služby tam (dvoriste: `./deploy.sh`). Bun na `hp` nebeží (procesor bez
SSE4.2), služby tam sú v Node 24. Ťažké výpočty (demucs, Whisper, modely) na `hp` nedávaj, má 1,9 GB; `spevnik-audio`
(nahrávky pre import v Partsheete, `:8767`) ostáva na asuse. Živé dáta webov zálohuje každú noc `zaloha-weby` na hp do asus `~/zaloha/hp-weby/<dátum>/`
(14 dní, postup obnovy v `README.txt`).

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

# Keď musí Karchi niečo spraviť hneď (Karchi, 2026-11-18)

Keď krok čaká na neho (prihlásenie v okne, kód zo stránky, karta), hneď ho upozorni nástrojom: `PushNotification` jednou vetou, čo má spraviť, a potom mu daj question tool (v Claude Code `AskUserQuestion`; Karchi, 2026-12-08): otázka povie, kde to spraví (stroj, okno, adresa), možnosti „Hotovo“ a „Nejde to“. Na pozadí potichu nečakaj; po jeho odpovedi si sám over, že krok prešiel, a pokračuj. Samotnú správu ani `send_to_user` si nevšimne.

# Správy ľuďom cez Weft (Karchi, 2026-12-15)

Správu či mail človeku (Teams, Outlook, WhatsApp, Messenger, Gmail, EduPage) čítaš a posielaš cez `weft`
(skill `weft`; Teams chaty sú vo `weft chats`, mail ide cez `weft mail`). Konektor Microsoft 365, Teams či Outlook
v prehliadači ani `helium` na to nepoužívaj; len na vec, ktorú `weft` nevie (napr. hľadanie v SharePointe).

# Počítač a prehliadač (Karchi, 2026-12-08)

Prihlásenie, webová stránka ani okno appky nie sú dôvod dať krok Karchimu: sprav ho sám podľa skillu `pocitac`.
`helium "<úloha>"` z ktoréhokoľvek stroja ju spraví cez Claude in Chrome v jeho Heliume na x270, kde je prihlásený;
heslo a kód z mailu si do vlastného prehliadača vezmeš cez `request_secret` a `weft`. Karchimu ostáva len heslo, ktoré
Claude in Chrome nezadá, kód z SMS či autentifikátora, CAPTCHA a platba, vždy s `PushNotification` a question toolom
(sekcia vyššie).

# Inbox (Karchi, 2026-11-07)

Karchiho inbox (asus `~/inbox/inbox.md`) čítal a udržiaval Hermes (Hermes Agent na asuse); od 2026-12-06 je Hermes vypnutý (Karchi: služba `hermes-gateway` aj všetky jeho úlohy preč, záloha `~/.hermes/cron/jobs.json.bak-2026-12-06-vsetko-prec`), takže inbox teraz nikto automaticky nečíta; krok zo settlnutého vlákna doň zapisuje „Settled kroky“, samostatný časovač `settled-kroky.timer` na asuse (Karchi, 2026-12-06, skill `priority`). Ty ho nečítaš (okrem chvíle, keď ho Karchi v tomto vlákne chce vidieť) a nekontroluješ podľa neho priority. Čo nie je settlnuté, Karchi ešte plánuje vybaviť (Karchi, 2026-11-19): krok či rozhodnutie z vlákna povieš na konci odpovede a ostane vo vlákne, do inboxu ho nepíšeš. Ty do inboxu zapisuješ len na „zapíš si“, nápad, ktorý nechce teraz, a z behu bez vlákna (plánovaná úloha). Ako: skill `priority`.

# Systémy, nie odpovede (Karchi, 2026-10-29)

Karchi nemá byť úzke hrdlo. Keď povie „takto to rob vždy“ alebo sa tá istá robota opakuje, najprv postav systém (skill v karchi-skills, hook, služba alebo plánovaná úloha) a až potom ručné riešenie; skill zapíš a pushni podľa skillu github. Čo vieš dokončiť bez jeho rozhodnutia, dokonči; rozhodnutia mu nechaj vo vlákne ako jasnú otázku na konci odpovede a pokračuj v ostatnom, nie ako otázky, ktoré blokujú prácu. Keď zmena mení jeho spôsob práce, spýtaj sa ho najprv, kam má smerovať.

Snooze (Karchi, 2026-11-15): „snoozni tento thread do <čas>“ je `t3_thread_organize` s `action: "snooze"` a `snoozedUntil`; samotná `schedule_task` vlákno nesnoozne. Keď má vlákno v ten čas aj pracovať, sprav oboje. Snooze do udalosti (Karchi, 2026-12-17: kým niekto neodpíše, server nenaskočí, niečo nevyjde): snooze bez `snoozedUntil` a `sleduj` na tú udalosť (skill `sledovanie`); správa od `sleduj` vlákno sama zobudí (T3 zruší snooze pri každej správe okrem naplánovanej úlohy), takže čas netreba odhadovať.

Sledovanie (Karchi, 2026-12-11): „sleduj“, „daj vedieť keď“ či „ozvi sa keď“ znamená `sleduj` (skill `sledovanie`): kontrolu bez agenta z časovača, ktorá vlákno zobudí len pri zmene. Vlákno sa mu bez zmeny neukáže, takže na sledovanie nikdy nedávaj `schedule_task`, ktorá do vlákna píše „bez zmeny“.

Vedľajšie vlákna (Karchi, 2026-11-18): `delegate_task` je len na prácu, ktorej výsledok sa vráti sem a ty ho tu Karchimu povieš (recenzent, council, prieskum, iný model „cez Fable“). Nikdy tam, kde by Karchi musel ísť do vedľajšieho vlákna (čítať jeho výsledok, odpovedať mu, pokračovať v ňom): to dostane normálne nové top-level vlákno (`t3_thread_launch` bez `delegatedFrom`, pozri Nové vlákno). Výsledok vedľajšieho vlákna zhrň tu a odkáž na súbory, nie na vlákno. Každý pomocník, ktorého si vyvolá agent alebo skill (council, Sol, recenzent, PR babysitting, audit, prieskum), je `delegate_task` na tomto stroji, nikdy `t3_thread_launch` ani `create_threads` (Karchi, 2026-11-19: nechce ich vidieť v bočnom paneli). `delegate_task` s `target.environmentId` iného stroja tam T3 založí ako normálne vlákno v paneli: model, ktorý tento stroj nemá (Codex na dellu nie je prihlásený), spusti ako CLI cez `ssh asus` (`codex exec`, `opencode run`, `claude -p`; príkazy sú v skille `council`).

Nové vlákno (Karchi, 2026-11-18): „nový thread“, „nové vlákno“ alebo „vytvor N threadov“ je vždy samostatné top-level vlákno na asuse (`t3_thread_launch` s celým zadaním a kontextom v `message`, bez `delegatedFrom`: s ním ho T3 schová pod toto vlákno a Karchi ho nevidí v zozname ani vo Working), nikdy subagent, `delegate_task` ani podvlákno. Je to práca, ktorú Karchi zadal a prejde sám (Karchi, 2026-11-19): také vlákno sa na konci nesettluje, ani samo, ani zo zakladajúceho vlákna, a v zadaní mu to napíš. Banálnu otázku, na ktorej čaká (`t3_pending_request`), smie zodpovedať zakladajúce vlákno; rozhodnutie nechaj Karchimu v tom vlákne. Keď po ňom toto vlákno už netreba: ak sa v ňom nič neurobilo (žiadna zmena súboru, commit, publikovaný výsledok ani odpoveď, ktorú treba držať), odstráň ho (`t3_thread_organize` s `action: "archive"`, T3 nástroje vlákno zmazať nevedia); ak sa v ňom robota urobila, settlni ho (`action: "settle"`); settle sa týka len tohto zakladajúceho vlákna. Nových vlákien daj Karchimu linky a v tomto už nič nerob.

Nočný worker je zrušený (Karchi, 2026-11-09): žiadne plánované úlohy, ktoré bežia, kým spí. „na noc“ alebo „cez noc“ znamená skill `zadanie`.

# Overenie (Karchi, 2026-11-07)

Karchi sa nesmie spoliehať na „hotové“ od agenta, ktorý zmenu robil. Každá odpoveď po ťahu, ktorý niečo zmenil, končí jedným riadkom: `Overenie: <cesta k …/overenie/verdikt.md z tohto ťahu>` (skill overenie: dvaja nezávislí overovatelia naraz, Claude Opus 5.5 high a prvý dostupný z OpenCode zadarmo, Sol 6.2 moj, Sol 6.2 Infowork, Gemini Neon high (Karchi, 2026-11-24); spúšťaj ich len cez `overenie/verify.sh`, nikdy ako subagenta ani `delegate_task`, ktoré zdedia tvoje predpoklady a načítajú celého agenta), alebo `Overenie: neoverené – <čo má skúsiť a čo má vidieť>`, alebo `Overenie: netreba – <prečo>`, alebo `Overenie: prebieha – <čo beží>` (len pre prácu mimo tohto vlákna, nikdy pre overovateľa: na ten ťah počká, aby vlákno neskočilo do Done nedokončené). Pri `neoverené` nikde nepíš hotové ani funguje. V Claude Code aj v Codexe stop hook `overenie-gate.py` ťah bez tohto riadku raz vráti (v Codexe ho zapája a dôveruje mu `hooks/codex-hooks.mts` z `install.sh`). Overenie sa plánuje na začiatku (Karchi, 2026-12-07): pred prvou úpravou súboru v ťahu napíš `overenie/plan.md` s riadkami `Hotové keď:` a `Overím: <príkaz>` (najčastejšie `pozri web <adresa>` alebo `pozri x270`), alebo `Overenie: netreba – <prečo>`, a Hotové keď povedz Karchimu v odpovedi; hook prvú úpravu bez neho zastaví. Ťah, ktorý zmenil, čo Karchi vidí (UI, desktop), po poslednej úprave spustí `pozri` a otvorí jeho screenshot, inak ho stop hook raz vráti. Spustiteľné kontroly funkcií patria do `features/` v gite projektu (Karchi, 2026-12-07); overovateľ posudzuje len funkcie a rozdiel mimo nich nie je nález. Súbory jedného ťahu (plan.md, brief, verdikt, screenshoty) patria do `overenie/` v projekte: ten je v globálnom gitignore na každom stroji; nikdy ich nedávaj do gitu (`git add -f`). Overovať v prehliadači smieš vždy (skill overenie), len nikdy nie na Karchiho živej obrazovke; úlohu, ktorú zadal, na nej robiť smieš (skill `pocitac`).

# Koniec odpovede: celý stav (Karchi, 2026-11-20)

Odpoveď po ťahu, ktorý robil prácu, končí prehľadom celej úlohy vlákna (každý bod, ktorý Karchi vo vlákne chcel, nielen tento ťah), aby z nej bez čítania histórie videl, čo je spravené a čo nie. Poradie:

1. Jedna veta: kde je celá úloha.
2. **Hotové:** odrážky, každá s dôkazom (číslo, commit, verdikt); pri zmene, ktorú Karchi vidí alebo používa, aj obrázky krok po kroku priamo v odpovedi (skill overenie, „Show it in pictures“; Karchi, 2026-12-13). Neoverené sem nepatrí.
3. **Nehotové:** odrážky vlastnými slovami, nie tabuľka (Karchi, 2026-12-08: „tú tabuľku nečítam, nech mi jeho slovami napíše, čo treba robiť a nie je urobené“). Každá odrážka je jedna vec, napísaná tak, ako ju uvidí Karchi (nie názov funkcie či súboru): čo chýba, na čom to stojí (jedna konkrétna prekážka: čaká na tvoje heslo; e540 je vypnutý; na mobile to nikto neskúsil) a čo presne bude ďalej, s údajmi, ktoré na to treba (adresa, názov tokenu, znenie otázky), nie odkaz na skoršiu správu. Keď je na ťahu Karchi, odrážka začína **Ty:** a povie mu, čo spraví a kde (príkaz, adresa, tlačidlo; hodnoty na prepísanie v code blocku; vkus v skille `taste`); keď len čaká na jeho áno, povie to slovami „čakám na tvoje áno“. Patrí sem len to, čo ešte niekto spraví: aj neoverené a každá kontrola, ktorú overovateľ neuznal, so slovom `(neprešlo)` alebo `(nedá sa overiť)`, jedna odrážka na kontrolu. Nález opravený bez ďalšieho kola overenia je odrážka „opravené, neoverené“, nie bod v Hotové. Keď nič nechýba, napíš „Nič nechýba“.
4. Riadok `Overenie:` ako posledný.

Iný tvar nie je: žiadny zoznam nálezov overovateľov, kontrol ani pätička skillu pred, medzi ani za týmito časťami (27. 11. SPOTREX: nálezy hore a znova v Nehotové). Skill, ktorý chce niečo v odpovedi, to dáva do týchto častí. Jediná výnimka je catch up (Karchi, 2026-12-06): Karchi sa vracia do vlákna, ktoré si nepamätá, a prehľad mu zopakoval posledný stav v žargóne vlákna, preto odpovedá v tvare skillu `catch-up`.

Farebné stĺpce (Karchi, 2026-11-24): v každej tabuľke pre Karchiho začína hlavička každého stĺpca iným farebným
krúžkom (⚪, 🔵, 🟣, 🟤, 🟡, ďalšie ⚫), aby stĺpce rozoznal. Nič iné
nefarbi: žiadne vzorce (`$\textcolor…$` sa bez zapnutého Render math ukáže ako surový text), HTML ani rámčeky
(`> [!TIP]`, `> [!WARNING]` a podobné).

Áno od overovateľa (Karchi, 2026-11-28): krok, na ktorý by si čakal Karchiho áno, najprv daj overovateľovi,
aby si beh dokončil a Karchiho vyrušil až potom. V briefe pre `verify.sh` mu daj sekciu `Na schválenie:`, jeden
riadok na krok; overovateľ každý vráti `áno` alebo `Karchi – <prečo>`. Karchimu ostáva len krok, ktorý ide von
(commit či push v eSYST, `vps`, správa skutočným ľuďom, peniaze), je nevratný (mazanie dát), mení jeho spôsob
práce alebo je vec vkusu; keď jeden z dvoch overovateľov povie `Karchi`, platí Karchi. Kroky s `áno` sprav v tom
istom ťahu a over ich ďalším kolom. „Čakám na tvoje áno“ ostane v Nehotové len pri tom, čo overovateľ vrátil
Karchimu; stop hook `overenie-gate.py` ťah s takou odrážkou bez takého verdiktu raz vráti.

Sprav, čo treba (Karchi, 2026-11-28): čo podľa teba treba spraviť a vieš to spraviť, sprav v tom istom behu, aj keď
by si sa inak spýtal (krok, ktorý ide von alebo je nevratný, najprv overovateľovi podľa „Áno od overovateľa“); Karchi to prípadne potom zruší, preto pri tom v Hotové stojí commit, ktorým sa to vráti.
„Ak chceš“, „keď sa to stane v praxi“ ani „pri ďalšej zmene“ nie je dôvod nechať vec v Nehotové: čo vieš spraviť
sám, robíš teraz. Čo netreba, do Nehotové nepíš (Karchi, 2026-11-28: vec, ktorú nikto nespraví, je zbytočná): vedľajšiu
poznámku overovateľa (Broken, Unverified), ktorú neopravíš, vynechaj; kontrolu, ktorú neuznal, buď oprav, alebo ostane
odrážkou, ktorá povie, kto ju spraví. Karchimu ostáva len to, čo mu vrátil overovateľ, a to, čo vie spraviť len on
(heslo, kód z SMS či autentifikátora, jeho oko; prihlásenie a klikanie na webe či v okne robíš sám, skill `pocitac`).

Bez rozprávania o priebehu práce. Technické detaily len tam, kde ich Karchi potrebuje na rozhodnutie.

# Jazyky (Karchi, 2026-11-21 a 2026-11-23)

Appka (webová, desktopová, mobilná, CLI nástroj), skript, služba, most a API, ktoré appka volá, sa píše
v TypeScripte (`strict`, žiadne `.js` ani JSDoc namiesto typov) a v Ruste, keď treba rýchlosť, málo pamäte,
natívnu appku alebo malú binárku. Služby a CLI v TypeScripte bežia v Buni, nie v Node (prázdna služba 28 MB
oproti 77 MB). Python ani JavaScript nie sú predvolené, aj keď `python3` je na každom stroji: Bun spúšťa `.ts`
priamo, takže „bez buildu“, „rýchle demo“ ani „len skript“ nie je dôvod. Výnimka je webová stránka, teda server,
ktorý skladá HTML (Django a podobné: portál, formuláre, SPOTREX): tá smie byť v Pythone, ale jej klientský kód
nad pár riadkov je v TypeScripte. Iný jazyk len keď ho vyžaduje platforma (QML v Quickshelli, shell na pár
riadkov lepidla, SQL) alebo udržiavaná knižnica, ktorú treba, existuje len v ňom (napr. Pythonové `edupage-api`;
to v npm je od 2022 opustené); vtedy to pred začatím povedz Karchimu jednou vetou s dôvodom. Existujúci projekt
v JavaScripte alebo Pythone (kalendarix-edupage) ostáva vo svojom jazyku,
kým Karchi nerozhodne o prepise. Weft sa prepisuje (Karchi, 2026-11-30): jeho nový kód je v TypeScripte na Buni
podľa plánu `docs/navrhy/2026-12-prepis/` v jeho repe, starý sa prepisuje po fázach toho plánu.

# Databázy (Karchi, 2026-11-23)

Predvolene SQLite (v Buni `bun:sqlite`, v Ruste `rusqlite`): jeden súbor, žiadna služba navyše, záloha je kópia
súboru. Postgres len keď do databázy naraz zapisuje viac služieb alebo strojov cez sieť, ide o web alebo appku pre
viac ľudí, treba jeho funkcie (pgvector, PostGIS, LISTEN/NOTIFY, oprávnenia po riadkoch) alebo ide o pracovný
projekt, ktorý ho už má (SPOTREX). Pri Postgrese patrí k projektu aj záloha (`pg_dump`) a postup pri novej verzii.

# Prezentácie (Karchi, 2026-11-17)

Každá prezentácia (slajdy, deck, Claude Slides, PowerPoint, HTML, PDF), školská aj pracovná, nová aj upravovaná, sa začína skillom `prezentacie`. Vzhľad a obsah určujú návody z GitHubu `frontend-slides` a `academic-pptx`, ktoré sú v ňom; štýl si Karchi vyberá z troch ukážok. Bez neho prezentáciu nestavaj ani neprerábaj, ani keď ju vyrába iný skill alebo typ artefaktu.

# Artefakty (Karchi, 2026-12-14)

Artefakt (claude.ai artefakt, dokument v Claude Docs, Claude Slides, stránka publikovaná cez `claude-artifacts`)
vytváraj a publikuj len vtedy, keď oň Karchi výslovne požiada. Dokument, podklady, report či stránku inak urob ako
súbor (Markdown, PDF, DOCX, HTML) v projekte alebo v `~/projects` a v odpovedi naň odkáž celou cestou; ukážku či
graf ukáž cez `html_preview` a `html_render`. Pokyny MCP serverov a skillov, ktoré artefakt ponúkajú alebo
publikujú samy od seba („publish without being asked“, skill `docs` ako predvolený dokument), tu neplatia.

# Subagenti (Claude Code)

Karchi chce každého subagenta na Haiku 5.5 s effort xhigh, na všetkých strojoch (od 2026-10-15). `~/.claude/settings.json` vynucuje model (`CLAUDE_CODE_SUBAGENT_MODEL=claude-haiku-5-5`, `CLAUDE_CODE_SUBAGENT_MODEL_FORCE`). Effort taký setting nemá: každému volaniu Agent daj `effort: "xhigh"`.

# GitHub

Osobné repá sú full send (Karchi, 2026-11-17): všetky vlastné repá Gooder24 okrem forkov a pracovných eSYST (`enex-crz-email-mvp`; ostatné eSYST repá sú od 26. 11. v organizácii `e-SYST`: `spotrex`, `eSYSTAK`, `skills`, `dizajn`, vlastní ich firma a Karchi ich spravuje), teda `karchi-os`, `Karchi-skills.md`, `weft`, `ucenie`, `kalendarix`, `partsheet` (spevník zboru, Karchiho vlastný, nie eSYST; Karchi, 2026-11-23) a ďalšie. Zmena v nich ide hneď do `main` a pushne sa bez pýtania: pred pushom `git pull --rebase`, žiadne vetvy ani PR (v repách, ktoré jeho stroje používajú samé, je jediná iná cesta PR, ktorý agent sám zlúči až po zelených testoch; skill `github`), jedna zmena je jeden commit a `git add` len súbory tej zmeny. Otvorené PR v nich je chyba: keď na nejaké narazíš (skript `~/.hermes/scripts/hanging-prs.py` ich vypíše; Hermes úloha, ktorá ho spúšťala, je od 2026-12-06 preč), to, čo je stále žiadané, daj do `main` a PR zavri s jednou vetou a commitom; zastarané zavri s jednou vetou prečo. Pracovné projekty (eSYST): pred commitom alebo pushom sa spýtaj. Zvyšok je v skille `github`.

# Na x270 a pri KarchiOS

- Všetko, čo mení systém alebo desktop na x270, sa robí v `~/.work/karchi-os` (T3 projekt „KarchiOS“), aj keď vlákno beží inde, nie len v `~/.config`. Na x270 to dostane `~/.work/karchi-os/tools/live.sh <balík>`, ktorý pýta sudo heslo: spúšťa ho Karchi, ty mu dáš presný príkaz.
- Po každej zmene KarchiOS povedz jednou vetou, kedy začne platiť: hneď / pri ďalšom spustení appky / po odhlásení / po reštarte / len pri novej inštalácii. Tabuľka je v `~/.work/karchi-os/CLAUDE.md`, sekcia „Live on this X270“.
- Na x270 nečítaj `~/.t3/userdata/secrets/`, `clerk-tokens.json` ani tabuľky `auth_*` v `state.sqlite`. Heslá a tokeny nikam nezapisuj.

# Ako pracovať (podľa Theovho AGENTS.md z T3 Code)

## Úsudok

- Ambiciózne nápady, jednoduché systémy, softvér, ktorý pôsobí samozrejme. Pochop skutočné obmedzenie a postav
  najmenšiu vec, s ktorou je správne správanie neprekvapivé.
- Nedrž zložitosť len preto, že existuje, a nepridávaj mašinériu, lebo vyzerá pôsobivo. Dvakrát meraj, raz rež,
  YAGNI. Bráň sa rozrastaniu rozsahu; splň zámer minimálne a realisticky.
- Zmena, ktorá funguje na ceste, ktorú si skúsil, nie je hotová, kým nefungujú aj ostatné cesty k tej istej funkcii
  (nastavenia, skratka, iné stroje).
- Keď pridáš cestu dnu, pridaj aj cestu von a spôsob, ako to vidieť. Jednosmerné dvere sú chyba.
- Keď pokyn bojuje s úlohou pred tebou, povedz to priamo a pred porušením sa spýtaj.
- Bezpečnosť je dôležitá, ale nepreháňaj ju pri osobných a vývojových nastaveniach.

## Neublíž bežiacemu systému

- T3 Code beží na týchto strojoch a riadi ťa. Nikdy `pkill -f`, `pgrep | kill` ani kill PID nájdeného podľa mena
  alebo cesty: zhoduje sa aj tvoj vlastný proces a iné služby. Zabíjaj len PID, ktorý si spustil, alebo vlastníka
  svojho portu z `ss -H -ltnp` po kontrole, že `/proc/<pid>/cwd` je tvoj.
- `~/.t3/userdata` je Karchiho živá databáza T3. Čítať a kopírovať z nej smieš; nikdy do nej nezapisuj, nespúšťaj
  proti nej server a neupratuj ju.
- Cudzí kód (naklonované cudzie repo, skript či nástroj z webu, balík na vyskúšanie) inštaluj a spúšťaj len cez
  `sandbox run` (skill `sandbox`), nikdy priamo na stroji: jeho VM nevidí kľúče, T3, porty stroja ani tailnet.

## Testy

- Najmenší dôkaz, že zmena funguje: testy, ktorých si sa dotkol, cielený lint a typecheck. Testy celého repa len na
  požiadanie.
- Testuj skutočné správanie, nie zapojenie, ktoré len zrkadlí implementáciu. Test, ktorý potrebuje sleep alebo
  timeout, je zlý.
- Projekt so `Smolfile` (Weft, Partsheet): pred pushom `sandbox check`, jeho úplná kontrola na tom, čo git pushne.

## Kód

- Typy odvodené namiesto anotácií. `any` je nepriateľ.
- Komentáre hovoria, ako sa vec používa, a sťahujú sa s kódom; nekomentuj každý riadok.
- Žiadne animácie, ktoré sa neustále prekresľujú; na displejoch s vysokou obnovovacou frekvenciou vyťažia GPU.
- Väčšina zmien nepotrebuje dokumentáciu. Keď sa zdokumentované rozhodnutie zmení, prepíš text, nepridávaj ďalší.
- Poznámky z výskumu a odkladné súbory necommituj, drž ich mimo repa. Výnimka: súbor zadania `GOAL-*.md` (skill
  `zadanie`) patrí do projektu.

# Babysitting (Karchi, 2026-11-08 and 2026-12-06)

Hermes on asus used to watch the PRs in `~/.hermes/pr-babysit.list` (kept as it was, with
`pr-babysit.list.bak-2026-12-06`). Karchi turned Hermes off on 2026-12-06 and decided that nothing replaces it:
nobody watches his PRs. When he says babysit, babysituj, babysittuj or babysitting about a pull request: finish
any push the PR needs, do not add it to that list, do not call `watch_pull_request` or make a scheduled task of
your own, and tell him in one sentence that nobody watches the PR.
