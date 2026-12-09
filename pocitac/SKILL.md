---
name: pocitac
description: Doing a step yourself in a browser or on the x270 screen instead of handing it to Karchi - Claude in Chrome in his signed-in Helium (`helium` command, from any machine), your own Playwright browser that you sign in yourself, codes from his mail, keys and screenshots on x270. Use whenever he says computer use, chrome use, Claude in Chrome, prehliadač, browser, „som tam prihlásený“, „sprav to za mňa“, „klikni“, and before you write him any step like prihlás sa, klikni, vyplň, otvor nastavenia, skopíruj odtiaľ, or say a thing can only be done in a window or on a web page.
---

# Počítač a prehliadač

Karchi (2026-12-08): „absolútne nevie nikdy ten počítač využiť alebo spraviť niečo za mňa.“ A web page, a login or a
desktop window is not a reason to give him the step. You do it. He gets a step only in the cases under „Kedy Karchi“.

## Pick the tool

1. **An API, CLI or connector, when there is one** (`gh`, `weft`, the Microsoft 365 connector for the eSYST Outlook,
   `rclone`). Fastest, nothing to click.
2. **A web page where he is signed in** (GitHub, Outlook, claude.ai, Google Docs, admin consoles, any form):
   `helium "<úloha>"`. Claude in Chrome does it in his own Helium on x270, with his cookies, from any machine (it
   goes over ssh). It is his real browser, so Cloudflare and bot checks let it through: that is not bypassing
   anything. One task per call, steps numbered, and ask for the exact values back (`helium - < kroky.txt` for long
   ones). `helium --test` checks the connection and touches nothing. If x270 sleeps (`stroj x270`), use 3.
   After every run, finished, failed or stopped, `helium` closes the tabs it opened by itself.
3. **Many repeated steps** (400 attachments, 20 forms) or x270 asleep: Playwright with your own persistent profile
   (`--user-data-dir ~/.local/share/<úloha>-profil`), on asus for long runs, headless once signed in. Sign it in
   yourself: the password from `request_secret`, the mail code from `weft` (his Gmail) or the Microsoft 365 connector
   (Outlook). The profile keeps the login. A window that he must see goes to workspace 5 (skill `quiet-gui-testing`).
4. **A desktop app on x270** (T3 settings, Dolphin, any window): look with `pozri x270`, press keys with `wtype`, and
   before every key check with `hyprctl activewindow -j` that the target app has focus, so nothing lands in his
   window. There is no mouse tool: use Tab, arrows, Enter and the app's shortcuts or command palette. Say in one line
   „pár sekúnd nič nestláčaj“ first. This is doing what he asked, which is allowed; testing on his live screen is
   still not (skill `overenie`).

Never pull tokens or cookies out of his browser profile: drive the browser instead (case 2026-11-18 below).

**Clean up after every task, finished or not** (Karchi, 2026-12-09: „nech zavrie tie predošlé, čo sa používajú, je v
tom bordel“; „s tým, že ich mal dokončiť“). `helium` does it itself; tabs kept with `--nechaj` you close with
`helium --zavri <id>` as soon as his step is done, and any you forget are closed by the next `helium` run 30 minutes later. Your own Playwright browser and every window you opened on x270 close in a
`finally`, also when the task fails or you stop it; before you answer, `hyprctl clients` shows none of yours left.
Close only what you opened: his own tabs and windows stay, even when they look forgotten.

## Kedy Karchi

Only these. For each: `PushNotification` first (one sentence: what, where, which window), then the question tool
(`AskUserQuestion` in Claude Code; Karchi, 2026-12-08: „ak má na mňa čakať, že sa tam mám prihlásiť, nech mi dá question
tool“). The question names the machine, the window or tab and the address; the options are „Hotovo“ and „Nejde to“.
Never wait silently on a background poll. When he answers, check yourself that the step went through, then carry on:

- **Claude in Chrome never types a password**, not even on his order. Either `helium --nechaj "<úloha>"` leaves the
  page open, he types it there (tell him which tab and field), and after his answer you finish and run
  `helium --zavri <id>` (the id `helium --nechaj` printed); or you switch to tool 3 with `request_secret`.
- A code from SMS or an authenticator app, a CAPTCHA, a card payment or anything with money.
- A step the verifier returned to him (AGENTS.md, „Áno od overovateľa“).

A login window you leave for him stays open 30 minutes or more; one that closes unnoticed costs him the whole step
again (it happened twice on 2026-11-18 and on 2026-12-06).

## What went wrong before

Every time he had to push („vieš použiť computer use?“, „sprav to za mňa“, „cez claude in chrome“), the agent could
have done it from the start:

- **2026-11-06, T3 app connections:** „mimo appky to nastaviť neviem“, the step went to him. Keys in the app window
  would have done it (see 2026-11-22).
- **2026-11-17, Instagram verification for Weft:** „Za teba to cez computer use spraviť neviem, potrebuje heslo a
  kód… prihlasuješ sa sám.“ After he insisted: own Chromium on asus, password through `request_secret`, the mail code
  read in Weft, cookies handed to the bridge. Done in 35 minutes.
- **2026-11-17, Claude sales advisor:** headless browser hit Cloudflare, the agent stopped („obchádzať ju nebudem“)
  and he pasted the questions himself. `helium` in his signed-in claude.ai would have asked them.
- **2026-11-17, Scout grant doc:** the API token failed and the agent finished the Google Docs tabs in a browser by
  itself. That is the expected way.
- **2026-11-18, SPOTREX attachments from Outlook:** first a device code for him, then a login window with no
  notification that timed out twice („musíš upozorniť nabudúce a vyvolať tool“). Pulling the token from Helium was
  rightly refused. A Playwright profile signed in once then downloaded 400 files by itself.
- **2026-11-22, asus switch in the T3 app:** „pridať ho viem len v jej okne“, a step for him. When asked, a
  screenshot and `wtype` switched it on in two minutes.
- **2026-11-27, GitHub e-SYST seats and invites:** he had to say „cez claude in chrome na x270“. `claude --chrome` in
  his Helium switched to `esyst` and did it, and stopped only at the sudo password.
- **2026-12-06, TypeGG quotes:** a separate window waited for his login without a notification and closed, then
  „tvoj bežný Helium nedovolí, aby ho agent ovládal“. Wrong: `helium` drives his normal Helium, where he is signed in.
