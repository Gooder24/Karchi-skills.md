---
name: sledovanie
description: Watching something for Karchi (a support ticket, a reply, a page, a price, a build, whether a commit is gone) so that the thread shows up only when it changes. Use whenever he says sleduj, sleduj to, daj vedieť keď, ozvi sa keď, strážiť, watch or keep an eye on, and before making any scheduled task that would only check something.
---

# Sledovanie

Karchi (2026-12-11): „vždy keď vravím, že máš niečo sledovať, tak nech sa mi ten thread neukáže, ak sa to nezmení.“
A scheduled T3 task bound to the thread runs an agent turn every time, and every turn puts the thread in front of
him, even one that says „bez zmeny“ (2026-12-09 to 12-11, the GitHub Support ticket). Do not watch that way.

## How

`sleduj` (every machine, `~/.local/bin/sleduj`) runs a shell command from a systemd user timer, with no agent. Only
when the command's output changes, or it fails 3 times in a row, does it send one message to the thread
(`t3 thread send`), and the agent there acts on it. It does nothing between 22:00 and 7:00 (no agent at night).

1. Write a check whose stdout is the same as long as nothing he cares about changed, and which exits ≠ 0 when it
   could not look (network, login). Print states, not times of the check: `commit: existuje`, the timestamps and
   senders of a ticket's mails, a price. No date of the check itself, or every run is a change.
2. Run it once by hand and read its output.
3. `sleduj add <meno> --vlakno <this thread's id> --kazdych 1h --sprava "<what the agent does on a change: what to read, what to tell Karchi, when to stop>" -- '<príkaz>'`
   on the machine this thread runs on (the T3 server there must know the thread). The thread id is the id in the
   T3 links of this thread, or `t3 thread list`.
4. In the reply: what is watched, how often, and that the thread will show up only on a change; in the
   `--sprava` say that the agent ends the watch (`sleduj stop <meno>`) when the thing is done.

`sleduj list` shows every watch and its last output; `sleduj stop <meno>` ends one. Tests: `bun run check` here.

A watch on a PR is not this: nobody watches his PRs (AGENTS.md, Babysitting).
