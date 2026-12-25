---
name: weft
description: Karchi's messages, mail and calendar - čo mi písal, kto čaká na odpoveď, nájdi správu, odpíš, napíš mu, priprav správu, pošli mu, koncept, mail, čo mám v kalendári, pridaj udalosť; Messenger, Instagram, WhatsApp, Discord, Teams, EduPage, Gmail, Outlook.
---

# weft

`weft` is Karchi's inbox and calendar, on every machine, as him. Reading marks nothing as seen.

```
weft waiting                      who waits for his answer and what they said
weft chats [NAME] [--unread] [--net NET]
weft read CHAT [-n 30]
weft search WORDS [--chat CHAT] [--net NET]
weft file ID > PATH               a photo or document `read` shows as (weft file ID)
weft draft CHAT TEXT [--file P]   a reply waiting in Weft under „Odložené“ (stashed); he sends it himself.
weft draft --mail TO TEXT --subject S
weft cal [--from YYYY-MM-DD] [--days 7]
```

The rest (`send`, `mail`, `relay`, `drafts`, `cal-add`, `cal-edit`, `cal-del`): `weft --help`, `weft CMD --help`.
CHAT is the id a line ends with, or part of a name (Jana Nová, not Jane Novej). TEXT `-` reads stdin.

## Writing to people

- **„Odpíš“, „napíš“: he approves the text in the thread.** Show him the exact text and whom it goes to, and ask with the
  question tool: Poslať / Do Odložených / Upraviť. Write nothing into Weft before he answers.
- **`weft draft` only when he says so**: do odložených, stashed, odlož, koncept, priprav správu or mail. Weft has no list
  of drafts to approve.
- `weft send --yes` or `weft mail --yes` only when he said in this conversation to send it (pošli, odošli, Poslať in that question) and
  the text and the chat are settled, or when he told you to answer that one chat on your own. Run it without `--yes` first
  and check whom it names. Never to a chat you guessed, never in a loop, never a test.
- **Sign what you worded**, draft or sent: a line of its own at the end, <model> like Claude Opus 5.6:
  - `– napísal <model> na pokyn Karchiho`: he said whom to write and about what, approved the text, or it is a draft.
    An order given ahead („keď odpíše, pošli mu…“) counts.
  - `– automaticky napísal a poslal <model>, bez pokynu Karchiho`: you decided to write it, also when he lets you
    answer a chat on your own. When unsure, this one.
- „Odpíš jej, že prídem o desiatej“ is still your wording: sign it, also a one-line reply.
- **His own words go unsigned** (a text after a colon or in quotes: „pošli mu: ok, idem“), and so does a thing: „pošli mu X“ (a file, a link, a number) sends X alone, with no
  sentence around it; a file is `weft send CHAT --file P` without text.
- A mail's answer is a draft into its thread: `weft chats SUBJECT --net gmail --all`, then `weft draft THREAD TEXT`. Never
  use Gmail's own Drafts.
- EduPage is one chat: `weft send EduPage TEXT --to TEACHER` or `--reply ID` (`id` from `weft read EduPage --json`).
- Instagram takes photos and videos only: send a PDF as one JPG a page.
- An old exported chat (`archive:…`) takes nothing; the refusal says what to do.

Read little (`-n`), and keep his messages on his machines. When asus does not answer, say so.
