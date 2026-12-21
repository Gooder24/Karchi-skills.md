---
name: pr-sweep
description: Trigger this if the user says 'pr sweep', 'pr-sweep' or 'prejdi moje PR'. Ranks many PRs by win and shipping risk separately using Karchi's council panel, merges only unanimous low-risk PRs where his repo rules allow it, and states what every remaining PR needs.
---

# PR Sweep

Adapted from Theo Browne's `pr-sweep` workflow (shown in `/swarm is amazing (kinda)`, 19. 12. 2026) for Karchi's
machines and GitHub rules (`github`, `council`, `oss-prispevky`).

This is not a replacement for `council`: use it to triage and land a batch of ready PRs, not to iterate deeply on one
design. It runs once on demand and never starts background babysitting (Hermes PR watching is off since 2026-12-06).

## 1. Scope and snapshot

Default to the PRs named or linked in the thread.

- If none are named and the user is inside one repo, use all open PRs in that repo authored by `Gooder24` plus bot PRs
  (Dependabot, Renovate) targeting that repo.
- If none are named outside a single repo, gather all open PRs via `gh search prs --author Gooder24 --state open` plus
  open bot PRs in Karchi's own repos.
- If the user explicitly names **closed** PRs (for example to check whether old work landed or is worth cherry-picking),
  run in **rank-only audit mode**: first check whether each PR's commits are already in the base branch, then rank only
  the unlanded ones; never reopen or merge them.

Fetch `origin` (where a local clone exists) and record each PR's exact `headSha`, base branch, CI checks, unresolved
review threads, and mergeability/conflicts against current `main`.

If the user asks only to rank or audit the PRs, stop after Step 3 and report (Step 6): do not merge or close anything,
and list his own repos' PRs under Otvorené too, each with what cleaning it up would take.

## 2. Score win and shipping risk separately

Rate every PR on two independent axes:

- **Win** (`high`, `medium`, `low`): severity of the bug prevented, user reach, measured gain, and strength of proof.
- **Shipping risk** (`low`, `medium`, `high`): blast radius, cost of recovery if wrong, test or platform gaps,
  substantive unresolved review threads, conflicts, and overlap with other PRs or recent `main` commits.

Do not mix problem severity with patch risk: a fix for severe data loss can still be `low` shipping risk, and a big
speedup can still be `high` shipping risk.

**`low` shipping risk** means you would ship the exact current diff as-is, with no fix, extra test, or caveat. Green CI
and bot approvals alone do not make a PR `low` risk.

## 3. Independent panel review

Use Karchi's four-member `council` panel from [`council/SKILL.md`](../council/SKILL.md) (unless Karchi names other
members in his request):

- Claude Opus 5.5 (`claudeAgent`, `claude-opus-5-5`, `{effort: "high"}`)
- GPT Sol 6.2 (`codex` or `codex_infowork`, `gpt-6.2-sol`, `{reasoningEffort: "high"}`)
- DeepSeek V4.1 Flash (`opencode`, `opencode/deepseek-v4.1-flash-free`, `{variant: "high"}`)
- Gemini 4 Neon (`antigravity_m_j`, else `antigravity_karel`, `gemini-4-neon`, `{thought_level: "medium"}`)

If you are one of the four models, do your own pass and launch the other three in parallel via `delegate_task`
(`role: "review"`, `mode: "async"`) on this machine — or as CLIs on `asus` over SSH exactly as `council/SKILL.md`
specifies when this machine cannot run a member. Never use `t3_thread_launch` or `create_threads` for panel members.

If a required model is unavailable (limit reached on every configured account, disabled provider), stop and report
which member is missing and why. Do not substitute models, shrink the panel, or auto-merge with an incomplete panel.

Keep each reviewer independent and read-only:

- Do not show reviewers your ranking or other reviewers' outputs.
- Have each reviewer read the real diffs, relevant source, and test proof for the exact recorded `headSha`s, checking
  both individual PRs and cross-PR overlaps in the batch.
- Have each reviewer return per PR: `headSha`, `win`, `risk`, `decision` (`merge`, `hold`, or `close`), a short reason,
  and the exact next step if held or closed.

## 4. Merge unanimous low-risk PRs (respecting repo ownership)

Repo ownership strictly limits what `pr-sweep` may merge:

- **Karchi's own repos** (`Gooder24/*`, excluding forks and eSYST repos): an open PR there is an error (AGENTS.md,
  GitHub). Merge unanimous low-risk PRs automatically (unless the user asked for rank-only). A held PR whose work is still
  wanted: fix what the reviewers named and get it into `main` (skill `github`), then close the PR with one sentence and
  the commit. An obsolete one: close it at once with one sentence why. Neither needs his yes.
- **eSYST work repos** (`e-SYST/*`, `enex-crz-email-mvp`): never merge without Karchi's explicit yes in the thread.
  Prepare the unanimous list and ask once — unless he already authorized merging in the sweep prompt (in SPOTREX, only
  when he explicitly said `full send` or authorized merge).
- **Other people's open-source repos** (`oss-prispevky`): never merge, not even when he asks; only the maintainers
  merge there. Never close or comment without his explicit yes. Report live status and ranking only.
- **Closed PRs**: never reopen or merge; audit and rank only.

Where merging is allowed, merge a PR **only** when every panel reviewer agrees on the exact same `headSha` with
`risk: low`, `decision: merge`, and no conditional caveat. Any single objection, caveat, or higher risk rating holds
the PR.

Right before each merge, re-verify on that exact `headSha`: open, not draft, required checks green, no blocking review,
and clean against current `main`.

Merge in dependency-safe order with:

```sh
gh pr merge <number> --match-head-commit <headSha>
```

using the repo's merge method (or `scripts/land.sh` where the repo requires it, such as Partsheet). Do not use `land`
here when it would update the branch and merge a newer commit than reviewers checked. Never use `--admin` unless Karchi
explicitly asks.

If a merge touches files shared with another qualifying PR in the batch, re-check that PR against the updated `main`
before merging it.

## 5. Close obsolete PRs

In his own repos close obsolete PRs without asking (section 4); a reviewer who wants the work kept makes it a
still-wanted PR (fix it into `main`, then close), never a reason to leave it open. In eSYST close only after his yes, in
foreign repos only after his explicit yes; there a reviewer's objection holds the PR. Every close needs a clear verified
reason (already superseded on `main`, duplicate, or fundamentally wrong approach).

Never close a PR just for a merge conflict or a fixable risk. Leave a brief comment following `leaving-pr-comments`
before closing.

## 6. Report

Write the final report in Slovak for Karchi. Link every PR with its verified GitHub URL. Keep it concise:

- One overview table with colored column headers (`⚪ PR`, `🔵 Repo`, `🟣 Prínos`, `🟤 Riziko`, `🟡 Verdikt`)
- **Zlúčené:** PR link, merge commit, win, and one-line reason all agreed
- **Zavreté:** PR link and exact reason (if any)
- **Otvorené (zoradené podľa prínosu a rizika):** only eSYST and foreign PRs (his own repos end with none open, except in a rank-only run); PR link, win, risk, where reviewers disagreed, and the exact fix, test,
  or decision needed to make it ready (one sentence per PR)
