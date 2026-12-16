---
name: overenie
description: Verification Karchi can trust, done before saying any change is finished. Use whenever you are about to say hotové, funguje, fixnuté or done about something he will see or use (a UI, a shortcut, a service, a desktop setting, a script), at the end of every `zadanie` goal, and when he says over, prever, otestuj, neverím or si si istý.
---

# Overenie: proof, not a promise

Karchi does not trust "funguje" from the agent that wrote the change, and he is right: he asked
"takže už to funguje?" 28 times in October and often found it broken. An audit on 7. 11. 2026 of 343
threads on five machines found him discovering the breakage himself after a done-claim at least 20
times, also after this skill existed, on 5 and 6 November (partsheet 404, Rerun, Weft), because the
skill was used on 4-5 November and then skipped. When the independent verifier did run, it caught real
errors that the builder's own green `run.sh` let through. Trust comes from four things: the checks are
fixed before the work, someone other than the builder runs them, every result leaves evidence he can
see in ten seconds, and every miss becomes a new check.

Every reply after a turn that changed something ends with one line he can trust at a glance:

- `Overenie: <full path to …/overenie/verdikt.md>`, written in this turn by the independent verifier;
- `Overenie: neoverené – <what he should try and what he should then see>`; then the reply calls
  nothing hotové or funguje;
- `Overenie: netreba – <why>`, only for a change he will not see or use;
- `Overenie: prebieha – <what still runs>`, only for work that outlives this thread's wait (another thread, a
  build of hours) and never for the verifier: a turn that ends puts the thread in Done, and on 10. 11. he saw
  unfinished work there while its verifier still ran.

The Stop hook `hooks/overenie-gate.py` (asus, x270, dell, e540) sends a turn back once when the line is
missing, names no such fresh, non-empty file, or says neoverené while the opening says hotové. Write the line truthfully from the start; never touch
an evidence file or pick `netreba` only to get past the hook.

## 1. Fix the checks before you build

Before the first edit of a turn write `overenie/plan.md` in the project (Karchi, 2026-12-07): one to three
lines under `Hotové keď:`, each what he does ("otvorím DM", "stlačím Super+N") and what he should then see, and
`Overím: <command>` that will show it (`pozri web <url>`, `pozri x270`, the `features/` test), or the one line
`Overenie: netreba – <why>`. Say the Hotové keď lines to him in the reply. The PreToolUse hook
(`overenie-gate.py plan`, Claude Code and Codex) holds the first file edit of a turn until such a plan was written
in that turn; files under `overenie/`, `/tmp` and Claude's memory are free. A goal file (`zadanie`) has its own
„Hotové keď“: the plan points to it. Once work has started, do not weaken a
check. If a check turns out to be wrong, change it with a line `zmenené: <prečo>` and name the change in the
reply.

## 2. Make every check runnable, in git

