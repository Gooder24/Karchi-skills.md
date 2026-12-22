---
name: omega
description: KROS OMEGA, Karchi's accounting program (his school practice firm), in a Windows 11 VM on asus, driven with the `omega` command and shown on x270 in a window (`omega-okno`). Use whenever he mentions OMEGA, KROS, účtovníctvo, his cvičná firma, a doklad, peňažný denník or anything to do or check in that program, and when the VM, its window on x270 or the import of his data from the USB stick needs work.
---

# OMEGA

OMEGA 29.70 runs in a Windows 11 Pro VM on asus; `~/omega/README.md` there has the layout, the install steps
and the data import ("vykonaj"). Only asus has the VM; from another machine run the commands over `ssh asus`.

## Driving it

- `omega status`; `omega start --wait` when it is off. Start refuses when asus would keep less than 2 GiB free: wait,
  do not force it next to other heavy jobs. `omega stop` when you are done and Karchi is not using it.
- Look first: `omega windows`, then `omega ui '<window title>' --depth 6` (UI Automation: name, id, type, rect).
  Dialogs, wizards and the totals of a list are in the tree; OMEGA's main menu and grid rows are not.
- Menus by keyboard: `omega focus 'Podvojné účtovníctvo OMEGA'`, then `omega keys '%f'` (Firma), `'%e'`
  (Evidencia), `'{F12}'` (Účtovné doklady), arrows and `'{ENTER}'`.
- Buttons and fields: `omega invoke '{"title":"…","name":"^Ďalej"}'` (name and title are regexes),
  `omega set`, `omega type`; `omega click X Y` from a screenshot only where the tree has nothing.
- `omega shot /tmp/x.png` and look at it after every step that changes the screen; show Karchi the last one.
- Data: `omega sql '<…\FIRMA2026.mdb>' 'SELECT …'` reads a firm's Access database (read-only); change data only
  through OMEGA. `omega pull`/`omega push` move files through `~/omega/shared`.
- OMEGA starts by itself at Windows logon. Each start asks for activation: a licence number, or
  `omega invoke '{"title":"Aktivácia","name":"DEMO"}'`; DEMO then needs Karchi's KROS account login in the Edge
  window it opens (without it OMEGA quits). Ask him for that password with `request_secret` and log in yourself.
- „Intro … Miesto chyby: ChybaProgramStart“ comes after OMEGA's own message that the screen is under 1024x720: the RDP
  window was too small when OMEGA started. `omega-okno` sets a fixed size since 2026-12-22 (never `+dynamic-resolution`);
  close the message and start OMEGA again.
- The sample firm („Omega - skúšobný príklad“) opens with the user `Správca` and no password (KROS's own FAQ). Karchi's
  firms have their own user and password: that step is Karchi's.
- A window that vanished on x270: earlyoom ended the VM because asus ran out of memory (`journalctl --user -u omega-vm`).
  Do not build packages or run big test suites on asus while it is open.
- `omega start --wait` returns once Windows is logged in; `omega stop` closes OMEGA first.

## Karchi's side

On x270 `omega-okno` (app launcher "OMEGA", package `karchi-x270`) starts the VM over ssh and shows its Windows
desktop with OMEGA through FreeRDP. It is the same Windows session the agent drives: when his window is open he
sees every click, so say in the thread what you are about to do and do not close his windows. When he closes it,
Windows hands the session back to the console by itself (`omega console` does it by hand).

## Not here

Activation and licence: OMEGA runs as DEMO until Karchi enters his own licence number; never work around it.
Windows is not activated (Pro, Microsoft's generic install key); activating it is his decision and his key.
