---
name: sledovanie
description: Watching something for Karchi (a ticket, a reply, a page, a price, a build) so the thread shows up only when it changes. Use for babysittuj (an issue, a PR, a thread, a conversation), sleduj, daj vedieť keď, ozvi sa keď, strážiť, watch, a snooze until something happens (kým neodpíše), and before any scheduled task that would only check something.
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

## Snooze until something happens

„Uspi to, kým neodpíše“ (Karchi, 2026-12-17) is a snooze with no time (`t3_thread_organize`, `action: "snooze"`, no
`snoozedUntil`) plus a watch on that thing. The message from `sleduj` wakes the thread: T3 clears a snooze on every
message sent to the thread, except a scheduled task's (tried 2026-12-17). In `--sprava` tell the agent to snooze the
thread again with no time when it still has to wait, and to stop the watch when the wait is over. The first run saves
the output even at night, so a watch added at 23:00 still sees a reply that comes before morning.

`sleduj list` shows every watch and its last output; `sleduj stop <meno>` ends one. Tests: `bun run check` here.

## „Babysittuj“

He says it often (22 times by December 2026), about an issue, a PR, a thread or a conversation, and means: take care of it to the
end, act when it moves, and show up only for a major change („oznám iba keď sa nejaký major update stane“). An agent
that sits and waits is too expensive for him, so:

- **An issue, a thread, a reply, a PR that waits on other people**: a watch with `sleduj` as above, with a check of its state,
  comments and reviews, and the thread snoozed with no time. What needs no decision of his (a red check, a bot's finding, a conflict on
  his own PR) you fix when the message comes, and snooze again.
- **A PR you are working on now**, whose checks finish in minutes: [babysit-pr.md](../full-send/babysit-pr.md).
- What an agent answered to people by itself says so, and in a repo that is not his nothing is posted without his yes.
- „Nebabysittuj už“: `sleduj stop <meno>`.