Every feature he uses gets a file in `features/` in the project's git (Karchi, 2026-12-07, in place of the 8. 11.
rule that kept checks out of git; the pattern is pstack's `features/`): what he does and what he sees, in his
words, and its runnable check next to it (a Playwright spec in TypeScript on Bun, or a command), with one runner
that exits non-zero when anything fails. This is the project's regression suite, so an old fix cannot break
without anyone noticing (his "zase" and "stále", and Weft's lost Ctrl+F): CI runs all of it on every push, the
pre-push hook runs the part a change touches (skill `github`), and git carries it between machines. A commit that
deletes or weakens a feature needs the trailer `Súhlas-Karchi: <his words>` where CI guards it. A project gets
`features/` with its first check; outside a git project (a scratch thread) the check stays in `overenie/`. Weft
has the whole setup in its `verify-weft` skill: read that before any Weft change.

`overenie/` stays in the global gitignore on every machine and holds only what one turn makes: plan.md, briefs,
verdicts, screenshots. Never `git add -f` it.

- First look, every time: before anything else, open the changed thing where he will look at it and Read the
  screenshot, because that is the first thing he does. `pozri web <url>` (his 1366x768, `--mobil` for a phone)
  saves the screenshot, the page text and its console errors and failed requests; `pozri x270` shoots his live
  screen and lists the windows without touching anything. Use the address he uses (the public URL, not localhost).
  Of 249 times he found a finished turn broken (12. 10. to 7. 12., four machines), 235 the agent could have
  caught itself and 160 of those by only opening it and looking; 58 had a verifier's verdict. The Stop hook sends
  a turn back once when it edited UI or desktop files and did not run `pozri` after the last such edit and Read
  its shot.png (a plan with `netreba` skips it).
- UI: Playwright with the system Chromium (`/usr/bin/chromium` on dell and asus), launched with
  `--password-store=basic` (without it Chromium waits 25 s for a keyring that these boxes do not have).
  Drive it the way he does: keyboard first, his window size, then a phone width when the app has one.
  Save a screenshot per check, next to the reference image when there is one, and a short video for
  anything that moves or needs several key presses.
- Desktop (x270, Hyprland): `hyprctl`, and `pozri x270` for the live screen (it touches nothing there; a reply that
  says the screen cannot be checked is wrong, 28. 11.); say when a check needs a restart.
  Never put anything on his live screen to test it (a lock screen demo, a fullscreen overlay, a modal, a test
  window outside workspace 5): he is working, it interrupts him, he clicks it away, and the check then measures
  his desktop instead (7. 11.: `dms ipc call lock demo` from run.sh and the verifier, several times). Test such UI
  in the KarchiOS test VM (`python3 -B tools/vm.py test-up` → `push` → screenshot → `test-down`). If only his
  screen will do, ask once for a moment and show it once, never from a verifier.
- Services: an HTTP request or a command against the real endpoint, plus a check that it survives a
  restart when it is meant to.
- Where he will see it, test it there, not on a stand-in: his x270 session over `ssh x270` (`hyprctl`,
  `dms screenshot` of the live screen, as above), his phone through Playwright WebKit with an iPhone profile on dell, the
  public URL rather than localhost. What you truly cannot reach (his real chats, a physical cable, his
  eyes) is his check: a Nehotové bullet starting **Ty:**, and the `Overenie: neoverené – …` line says what he tries and
  sees; it waits in the thread, never in the inbox (skill `priority`).
- Looks that no machine can judge ("not AI generic", "nice icons"): mark them `👁 tvoje oko`, put the
  screenshot beside the reference, and never count them as passed.

## 3. Verify with fresh eyes

First run the checks yourself (the project's `features/` runner, or `overenie/run.sh` outside a project). A
verifier is the expensive step: never start one on a red run. Fix the
failure, or, when it is not your change (changed data, a flaky machine), name each failing check and your guess in the
brief as unverified, so the verifier judges it instead of rediscovering it. Start the verifier once the whole change
he asked for is finished, not after each partial step: several commits for one ask go to one round.

After building, start a verifier that has not seen your work, always through `verify.sh` (Weft: `tools/verify-on-asus`),
never as a subagent, a T3 `delegate_task` or a new thread: those inherit your assumptions or load a whole agent with
every tool, and on 10. 11. a Codex builder's `delegate_task` to Claude Opus spent his Claude limit on a routine check.
Two verifiers check every change side by side (Karchi, 2026-11-24), and `verify.sh` joins their verdicts into one
file, a section per verifier:

- Claude Opus 5.5 at high effort, every time.
- The first of this chain that writes a verdict, so a used-up limit moves to the next:
  1. OpenCode free, DeepSeek V4.1 Flash at high, without an account (one free limit for the home public IP).
  2. GPT Sol 6.2 at high on his own ChatGPT (`~/.codex-t3code/moj`).
  3. GPT Sol 6.2 at high on the Infowork ChatGPT (`~/.codex-t3code/infowork`).
  4. Gemini 4 Neon at high through Antigravity (agy-guard), on T3's account Môj, then Karel (`agy-ucet`).

Only when he asks for other verifiers, set `OVERENIE_KTO` to the chain he wants (`OVERENIE_KTO="sol-moj neon"`).
Each verifier keeps its files in `overenie/<name>/`. When one leaves no verdict (a limit), its section says so: name it
where the reply cites the verdict (its Hotové bullet or a finding's Nehotové bullet). Judge every finding from both; when they disagree, check it yourself in the real target.

```sh
cd "$PROJECT" && ~/.work/karchi-skills/overenie/verify.sh overenie/verifier.md   # [verdict, default overenie/verdikt.md]
```

The turn waits for the verdict, so the thread stays in Working until the work is really done. Codex: run it in the
foreground with a timeout of an hour. Claude: run it in the background and call `t3_background_wait` with its task
ID, then read the verdict in the same thread before you reply. Never end the turn with `Overenie: prebieha` while the
verifier runs. The verifier needs network and SSH to reach
the real target, hence full access in every CLI; `verifier-agents.md` forbids it to edit anything but the verdict
and fixes the verdict's shape and how deep it goes. Every run logs a line to `~/.claude/overenie-usage.jsonl`.
If no verdict appears, every check that only the verifier could judge is `nedá sa overiť` and the reply
ends with `Overenie: neoverené – …`. A verdict written by the builder never says `passed` for those checks.

On dell and e540 (3.7 GB) do not run the verifier locally: an Opus verifier with its browser took an hour
there and froze dell for every other thread (7. 11.). Run it on asus (15 GB). Weft has a runner,
`tools/verify-on-asus <brief> [verdict]`: it copies the working tree, uncommitted changes included, runs the
command above on asus and brings back only the joined verdict and each verifier's `output.txt`. Any project without one: copy
the tree to asus and run the same command there over `ssh asus`. The verifier stays just as strict; only where it
runs changes.

The verifier judges features, nothing else (Karchi, 2026-12-07): the brief's Hotové keď lines and the
`features/` files the change adds or touches; the whole suite runs in CI for free. A difference that is in no
feature is not a finding: it fails nothing and starts no round. When it matters to him, it becomes a new feature
the next time he approves the list.

Depth follows the risk, because a detailed round on KarchiOS or Weft ate too much of his limits (9. 11.). By default
the verifier checks only this change: the brief's checks, the two or three likeliest ways to break it, your run.sh
output instead of a rerun, about ten minutes. Write `Hĺbka: dôkladná` in the brief only for data that can be lost,
messages to real people, live company services, code every case shares, or when he asks for it.

A pull request to someone else's repo (T3 Code upstream) gets one round: its CI, CodeRabbit, Macroscope and the
maintainers' pipeline check it again. Fix what that round found, rerun run.sh and the repo's checks yourself, and give
each finding only you re-checked a Nehotové bullet „opravené, neoverené“ (#37314, 15. 11.: the second round found only a test-locale issue that
CodeRabbit flagged anyway).

`overenie/verifier.md` is short and points instead of pasting: the checks (or the path to `checks.md`), where the
thing runs, what changed (`git show <commits>` or a diff path), the path of your run.sh output, and these rules. Earlier
verdicts and long context go in as paths it reads when it needs them, and `Hĺbka: dôkladná` when it applies. The
rules: read what each check really measures and flag a check that tests a proxy instead of
what he sees (the 5. 11. partsheet check measured only the line width and missed chords torn from their
words; a run.sh that finds a number anywhere on the page instead of in its row); then try to break the change by hand the ways that apply (another order, a reload or
restart, keyboard only, empty and long data, a second monitor); look at every screenshot yourself and compare it with the
reference; do not edit any code; write the verdict for each check (passed, failed, unverifiable)
with its evidence to `overenie/verdikt.md`, in the terse shape `verifier-agents.md` fixes: only the builder reads it.

Fix what it found, run `overenie/run.sh` yourself, then start a targeted round: two rounds at most, three for
`Hĺbka: dôkladná`. Its brief names
the findings you fixed and the fix's diff, and gives your run.sh output in place of a rerun. The verifier checks the fixed
findings in the real UI or target, follows every path the changed code runs on (not only the one the finding named) and
tries to break each, and reruns run.sh only when it doubts your output or the brief says `Hĺbka: dôkladná`. When the fix touches code that every case
shares, the brief says `Hĺbka: dôkladná` and it re-checks every check the fix can reach. It never trusts the builder's
word on a check it judges. Then report what is still failing.

A step you would ask his yes for goes to the verifier first (AGENTS.md „Áno od overovateľa“): a `Na schválenie:`
section in the brief, one line per step, ideally in the first round. Do every step no verifier gives to `Karchi`; the
targeted round verifies them. When those steps turn up only at the round cap, two more rounds are allowed beyond it:
one that answers them, one that verifies the steps it approved. A step either verifier gives to `Karchi` stays a Nehotové
bullet with „čakám na tvoje áno“, and the Stop hook lets the reply through only when the verdict on its `Overenie:` line
gives back at least as many steps as the reply has such bullets.

## 4. Report

No report page: he does not read one (10. 11.). The reply has the one shape of AGENTS.md „Koniec odpovede“ and no
list of findings of its own: each check the verdict did not pass is a Nehotové bullet in your own words with `(neprešlo)` or
`(nedá sa overiť)`, a finding you fixed without another verifier round is a bullet „opravené, neoverené“, and
only what a verdict passed goes into Hotové. A Broken or Unverified side note you do not fix stays out of the reply. The `Overenie:` line with the path of `verdikt.md` ends it.

### Show it in pictures

Karchi, 2026-12-13, after the T3 cez mesh window was finished and verified: „provenimi to a zobraz ako to vyzerá a
používa sa to v obrázkoch vždy to tak rob“. A reply after a change he will see or use shows it to him in the reply
itself, as Markdown images with absolute paths (`![Napíšeš správu a Enter ju pošle](/abs/…/03-pisanie.png)`), which T3
renders inline. A path, a verdict or a description is not enough.

- Show how it is used, not one still: one screenshot per step he takes, in his order (open it, type, send, what
  comes back, the hard case: an error, a long result, what cannot be done and why). Name the files `01-…png`, `02-…`.
- Take them from the finished code, on the real thing where he will use it (his window size, the live service or
  radio), after the last fix: a picture from before a fix proves nothing. Look at each one before he does.
- Put each image in the Hotové bullet it proves, with one line saying what it shows. Something only he can see
  stays a **Ty:** bullet.
- Made-up data where the real data is private to someone else; his own chats and threads are fine, he is the only reader.
- The Stop hook sends a turn back once when it edited what he sees, looked with `pozri`, and the reply still has no image.

## 5. Every miss becomes a check

When Karchi finds something broken that the verification passed, first add a check that fails on it,
then fix it. Append one line to `~/inbox/overenie-chyby.md` on asus (`ssh asus`):
`- YYYY-MM-DD · <project> · <what the check missed> · <the new check>`.
That way he can see how often a passed check was wrong.
