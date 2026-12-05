---
name: catch-up
description: Trigger this if the user says 'catch up', 'catch me up', 'kde sme', 'zhrň vlákno' or asks where an old thread stands.
---

# Catch Up

Get Karchi back into an old thread with minimal effort, or clear it out if the work is no longer needed.
From [tstack](https://github.com/t3dotgg/tstack) (MIT, `LICENSE-tstack`), adapted to his rules: the answer has
the one shape of AGENTS.md „Koniec odpovede“, a repo without a remote or PR skips the GitHub steps, eSYST repos
ask before any push.

A "catch up" request authorizes, in his own repos, closing this thread's own PRs/issues and rebasing and pushing
this thread's work; cleaning up and restarting resources this thread itself started (also on another of his machines where he once
sent it, nothing else there), and settling on Drop. It does not authorize a comment to someone else (a message to
a real person), anything on `vps` or `rodinnypcl`, a commit, push or close in an eSYST repo, nor closing our PR or issue on
someone else's project (skill `oss-prispevky`): those go to Karchi as a Nehotové row with the exact text or command („Áno od overovateľa“ in AGENTS.md). Never merge or close
someone else's PR. Use `leaving-pr-comments` for every GitHub comment.

## 1. Check if the work is still needed

Read the thread's goal and its last full status (the last „Hotové / Nehotové“ answer), then check the live state,
not the summary: services and runs the thread started (`systemctl --user status`, their logs), the data it writes,
and for a repo with a remote `git fetch` and live GitHub:

- Was our PR already merged or closed?
- Does the problem still exist on the default branch (not fixed, removed, or obsoleted by newer architecture)?
- Is someone else already further along (merged fix or further-along open PR)?
- Did something the thread depends on move (a machine, a service, a path in AGENTS.md)?
- Is it still significant enough to deserve his attention?

Choose **DROP** only when the evidence is clear. Choose **CONTINUE** when the work is still needed or when dropping
is a borderline call.

## 2A. DROP — close, notify, clean up, settle

1. **Close:** Close this thread's open PR(s) and obsolete issues we opened in his own repos, with a one-line
   reason; our PR or issue on someone else's project or in an eSYST repo goes to Karchi as a Nehotové row (the thread
   stays unsettled). If closing in favor of someone's *open* PR, leave the shared issue open for their PR to close.
2. **Notify:** If closed in favor of someone's open PR, write the comment for their PR saying ours (link it) was
   closed in favor of theirs and asking them to tell Karchi directly if theirs won't merge; it goes to Karchi as a
   Nehotové row with its text, not posted.
3. **Clean up:** Stop task-started processes and resources (dev servers, watchers, tunnels, `systemd-run` units,
   temp databases/branches) strictly by recorded handle (unit name, task ID, PID after checking its command line,
   DB/branch name), never by port, process name or pattern (`pkill -f` is forbidden). Leave shared data, unhandled
   items and his dirty worktree files untouched and note them. Deleting data that is not a throwaway the thread
   made for itself (a scratch copy, a test database) is irreversible and goes to Karchi as a Nehotové row. In T3 Code, call `unwatch_pull_request` if watching.
4. **Settle:** In T3 Code, if every close succeeded and nothing waits for Karchi, call `t3_thread_organize` with
   `settle` as the last tool call, after `overenie/verify.sh` gave its verdict on what the drop changed, then a brief receipt in the AGENTS.md „Koniec odpovede“ shape. Not a thread
   another thread launched for him to go through himself (AGENTS.md „Nové vlákno“): leave that one unsettled and
   say so. On any failure, report the blocker and leave the thread unsettled.

## 2B. CONTINUE — modernize and say where it is

1. **Modernize:**
   - Check base-branch changes since divergence for conceptual conflicts (changed APIs, invariants, deleted or
     moved paths; for his machines also AGENTS.md: a web or service moved to another machine). A clean rebase does
     not prove the implementation still fits.
   - If the goal still holds but the implementation no longer fits, stop before pushing and put the smallest
     credible rewrite into Nehotové.
   - Otherwise bring the work onto the freshly fetched base (a disposable worktree if the active one has his
     uncommitted edits) and run focused checks for the touched area:
     - an open PR in his own repo is itself a fault there (AGENTS.md „GitHub“): land what is still wanted per
       skill `github` (onto `main`, or merged after green checks in a repo his machines use) and close the PR
       with one sentence and the commit that landed it;
     - a PR on his fork for someone else's project (not eSYST): rebase only when that project's rules and skills
       `github` and `oss-prispevky` allow it (T3 Code: only with `needs-rebase`, never on `takeover:in-progress`),
       verify intent with `git range-diff`; the push (`--force-with-lease` against the pre-rebase head SHA) follows skill `oss-prispevky`, which says
       when it needs Karchi's yes;
     - his own repo without a PR (the usual case): the thread's commits on `main`, `git pull --rebase`, verify
       intent with `git range-diff` against the pre-rebase head, plain push (skill `github`); never a force push
       to `main`;
     - an eSYST repo: rebase locally, verify intent with `git range-diff`; the push goes to Karchi as a
       Nehotové row;
     - no remote: leave the branch and dirty edits as they are.
   - A run the thread left going (service, timer, long job): check it still progresses and writes where it
     should; fix and restart it when it does not (a fix that needs a commit in an eSYST repo, or anything on
     `vps` or `rodinnypcl`, goes to Karchi as a Nehotové row).
2. **Answer:** leave the thread unsettled and answer in the AGENTS.md „Koniec odpovede“ shape, readable in
   15 seconds, no commit log or diff play-by-play: the first sentence says what this is, why it still matters and
   where it is; Hotové with evidence (PR link, live CI and review state, numbers, verdict); Nehotové as the
   AGENTS.md table with every thing someone still does, the recommended next step first; Od teba for every
   step or decision only he can make (a login, a password, his eye, his yes); `Overenie:` last (`netreba` when the catch up changed nothing).
