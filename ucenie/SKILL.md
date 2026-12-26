---
name: ucenie
description: Karchi's learning app Učenie with the `ucenie` command. Use for new cards or a pack, a homework draft from EduPage, what is due, importing or exporting an Anki deck, the maturita quiz and its Telegram bot, studying for the maturita or a school test (písomka), or changing the app. Not for work on one existing deck that merely uses Anki.
---

# Učenie

Karchi's one place for learning (built 17. 11. 2026, plan and history in the e540 thread
[celý systém ako budem mať svoje učenie pod kontrol...](t3-thread://v2/93bab4d1-e3e8-41f6-a853-20b3b844f477/c183bd0d-b31a-4c8b-87eb-88715762d123),
goal `GOAL-ucenie.md`). Code: github.com/Gooder24/ucenie, checkout e540 `~/.t3/projects/ucenie`; it runs on asus
(unit `ucenie`, data `~/ucenie/data`, https://asus-vivobook-x1504v.<tailnet>.ts.net:8451/), x270 opens it from the
launcher (karchi-os `karchi-ucenie`, a Helium app window). A change to the app goes into that repo and out with its
`tools/deploy`; never start a second learning app or plan beside it.

## Maturita

Karchi's place to study for the maturita is a folder, not this app: `~/school/maturita` on x270 (start page `Zacni-tu.html`;
since 26. 12. 2026). It has the official tests with keys and recordings, a mock exam, the 25 oral topics, accounting practice
and his teachers' tests under `pisomky/`. New study material goes there; Učenie holds only the cards (pack `maturita-sjl`).
Pages for him there use `_vzhlad/styl.css`. Teaching content comes from his photographed notes or a named source, never
from memory, and a guess about a teacher's test is marked as a guess. He does not use the app much and keeps the sidequests: leave them.
The older quiz with its never started Telegram bot is `_nastroje/maturita-prep` in that folder.

## For agents: `ucenie`

`ucenie` (in `~/.local/bin` on every machine; it runs on asus, elsewhere over `ssh asus`):

```
ucenie dnes                          what is due per pack, homework, tests
ucenie balicky | ucenie ulohy        packs (and those waiting for approval) | homework with its draft state
ucenie koncept ULOHA                 the agent writes a draft for that homework (stored in the app, never sent)
ucenie make-pack --uloha ID | --poznamka PREDMET/NAZOV.md | --subor PATH  [--nazov N] [--predmet P] [--druh D]
ucenie pridaj-balik PACK.json        a pack you wrote yourself (validated); waits for approval unless --hned
ucenie import FILE.apkg [--druh ...] | ucenie export BALIK OUT.apkg
ucenie anki-historia KOLEKCIA BALIK [--zaloha F.colpkg ...] [--alias STARE=NOVE]   Anki answers into the log
```

A pack is one JSON: `{"id", "nazov", "druh": "skola|maturita|sidequest", "predmet", "karty": [...]}`, a card is
`{"id", "typ": "karticka", "otazka", "odpoved"}`, `{"typ": "ad", "moznosti": {"A": ...}, "spravne": "B"}` or
`{"typ": "kratka", "varianty": [...]}`, optionally `"ukazka"` (a key of the pack's `"ukazky"`, shown beside it).
When Karchi asks for cards on something, write the pack (facts only from a source you name in `"zdroj"`) and add it
with `ucenie pridaj-balik`; it waits in Balíky for him to accept.

## Rules

- Nothing goes to EduPage: drafts stay in Učenie until Karchi submits them himself. „Odovzdať…“ shows the exact
  text, copies it, saves it as a .txt in Downloads and opens EduPage (whole path checked 20. 11. by
  `overenie/submit.cjs`). EduPage homework without an answer card (`etestAnswerCards: 0`, most of his) is handed in as
  a reply with an attachment under the homework, which is a message to the teacher in his name; homework with answer
  cards is filled in EduPage's own player. Neither is automated, by decision: it stays his click.
- The answer log is his progress: tests run against a throwaway instance (`overenie/test-server.sh` in the repo),
  never against `~/ucenie/data`.
- The learn harness no longer drafts homework by itself: off since 26. 12. 2026 (`harness_drafts_per_day: 0` in the app's
  settings), since without the photographed notes its drafts were empty. `ucenie koncept ULOHA` still writes one on request.

## Decisions (Karchi let the agent decide, 20. 11. 2026)

- University system: no adapter yet. He is in III. A of a business academy, so a university is over a year away
  and its system (AIS2 at most Slovak public universities, MAIS at TUKE, Moodle for courses) is not known. The empty
  „Vysoká škola“ box stays; the adapter is built for his school once he is admitted and has a login.
- Anki: keep it installed, untouched, but stop reviewing in it. Učenie is the only scheduler; two would set
  different due dates. His last Anki review was 16. 11.; 25 of those 30 answers are in Učenie's log (5 belonged to
  cards that existed only between Anki backups and cannot be matched). `.apkg` import and export stay the way in and out.
