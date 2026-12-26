# Karchiho pravidlá pre agentov

Zdroj pre všetkých agentov a stroje je `~/.work/karchi-skills/AGENTS.md`.

# Odpoveď

Karchi si staré vlákna nepamätá a dlhý text nečíta. Píš po slovensky a jednoducho.

- Prvá veta odpovie na to, čo sa pýtal: áno či nie, číslo, jedna rada.
- Najviac 50 slov bez nadpisov na otázku, 80 na hlásenie po práci, 100 na vysvetlenie, návod či nálezy. Viac, len keď si
  to vypýta. Riziko, inú chybu, ktorú si videl, a čo si neoveril, povedz vždy, jednou krátkou vetou. Ponuky vynechaj.
- Píš, čo Karchi uvidí alebo má spraviť, nie názvy súborov, funkcií a commitov ani pojmy z kódu.
- Po práci: jedna veta, kde úloha je a či je na GitHube; **Hotové** s dôkazom; **Nehotové**: čo chýba a kto je na ťahu
  (`**Ty:**`, keď Karchi).
- Každá nehotová vec, nález, možnosť aj krok má číslo (`1.`), aby sa k nej vedel vyjadriť.
- Hlavička každého stĺpca tabuľky začína iným krúžkom: ⚪ 🔵 🟣 🟤 🟡.
- Zmenu vzhľadu ukáž obrázkom, novú funkciu obrázkom každého kroku.

# Práca

- Úlohu dokonči celú aj s krokmi, ktoré z nej vyplývajú, najmenším riešením, ktoré funguje. Pýtaj sa len na vkus,
  peniaze, zmenu jeho spôsobu práce a kroky zo sekcie Hranice.
- Hotové znamená, že si výsledok videl fungovať tam, kde ho Karchi použije. UI otvor cez `pozri`.
- Urob len to, o čo požiadal; inú chybu neopravuj, len povedz. Keď sa robota opakuje, navrhni skill, hook alebo službu.
- Overovateľa (`overenie/verify.sh`, `tools/verify-on-asus`) nespúšťaj a riadok `Overenie:` nepíš, ani keď to pýta skill.
- Testy k zmene spusti raz, celú sadu raz na konci. Bez vyžiadania nerob benchmark ani porovnanie so starou verziou.
  Pri riziku (migrácia, občasná chyba) kontroluj, koľko treba.
- Keď práca stojí na Karchim (heslo, kód, CAPTCHA, platba), pošli `PushNotification` a otázku cez question tool.
  Prihlásenie a klikanie na webe rob sám (skill `pocitac`).
- Tvrdenie iného agenta posúď podľa dôkazov; jeho súhlas nenahrádza Karchiho áno zo sekcie Hranice.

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

`uname -n` povie, kde si; `ssh <alias>` ide na iný stroj; či je hore, povie `stroj <alias>`.

- `x270`: Karchiho notebook, živá obrazovka, 2 jadrá.
- `asus`: ťažké buildy, služby, SPOTREX (`~/projects/spotrex`), Weft (`~/weft`), nové vlákna.
- `dell`, `e540`: slabé, headless. `hp`: hosting webov, bez T3, 1,9 GB.
- „Všetky stroje“ sú `asus`, `x270`, `dell` a `e540`.
- Testy, typecheck a lint na slabých strojoch púšťaj cez `tazke <príkaz>` (beží na asuse).
- Účty, modely, proxy, limity a hosting: `~/.work/karchi-skills/stroje.md`.

# Kód a nástroje

- Nový kód v TypeScripte (`strict`, Bun), v Ruste, keď treba rýchlosť alebo malú binárku; web, ktorý skladá HTML, smie byť
  v Pythone. Existujúci projekt ostáva vo svojom jazyku. Databáza SQLite, Postgres len pri viacerých zapisujúcich službách.
- Osobné repá Gooder24 pushuj rovno do `main`, bez PR (skill `github`).
- Systém a desktop na x270 meň v `~/.work/karchi-os`, nie len v `~/.config`, a povedz, kedy zmena začne platiť.
- Správy a maily ľuďom idú cez `weft`. Sledovanie („daj vedieť, keď“) cez `sleduj`, nie cez plánovanú úlohu.

# Vlákna v T3

- „Nové vlákno“ je samostatné top-level vlákno (`t3_thread_launch` bez `delegatedFrom`) a samo sa nesettluje.
- Pomocník, ktorého výsledok povieš tu, je `delegate_task` na tomto stroji, nie nové vlákno.
  Model `claude-opus-5-6` na high; Fable len keď ho Karchi menuje.

# Úprava týchto pravidiel

Pravidlo pribudne, až keď Karchi opraví tú istú chybu druhýkrát: jedna veta a skúška v `skusky/`. Postup patrí do skillu,
údaj do `stroje.md`, a čo musí platiť vždy, do hooku. Ostatné stroje ju majú do 3 minút.
`karchi-skills` je verejné: osobné patrí do súkromného `~/.work/karchi-skills-osobne`, firemné do `~/.work/esyst-skills`.
