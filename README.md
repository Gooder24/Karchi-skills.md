# Karchi skills

Personal skills for Claude, Codex and Antigravity. Each folder with a `SKILL.md` is one skill; the other folders are the
hooks, services and commands listed below.

[`AGENTS.md`](AGENTS.md) holds Karchi's rules for every agent on every machine; `install.sh` links it as
`~/.claude/CLAUDE.md`, `~/.codex/AGENTS.md` and `~/.gemini/AGENTS.md`. Keep it under 24,000 bytes: Antigravity cuts
off the rest. The details of machines, accounts and hosting are in `stroje.md` of the private half.

## Two repositories

- This one is public and general: how agents work, on any project.
- `Gooder24/karchi-skills-osobne` is private: what is only Karchi's (messages, accounts, taste, accounting, school, trips,
  disks, the machines). `install.sh` clones it to `~/.work/karchi-skills-osobne` and links each of its folders in here, so
  `~/.work/karchi-skills/<folder>` is the path of both. Without access to it the rest installs as before.
- The company's skills are in the private `e-SYST/skills`.

[`self-update/uloz.sh`](self-update/uloz.sh) keeps both the same on every machine.

## Requirements

- `bash`, `git`, `curl` and `gh` (the GitHub command line tool) for the install.
- Python 3 for the hooks, the tests and `check-docs.py`.
- Node.js 18 or later for the `avoid-ai-design` detector and its test.

## Quick start

On a machine with Claude Code or Codex, signed in to GitHub (`gh auth login && gh auth setup-git`):

```sh
gh repo clone Gooder24/Karchi-skills.md ~/.work/karchi-skills && bash ~/.work/karchi-skills/install.sh
```

