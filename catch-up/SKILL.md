---
name: catch-up
description: Trigger this if the user says 'catch up', 'catch me up', 'kde sme', 'zhrň vlákno' or asks where an old thread stands.
---

# Catch Up

Karchi comes back to a thread he no longer remembers. Get him back in with the least reading, or clear the thread
out if the work is no longer needed. From [tstack](https://github.com/t3dotgg/tstack) (MIT, `LICENSE-tstack`).

A "catch up" lets you, in his own repos: close this thread's own PRs and issues, rebase and push this thread's
work (skill `github`), stop what this thread itself started, and settle on Drop. Anything that goes out (a comment
or message to a person, eSYST, `vps`, someone else's project) or deletes data is a question to him, not an action.

## 1. Is the work still needed?

Read the thread's goal, then check the live state, not the last summary: the runs and services it started (still
moving? errors?), the data it writes, and for a repo with a remote `git fetch` and GitHub (PR merged or closed?
problem already fixed on `main`? someone else further along? did something it depends on move?).

**DROP** only when the evidence is clear. Otherwise **CONTINUE**.

## 2A. DROP

Close this thread's PRs and issues in his repos with a one-line reason, stop what it started by its recorded
handle (unit name, PID you checked, branch name; never by name or pattern), call `t3_thread_organize` with
`settle` last, and say in two sentences why it was dropped. When something fails or waits on him, leave it
unsettled and say what.

## 2B. CONTINUE

Bring the work up to date (rebase onto fresh `main`, fix a stalled run) when it needs it, then answer in plain
Slovak that he can read in 15 seconds:

- **Čo to je:** one or two sentences on what the thread is for and why it matters, as if he had never seen it.
  Use his words, not the thread's: no codenames (F3, kolo 45, plný beh), commit hashes, file or service names.
- **Kde to je:** what is done and what changed since his last message, in numbers he cares about ("78 z 562
  piesní má text"). When nothing changed since the last status, say so in one line instead of repeating it.
- **Čo ostáva:** 1–3 bullets, only real remaining work.
- **Ďalší krok:** the one action or decision, your recommendation first, and who does it.

No Hotové/Nehotové sections and no list of commits: this answer replaces it. Leave the thread unsettled. When the
catch up changed nothing, end with `Overenie: netreba – catch up nič nezmenil`.
