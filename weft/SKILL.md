---
name: weft
description: Karchi's messages and calendar through Weft (Messenger, Instagram, WhatsApp, Discord, EduPage, Gmail in one inbox on asus), with the `weft` command on every machine. Use when he asks what someone wrote, what is unread, to find a message, to reply or write to someone (draft or send, also through Weft, with files), to message a teacher on EduPage, to send an email from his Gmail, or to see, add or change a calendar event.
---

# Weft for agents

`weft` (in `~/.local/bin` on asus, dell, e540 and x270; it runs on asus, elsewhere over `ssh asus`) reads
and writes Karchi's Weft as him. Same data he sees in Weft. `weft --help` lists everything; add `--json`
for machine-readable output.

```
weft chats [TEXT] [--unread] [--net messenger|instagram|whatsapp|discord|edupage|gmail] [-n 30] [--all]
weft read CHAT [-n 30]               the chat, oldest first (older pages come from the archive, never from Meta)
weft search WORDS [--chat CHAT]      homeserver and archive, newest first
weft file ID > PATH                  an old message's attachment; `read` prints its ID as „(weft file ID, size)“
weft draft CHAT [TEXT|-] [--file P]  a draft (text, files) on top of that chat's stash („Odložené“) in Weft; he sends it himself.
                                     CHAT a mail thread (archive:gmail:…, archive:outlook:…, or its subject): an answer by
                                     mail in that thread, to its newest sender, from the account it came to
weft draft --mail TO [TEXT|-] [--subject S] [--cc CC] [--from ACCOUNT] [--file P]
                                     a new mail's draft: a bar „Koncept mailu“ over his inbox; he sends it himself
weft drafts [--clear CHAT]           the stash and drafts Weft has not taken yet; --clear removes agents' drafts
weft relay CHAT --to FRIEND [--note] [--draft] [--show-name]
                                     when CHAT answers him, a picture of the answer is sent to FRIEND's chat, without
                                     CHAT's name and photo; --draft only puts it in FRIEND's stash
weft relays [--cancel ID]            what waits for an answer, and what came of it
weft send CHAT [TEXT|-] [--file PATH]... [--reply ID] --yes
                                     sends as Karchi (without --yes it only shows what would go where)
weft send EduPage TEXT --to TEACHER [--file PATH]... --yes      a new EduPage message to one teacher
weft send EduPage TEXT --reply ID [--file PATH]... --yes        an answer in an EduPage conversation
weft mail TO [TEXT|-] [--subject S] [--cc CC] [--from ACCOUNT] [--file PATH]... --yes
                                     a new mail from his Gmail or Outlook (first connected account unless --from)
weft cals | weft cal [--from YYYY-MM-DD] [--days 7] [--cal NAME]
weft cal-add TITLE --start "YYYY-MM-DD HH:MM" [--end ...|--minutes 60] [--cal NAME] [--location ..] [--notes ..] [REPEAT] [--alarm 15]
weft cal-edit UID [--title|--start|--end|--location|--notes|--cal ...] [REPEAT] [--alarm MIN|nie]
weft cal-del UID [--on YYYY-MM-DD]
  REPEAT: --repeat nie|denne|pracovne|tyzdenne|mesacne|rocne [--every N] [--days po,st | 3st | -1pi] [--count N | --until YYYY-MM-DD]
```

