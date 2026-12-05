---
name: catch-up
description: Trigger this if the user says 'catch up', 'catch me up', 'kde sme', 'zhrň vlákno' or asks where an old thread stands.
---

# Catch Up

Get Karchi back into an old thread with minimal effort, or clear it out if the work is no longer needed.
From [tstack](https://github.com/t3dotgg/tstack) (MIT, `LICENSE-tstack`), adapted to his rules: the answer has
the one shape of AGENTS.md „Koniec odpovede“, a repo without a remote or PR skips the GitHub steps, eSYST repos
ask before any push.

A "catch up" request authorizes closing this thread's own PRs/issues, posting the teammate handoff comment,
rebasing this thread's own branch with `--force-with-lease` (not in eSYST repos: ask first), cleaning up
task-started resources, and settling on Drop. Never merge or close someone else's PR. Use `leaving-pr-comments`
for every GitHub comment.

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

1. **Close:** Close this thread's open PR(s) and obsolete issues we opened, with a one-line reason. If closing in
   favor of someone's *open* PR, leave the shared issue open for their PR to close.
2. **Notify:** If closed in favor of someone's open PR, comment on their PR saying ours (link it) was closed in
   favor of theirs and asking them to tell Karchi directly if theirs won't merge.
3. **Clean up:** Stop task-started processes and resources (dev servers, watchers, tunnels, `systemd-run` units,
   temp databases/branches) strictly by recorded handle (unit name, task ID, PID after checking its command line,
   DB/branch name), never by port, process name or pattern (`pkill -f` is forbidden). Leave shared data, unhandled
   items and his dirty worktree files untouched and note them. In T3 Code, call `unwatch_pull_request` if watching.
4. **Settle:** If every close and comment succeeded, call `t3_thread_organize` with `settle` as the last tool call,
   then a brief receipt. On any failure, report the blocker and leave the thread unsettled.

## 2B. CONTINUE — modernize and say where it is

1. **Modernize:**
   - Check base-branch changes since divergence for conceptual conflicts (changed APIs, invariants, deleted or
     moved paths; for his machines also AGENTS.md: a web or service moved to another machine). A clean rebase does
     not prove the implementation still fits.
   - If the goal still holds but the implementation no longer fits, stop before pushing and put the smallest
     credible rewrite into Nehotové.
   - Otherwise rebase onto the freshly fetched base (a disposable worktree if the active one has his uncommitted
     edits), verify intent with `git range-diff`, run focused checks for the touched area, and push with
     `--force-with-lease` against the pre-rebase head SHA. His own repos push to `main` (skill `github`).
   - With no PR or remote, leave the branch and dirty edits as they are.
   - A run the thread left going (service, timer, long job): check it still progresses and writes where it
     should; fix and restart it when it does not.
2. **Answer:** leave the thread unsettled and answer in the AGENTS.md „Koniec odpovede“ shape, readable in
   15 seconds, no commit log or diff play-by-play: the first sentence says what this is and why it still matters
   and where it is; Hotové with evidence (PR link, numbers, verdict); Nehotové with 1–3 real blockers or remaining
   work, the recommended next step first; Od teba only for his decision; `Overenie:` last (`netreba` when the
   catch up changed nothing).
