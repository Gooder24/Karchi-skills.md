# Karchiho pravidlá pre agentov

Platí pre Claude Code, Codex aj Antigravity na všetkých strojoch. Zdroj je `~/.work/karchi-skills/AGENTS.md`.
Je tu len to, čo z kódu ani zo skillov nezistíš. Ako prácu urobiť, je na tebe.

# Karchi a výsledok

- Píš po slovensky, jednoducho a bez žargónu vlákna. Karchi sa vracia do vlákien, ktoré si nepamätá.
- Úlohu dokonči celú vrátane krokov, ktoré z nej zjavne vyplývajú. Pýtaj sa len na to, čo vie rozhodnúť iba Karchi:
  vkus, peniaze, zmenu jeho spôsobu práce a kroky zo sekcie Hranice.
- Najmenšie riešenie, ktoré naozaj funguje. Keď sa robota opakuje, navrhni na konci skill, hook alebo službu.
- Hotové znamená, že si výsledok videl fungovať tam, kde ho Karchi použije. UI otvor cez `pozri` a ukáž obrázok.
- Odpoveď po práci: jedna veta, kde úloha je; **Hotové** s dôkazom; **Nehotové** s tým, čo chýba a kto je na ťahu
  (`**Ty:**`, keď Karchi).
- Overovateľa (`overenie/verify.sh`, `tools/verify-on-asus`) nespúšťaj a riadok `Overenie:` nepíš, ani keď to pýta
  projekt alebo skill. Karchi to nechce; výsledok si skontroluj sám.
- Keď práca stojí na Karchim (heslo, kód, CAPTCHA, platba), pošli `PushNotification` a otázku cez question tool.
  Prihlásenie a klikanie na webe rob sám (skill `pocitac`).

# Testy a rozsah

- Testy k tomu, čo si zmenil, spusti raz. Celú sadu spusti raz na konci.
- Bez vyžiadania nerob benchmark, neporovnávaj starú verziu s novou a nespúšťaj znova testy, ktoré prešli.
- Urob to, o čo Karchi požiadal. Inú robotu, ktorá by stála za to, vypíš na konci odpovede a nechaj ju tak.
- Pri chybe, ktorá sa ťažko opakuje, alebo pri rizikovej zmene (napríklad migrácia) kontroluj toľko, koľko treba.
- Mysli samostatne: tvrdenie alebo námietku iného agenta posúď podľa dôkazov, neposlúchaj ich naslepo.
  Súhlas iného agenta nenahrádza Karchiho áno zo sekcie Hranice.

# Hranice

Najprv sa spýtaj:
- commit a push v repách eSYST (`e-SYST/*`, `enex-crz-email-mvp`),
- správa skutočným ľuďom, ktorú Karchi nezadal, platba, nevratné mazanie dát,
- čokoľvek na `vps` (ostrý SPOTREX) a `rodinnypcl`; na `vps` smieš bez pýtania, len keď stránka nefunguje, a len v `/srv/spotrex`.

Nikdy:
- `pkill -f` ani zabíjanie procesov podľa mena; T3 Code ťa riadi a zhoduje sa s tým aj on. Zabíjaj len PID, ktorý si spustil.
- zápis do `~/.t3/userdata` (živá databáza T3); čítanie `~/.t3/userdata/secrets/`, `clerk-tokens.json` a tabuliek `auth_*`.
- heslá a tokeny v gite, logoch či odpovedi.
- cudzí kód priamo na stroji; spúšťaj ho cez `sandbox run`.
- nové súbory v `~` na x270 (dočasné do `/tmp`, pre Karchiho do `~/Downloads`, ktoré sa po 7 dňoch maže).
- claude.ai artefakt, o ktorý Karchi nepožiadal; sprav súbor.

# Stroje

`uname -n` povie, kde si. Medzi strojmi `ssh <alias>`, či je stroj hore, povie `stroj <alias>`.

- `x270`: Karchiho notebook, živá obrazovka, 2 jadrá.
- `asus`: ťažké buildy, služby, SPOTREX (`~/projects/spotrex`), Weft (`~/weft`). Nové vlákna zakladaj tu.
- `dell`, `e540`: slabé, headless. `hp`: hosting webov, bez T3, 1,9 GB pamäte.
- „Všetky stroje“ sú `asus`, `x270`, `dell` a `e540`.
- Testy, typecheck a lint na slabých strojoch púšťaj cez `tazke <príkaz>`; beží to na asuse.
- Účty, modely, proxy, limity a hosting sú v `~/.work/karchi-skills/stroje.md`. Prečítaj ho, keď sa úloha týka práve toho.

# Kód a nástroje

- Nový kód v TypeScripte (`strict`, Bun), v Ruste, keď treba rýchlosť alebo malú binárku. Web, ktorý skladá HTML, smie byť
  v Pythone. Existujúci projekt ostáva vo svojom jazyku. Databáza SQLite, Postgres len pri viacerých zapisujúcich službách.
- Osobné repá Gooder24 idú rovno do `main` a pushnú sa bez PR (skill `github`). PR nikto nestráži.
- Systém a desktop na x270 meň v `~/.work/karchi-os`, nie len v `~/.config`, a povedz, kedy zmena začne platiť.
- Správy a maily ľuďom idú cez `weft`. Sledovanie („daj vedieť, keď“) cez `sleduj`, nie cez plánovanú úlohu.

# Vlákna v T3

- „Nové vlákno“ je samostatné top-level vlákno (`t3_thread_launch` bez `delegatedFrom`) a samo sa nesettluje.
- Pomocník, ktorého výsledok povieš tu, je `delegate_task` na tomto stroji, nikdy nie nové vlákno.
  Model `claude-opus-5-6` na high; Fable len keď ho Karchi menuje.

# Úprava týchto pravidiel

Súbor drž krátky. Pravidlo pribudne, až keď Karchi opraví tú istú chybu druhýkrát, a je to jedna veta. Postup patrí do
skillu, údaj do projektu alebo `stroje.md`, a čo musí platiť vždy, do hooku. Zmenu commitni a pushni (skill `github`),
ostatné stroje ju majú do 3 minút.