CHAT is part of the chat's name (diacritics and case do not matter) or its room id; a name that fits more
chats is refused with the list, then use the room id. `TEXT` `-` reads stdin (for longer or multi-line text).
ID is a message's `id` from `weft --json read CHAT`. `--file` takes a local path on any machine (the
wrapper copies it to asus); 25 MB a file, a mail's files 18 MB together. EduPage is one chat: every message
needs `--to` (teacher's name, any current teacher, also one he never wrote to) or `--reply`; school notices
take no answer, and if EduPage refuses, the bridge says so in that chat a few seconds later (`weft read
EduPage -n 3`). Drafts carry files too (`--file`). Instagram takes only photos and videos: a PDF or other
document for an Instagram chat goes as one JPG per page (render the page or convert the PDF), never as the PDF
(Karchi, 2026-12-14: „pdfko to nepodporuje pošli jej to v inom formáte čo podporuje IG“).
Times are Europe/Bratislava; `--start 2026-11-12` alone is an all-day event.
A Discord server he switched off in Weft (Settings → Účty → Servery na Discorde) is in no `chats`, `read`
or `search`; to show one, he switches it on there himself.

## Rules

- **Draft by default.** When he asks you to answer or write to someone, use `weft draft`: it lands on top of
  that chat's stash in Weft (the row says „odložené N“; Ctrl+S in an empty box takes it) and he sends it. Use `weft send --yes`
  only when he said to send it in this conversation (pošli, odošli) and the text and the chat are settled, or when he
  told you to answer that one chat on your own (stráž ho a odpisuj).
  Run it once without `--yes` first and check the chat it names.
- **A text you wrote is signed.** Every message or mail whose words you wrote (draft or send, any network) ends
  with its own last line, so nobody thinks Karchi typed it (Karchi, 2026-12-14: „aby si nemyslela že som to ja
  napísal“) and everyone sees whether he decided on it (Karchi, 2026-12-19). Colleagues get the same two lines:
  - `– napísal <model> na pokyn Karchiho`: he told you whom to write or answer and about what, he approved this text, or
    it is a draft (he sends it himself). An order given in advance counts too, when a scheduled task or a `sleduj`
    wake-up only carries it out („každý piatok pripomeň Eve odpočty“, „keď odpíše, pošli mu, že o 9:00“).
  - `– automaticky napísal a poslal <model>, bez pokynu Karchiho`: he asked for no such message; you decided
    to write it or what it answers, and sent it without him (watching a chat, or something a task found). His leave
    to answer a chat on your own is no order for one message, so those answers get this line; when unsure, this line
    too. The line itself is no permission to send.

  `<model>` is the full name of the model that really wrote the text (Claude Opus 5.5, Claude Haiku 5.5, Gemini 4
  Neon …). Text he dictated word for word, and a thing he had you send alone (next rule), stay unsigned.
- **„Pošli mu X“ sends X alone.** When he names a thing to send (a key, a file, a link, a number, an address),
  send exactly that thing: no sentence around it, no command, no signature line, no text from
  `interna-komunikacia`. A file goes as `weft send --file` without text (Karchi, 2026-12-03: an SSH key went
  out wrapped in a request and a signature).
- **Mail is a draft too.** An answer to a mail: find the thread (`weft chats SUBJECT --net gmail --all`, mail threads
  are `archive:gmail:…`/`archive:outlook:…`) and `weft draft THREAD -`. Weft shows that thread in his inbox with
  „odložené 1“; „Do mailu“ opens the answer (In-Reply-To the thread's newest mail, so it stays in the thread) and he
  sends it. A new mail: `weft draft --mail ADDRESS - --subject S`. Never put a draft into Gmail's own Drafts (IMAP
  APPEND): Weft is the one place, so it cannot go out twice. `weft send` into a mail thread is refused; `weft mail
  --yes` only when he said to send.
- **Old exported chats** (`archive:messenger:…`, Instagram, WhatsApp, Discord) take nothing: Weft does not know which
  live account the person is until he picks them under the old chat. `weft draft` says what to do: a live chat of
  the same name (check it is that person) or ask him to open the old chat and pick the person, then draft there.
- A message goes to real people and cannot be taken back. Never send in a loop, never to a chat you
  guessed, never a test message. Tests run against a fake (weft repo, `overenie/mail-drafts/run.sh`).
- Reading changes nothing in Weft: no read receipts, nothing marked seen. Keep reads small (`-n`), no
  bulk export of his chats, and do not paste his messages into anything outside his machines.
- Calendar: events of the EduPage timetable (calendar `lifeos-edupage`, uid ending `@lifeos`) belong to a
  sync program and are refused. `cal-del` on a repeating event deletes the whole series, with `--on DAY` only
  that day's occurrence; `cal-edit` changes a series as a whole (Weft itself also offers "only this one" and
  "this and the following").
- If `weft` says asus does not answer, say so; do not work around it.