This links the skills into `~/.claude` and `~/.codex` and edits their settings files on the machine it runs on.
The [Claude Code](#claude-code) section says what it does.

## Skills

| Skill | What it does |
|-------|---------|
| [`ukazka`](ukazka/SKILL.md) | Every demo of a feature or UI: one clickable HTML page in the product's real look with made-up data, shown in the thread, later the spec and starting code for production; why it beats a screenshot, GIF or video in tokens |
| [`lakebed`](lakebed/SKILL.md) | The `lakebed` command: a throwaway page or small app with shared data on a public `*.lakebed.app` address in seconds, for showing something quickly outside the thread |
| [`prezentacie`](prezentacie/SKILL.md) | Every presentation: outline, three style previews he picks from, checks before showing; the look from `frontend-slides`, the content from `academic-pptx`, both vendored inside it |
| [`github`](github/SKILL.md) | How to write commits, pull requests and comments on GitHub |
| [`oss-prispevky`](oss-prispevky/SKILL.md) | Contributing to other people's open-source projects: project choice by measured merge rates, AI policies, bugs reproduced in desktop VMs (`desktop-vm/dvm.sh`), PRs with proof and a merge chance, a Slovak explanation he defends himself |
| [`skusky`](skusky/README.md) | Not a skill: evals of `AGENTS.md` and the skills. Small tasks from mistakes Karchi had to correct, run in a closed sandbox with one command, checked by code; run them after changing a rule or a description |
| [`zadanie`](zadanie/SKILL.md) | Turns a short ask into a goal file with checks the agent runs itself, so a task runs for an hour or a night without his feedback |
| [`overenie`](overenie/SKILL.md) | Off since 2026-12-22, `install.sh` does not link it. Verification he can trust: checks fixed before the work, run by a fresh verifier, with evidence and a log of misses |
| [`sandbox`](sandbox/SKILL.md) | The `sandbox` command: foreign code and a project's clean-copy check (`Smolfile`) in a throwaway microVM (smolvm) that cannot reach the machine, its keys or the tailnet |
| [`citacka`](citacka/SKILL.md) | The `citacka` command: a transcript of what the Orca screen reader says on a page, a README or a command's output, for screen reader checks |
| [`android`](android/SKILL.md) | The Android emulator on asus (Pixel 8, Android 15) that agents drive and Karchi watches in T3's Device panel: mobile Chrome, PWAs, APKs, phone screenshots |
| [`frontend-design`](frontend-design/SKILL.md) | Anthropic's guide to distinctive UI: subject, type and colour decided before code |
| [`avoid-ai-design`](avoid-ai-design/SKILL.md) | Catalog of AI-design tells and `scripts/detect.mjs`, which finds them in code; `taste` runs it on every user interface (UI) before Karchi sees it |
| [`council`](council/SKILL.md) | Review by Opus 5.5, Sol 6.2 (high), DeepSeek V4.1 Flash (OpenCode, free first) and Gemini 4 Neon (medium), on another machine when this one cannot run a member |
| [`full-send`](full-send/SKILL.md), [`full-stop`](full-stop/SKILL.md), [`catch-up`](catch-up/SKILL.md) | From [tstack](https://github.com/t3dotgg/tstack) (MIT, `LICENSE-tstack`), adapted to his rules (full-send verifies with `overenie`, full-stop adds screenshots, babysit-pr defers to AGENTS.md (Hermes, which watched his PRs, is off since 2026-12-06), catch-up answers in plain words for someone who forgot the thread) |
| [`pr-sweep`](pr-sweep/SKILL.md) | Batch PR triage adapted from Theo's `pr-sweep`: scores win and shipping risk separately via the `council` panel, merges unanimous low-risk PRs only where Karchi's repo rules allow it (`--match-head-commit`), and audits closed or foreign PRs rank-only |

## Hooks

Scripts in `hooks/` are not skills; `install.sh` wires them into `~/.claude/settings.json` through
[`brana.sh`](hooks/brana.sh), which starts the real hook only when it can have something to say. The two in the example
below are first added by hand on the machines named in the table.

| Hook | What it does |
|------|---------|
| [`cakanie-hook.mts`](hooks/cakanie-hook.mts) | Every machine, in a T3 thread. `PreToolUse` on `Bash`: refuses to wait longer than a minute in the foreground for the agent's own background task, whose end comes by itself |
| [`background-wait.py`](hooks/background-wait.py) | asus only. `PostToolUse` on `Bash\|Monitor`: in a T3 thread, each background task reminds the agent to call `t3_background_wait`, so the thread stays in Working instead of showing Done ([pingdotgg/t3code#25585](https://github.com/pingdotgg/t3code/issues/25585)) |
| [`overenie-gate.py`](hooks/overenie-gate.py) | Off since 2026-12-22 (`OVERENIE_GATE=1` turns it on). asus, x270, dell, e540, in Claude Code and Codex (Codex: [`codex-hooks.mts`](hooks/codex-hooks.mts), run by `install.sh`, writes `hooks.json` in every Codex home and trusts it). `Stop`: a turn that changed something must end with an `Overenie:` line (a fresh evidence file under `overenie/`, or neoverené, netreba, prebieha); otherwise it is sent back once. A reply with a „čakám na tvoje áno“ bullet (waiting for his yes) is sent back once too, unless the verdict gave that step back to Karchi. Decisions go to `~/.claude/overenie-gate.jsonl`; `overenie/audit.py` reports them with Karchi's complaints per week |

Wiring:

```json
"PostToolUse": [{ "matcher": "Bash|Monitor", "hooks": [{ "type": "command",
  "command": "sh ~/.work/karchi-skills/hooks/brana.sh pozadie", "timeout": 5 }] }],
"Stop": [{ "hooks": [{ "type": "command",
  "command": "sh ~/.work/karchi-skills/hooks/brana.sh overenie", "timeout": 10 }] }]
```

## Services

`install.sh` installs these as systemd user units on every machine that runs T3.

| Service | What it does |
|---------|---------|
| [`limit-fallback`](limit-fallback/t3-claude-fallback) | Every 10 min: at 3 % of the weekly Claude limit left, switches T3's default model to the newest model of Codex Infowork (Sol before Astra) (Môj when limit-ping saw Infowork's week used up), and back to the newest Opus after the reset |
| [`opencode-zadarmo`](opencode-zadarmo/limit.mts) | OpenCode starts with its strongest free model on every machine, and T3's limits show how much of its free daily limit is used (one pool for all machines at home, estimated from OpenCode's own history; served by asus) |
| [`limit-vlakno`](limit-fallback/limit-vlakno.ts) | `limit-vlakno add <thread id>`: when that T3 thread's usage limit runs out, it goes on with Astra 6.3 on the eSYST Codex, then its one saved reset when the week is used up, then Gemini Neon Môj and Karel; ends by itself after 7 days or once the thread is archived |
| [`limit-ping`](limit-ping/limit-ping) | asus only: one tiny request per 5-hour window keeps the Claude and Codex usage windows back to back at planned times |
| [`t3-links`](t3-links/t3-links) | asus only, five times a day: links again each pair of T3 environments whose 30-day token has 7 days or less left or that is broken |
| [`disk-strazca`](disk-strazca/disk-strazca.ts) | asus only, daily at 6:45: room left on `/` and where it goes (`~/.t3/scratch`, `~/.t3`, `~/.cache`, `~/.local/share`, allocated blocks), into `~/.local/state/disk-strazca/`; on WARN (below 20 G or 10 % free) or FAIL (below 5 G or 5 %) one inbox line. Deletes nothing. `disk-strazca riadok` is the line "disk" in `karchi-doctor` on every machine |
| [`codex-unlock`](codex-unlock/t3-codex-unlock) | Every 3 s: when a Codex turn fails (usually the usage limit), stops that account's idle app-server so the thread can switch to another Codex account without "open in another Codex client". `journalctl --user -u t3-codex-unlock` shows each stop; `t3-codex-unlock --dry-run` shows what it would stop |

## Commands and pages

| Folder | What it does |
|---------|---------|
| [`stroj`](stroj/stroj.mts) | `stroj [x270\|asus\|dell\|e540]`: is a machine up, and if not, why; agents run it before calling a machine asleep |
| [`antigravity`](antigravity/agy-guard.mts) | `agy-guard`: T3 runs Antigravity through it, so only the models in `ALLOWED` are offered and accepted; T3 reads the limits of each Antigravity account through it (`agy usage --json`, Gemini only). [`agy-ucet`](antigravity/bin/agy-ucet) `moj|karel` runs agy from the command line on one T3 account (Neon on Karel when Môj is at its limit). [`agy-usage`](antigravity/agy-usage.mts) on x270 served them before T3 did and goes away once its source is removed in T3 |

## Third-party skills

`frontend-design` is `skills/frontend-design` from [anthropics/skills](https://github.com/anthropics/skills)
(commit ca45fc4, 2026-10-28, Apache-2.0, `LICENSE.txt` kept). `avoid-ai-design` is
[funboy322/avoid-ai-design](https://github.com/funboy322/avoid-ai-design) without its README, docs and
examples (commit 2b7c718, v0.4.0, MIT, `LICENSE` kept). `prezentacie/frontend-slides` is
[zarazhangrui/frontend-slides](https://github.com/zarazhangrui/frontend-slides) without its README, `.gitignore`,
`.claude-plugin`, `plugins` copy, `bold-template-pack/README.md` and `scripts/deploy.sh` (commit 9906a34,
2026-06-23, MIT, `LICENSE` kept); `scripts/export-pdf.sh` is changed: its server listens only on
127.0.0.1 and serves only the deck's folder, it uses `/usr/bin/chromium` when there is one instead of
downloading a browser, and it no longer opens the PDF. `prezentacie/academic-pptx` is [Gabberflast/academic-pptx-skill](https://github.com/Gabberflast/academic-pptx-skill)
without its README and PDF (commit 9f2b703, 2026-07-14, MIT, `LICENSE` kept; the `license` line of its
frontmatter said Proprietary and is corrected). In both, `SKILL.md` is renamed to `GUIDE.md`, so no agent lists them as skills of their own, the `description` starts with a pointer to
`prezentacie` and a note under the title says what `prezentacie` overrides. To update one, copy the same files from upstream
again. Parts of `AGENTS.md` are translated and adapted from T3 Code's `AGENTS.md`
([pingdotgg/t3code](https://github.com/pingdotgg/t3code), MIT, `LICENSE-t3code`). The detector needs Node 18+ (asus, dell and x270 have it; e540 does not).

## One-off skills

Playbooks that were used once and worked. `install.sh` does not link them, so they do not load into every
session. When the situation comes back, link the one you need:

```sh
ln -s ~/.work/karchi-skills/one-off/ntfs-dirty-flag ~/.claude/skills/
```

| Skill | Used for |
|-------|---------|
| [`ntfs-dirty-flag`](one-off/ntfs-dirty-flag/SKILL.md) | External NTFS (Windows file system) disk that Linux mounts only read-only: check the hardware, back up the metadata, rehearse `ntfsfix` on a copy, repair, verify (2026-10) |

## Claude Code

The [quick start](#quick-start) command clones the repo to `~/.work/karchi-skills` and links every skill into
`~/.claude/skills` (and `~/.codex/skills` if Codex is installed). Installed on x270, asus, dell, e540 and the
VPS (virtual private server). `install.sh` sets up `karchi-skills-update.timer` (systemd user timer in
[`self-update/`](self-update/)), which runs it again every 3 minutes, so a pushed change reaches every machine
before its next session; `systemctl --user list-timers karchi-skills-update.timer` shows the last run.

GitHub is the one source and no machine is the main one. The same run ([`uloz.sh`](self-update/uloz.sh)) also sends
the other way: commits somebody forgot to push, and, in the private half, changes nobody touched for 15 minutes.
Changes that clash with GitHub go to a branch `konflikt/<machine>-<time>` and the machine returns to `main`, so
nothing is lost and no machine stays behind. In this public half forgotten changes are only reported, never
published unread. `skilly-stav` prints the state of all four machines, `skilly-stav problemy` only what needs an agent.

A
`SessionStart` hook in `~/.claude/settings.json` runs it too, but asynchronously, after the session has read
AGENTS.md. It also puts `overenie/` in the global
gitignore, so verification files never show in T3's changed files or in a commit:

```json
"SessionStart": [{ "hooks": [{ "type": "command", "async": true, "timeout": 30,
  "command": "GIT_TERMINAL_PROMPT=0 timeout 20 bash ~/.work/karchi-skills/install.sh >/dev/null 2>&1 || true" }] }]
```

## Claude on the web (claude.ai) and in the desktop app

Paste the content of `AGENTS.md` into the project instructions or into your personal preferences.

## Testing

Run these from the repository root:

```sh
node --test avoid-ai-design/scripts/detect.test.mjs
python3 .github/scripts/check-docs.py
```

## Accessibility

[ACCESSIBILITY.md](ACCESSIBILITY.md) says what the repository checks, how to report a barrier, and what has not been tested yet. The Markdown check runs on every pull request or push that changes Markdown, see [the workflow](.github/workflows/accessibility.yml).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

MIT, see [LICENSE](LICENSE). The third-party skills keep their own licenses, see [Third-party skills](#third-party-skills); the
skills from tstack are under [`LICENSE-tstack`](LICENSE-tstack).
