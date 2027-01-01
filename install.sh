#!/usr/bin/env bash
# Installs or updates these skills on this machine: syncs the repo with GitHub and links every skill folder
# into ~/.claude/skills (and ~/.codex/skills where Codex is installed, ~/.gemini/config/skills where Antigravity
# is). Safe to run again; the karchi-skills-update.timer runs it every 3 minutes, and the SessionStart hook in
# ~/.claude/settings.json at
# the start of every session (that hook is async: the session has already read the old AGENTS.md).
# A new machine, one step after `gh auth login && gh auth setup-git`:
#   gh repo clone Gooder24/Karchi-skills.md ~/.work/karchi-skills && bash ~/.work/karchi-skills/install.sh
set -e
R="$HOME/.work/karchi-skills"
# uloz.sh: the pull, and forgotten changes of this machine saved to GitHub (Karchi, 2026-12-26).
if [ -d "$R/.git" ]; then [ -n "${KS_FRESH:-}" ] || [ ! -f "$R/self-update/uloz.sh" ] || bash "$R/self-update/uloz.sh"
else mkdir -p "$HOME/.work" && git clone -q https://github.com/Gooder24/Karchi-skills.md.git "$R"; fi
# A pull that changed this script: run the new version, not the rest of the old one bash already reads.
[ -z "${KS_FRESH:-}" ] && KS_FRESH=1 exec bash "$R/install.sh"
# A link that is already right stays: `ln -sfn` rewrote every one each run, and a run cut short left its temporary
# names (CuKedmFs) among the skills.
odkaz() { [ "$(readlink "$2")" = "$1" ] || ln -sfn "$1" "$2"; }
# The private half (Karchi, 2026-12-26: what is his or the firm's leaves the public repo): cloned beside this one and
# each of its folders linked in here, so every path stays ~/.work/karchi-skills/<folder>. git of this repo ignores the links.
P="$HOME/.work/karchi-skills-osobne"
if [ -d "$P/.git" ]; then bash "$R/self-update/uloz.sh" "$P"
else GIT_TERMINAL_PROMPT=0 timeout 60 git clone -q https://github.com/Gooder24/karchi-skills-osobne.git "$P" 2>/dev/null || echo "karchi-skills-osobne: no access"; fi
if [ -d "$P/.git" ]; then
  for d in "$P"/*/ "$P/stroje.md"; do
    d="${d%/}"; n=$(basename "$d")
    [ "$n" = features ] && continue
    [ -n "$(git -C "$R" ls-files "$n" | head -1)" ] && { echo "<4>karchi-skills: $n is in both repos" >&2; continue; }
    grep -qxF "/$n" "$R/.git/info/exclude" 2>/dev/null || { mkdir -p "$R/.git/info"; echo "/$n" >> "$R/.git/info/exclude"; }
    # What git left of the folder that used to be here (__pycache__, old notes) goes aside, not away.
    if [ -e "$R/$n" ] && [ ! -L "$R/$n" ]; then
      mkdir -p "$HOME/.cache/karchi-skills-stare" && mv "$R/$n" "$HOME/.cache/karchi-skills-stare/$n-$(date +%s)"
    fi
    odkaz "$d" "$R/$n"
  done
fi
# Antigravity reads its skills from ~/.gemini/config/skills, also before agy has made ~/.gemini/config.
if [ -d "$HOME/.gemini/antigravity-cli" ]; then mkdir -p "$HOME/.gemini/config"; fi
# A skill deleted or moved in the repo leaves a dead link; it goes too.
for t in "$HOME/.claude/skills" "$HOME/.codex/skills" "$HOME/.gemini/config/skills"; do
  for l in "$t"/*; do
    [ -L "$l" ] && [ ! -e "$l/SKILL.md" ] && case "$(readlink "$l")" in "$R"/*) rm "$l" && echo "rm $l";; esac
  done
done
# So does the link of a private folder that is gone, and the command of a deleted skill.
for l in "$R"/* "$HOME/.local/bin"/*; do
  [ -L "$l" ] && [ ! -e "$l" ] && case "$(readlink "$l")" in "$R"/*|"$P"/*) rm "$l" && echo "rm $l";; esac
done
for d in "$R"/*/; do
  [ -f "$d/SKILL.md" ] || continue
  n=$(basename "$d")
  for t in "$HOME/.claude/skills" "$HOME/.codex/skills" "$HOME/.gemini/config/skills"; do
    [ -d "$(dirname "$t")" ] || continue
    mkdir -p "$t"
    if [ -e "$t/$n" ] && [ ! -L "$t/$n" ]; then echo "SKIP $t/$n: real folder exists"; continue; fi
    odkaz "${d%/}" "$t/$n"
    echo "ok $t/$n"
  done
done
# eSYST skills (the private e-SYST/skills; Karchi 2026-11-28, after a few hours in skills/ of e-SYST/eSYSTAK): pulled
# and linked the same way, on every machine whose GitHub login may read them. Only pulled: a commit there needs
# Karchi's yes.
E="$HOME/.work/esyst-skills"
if [ ! -d "$E/.git" ]; then
  GIT_TERMINAL_PROMPT=0 timeout 60 git clone -q https://github.com/e-SYST/skills.git "$E" 2>/dev/null || echo "esyst-skills: no access"
fi
if [ -d "$E/.git" ]; then
  { timeout 30 git -C "$E" fetch -q --no-write-fetch-head origin main && git -C "$E" merge -q --ff-only origin/main; } || echo "<4>esyst-skills: git pull failed in $E" >&2
  for t in "$HOME/.claude/skills" "$HOME/.codex/skills" "$HOME/.gemini/config/skills"; do
    for l in "$t"/*; do
      [ -L "$l" ] || continue
      case "$(readlink "$l")" in
        # The eSYSTAK clone is no longer the source: its links go even while it is still on disk.
        "$HOME/.work/esystak"/*) rm "$l" && echo "rm $l";;
        "$E"/*) [ -e "$l/SKILL.md" ] || { rm "$l" && echo "rm $l"; };;
      esac
    done
  done
  for d in "$E"/*/; do
    [ -f "$d/SKILL.md" ] || continue
    n=$(basename "$d")
    # A karchi-skills skill of the same name wins; the eSYST one needs another name.
    if [ -f "$R/$n/SKILL.md" ]; then echo "<4>esyst-skills: $n is also in karchi-skills, not linked" >&2; continue; fi
    for t in "$HOME/.claude/skills" "$HOME/.codex/skills" "$HOME/.gemini/config/skills"; do
      [ -d "$(dirname "$t")" ] || continue
      mkdir -p "$t"
      if [ -e "$t/$n" ] && [ ! -L "$t/$n" ]; then echo "SKIP $t/$n: real folder exists"; continue; fi
      odkaz "${d%/}" "$t/$n"
      echo "ok $t/$n"
    done
  done
fi
[ -f "$P/install.sh" ] && . "$P/install.sh"
# skilly-stav: are these skills the same and saved on all four machines (self-update/uloz.sh).
mkdir -p "$HOME/.local/bin" && odkaz "$R/self-update/uloz.sh" "$HOME/.local/bin/skilly-stav"
# sandbox: foreign code and a project's clean check in a throwaway microVM (see sandbox/SKILL.md).
odkaz "$R/sandbox/sandbox.mts" "$HOME/.local/bin/sandbox"
# stroj: is x270/asus/dell/e540/hp up, and if not, why (agents run it before saying a machine is asleep).
odkaz "$R/stroj/stroj.mts" "$HOME/.local/bin/stroj"
# agy-limit: how much of the Antigravity limits is left (T3 no longer shows them).
odkaz "$R/antigravity/agy-limit.mts" "$HOME/.local/bin/agy-limit"
# ship and land: commit+push+CI and merge-on-green in one call (see github/SKILL.md).
odkaz "$R/github/ship.mts" "$HOME/.local/bin/ship"
odkaz "$R/github/land.mts" "$HOME/.local/bin/land"
odkaz "$R/github/pr-shots.mts" "$HOME/.local/bin/pr-shots"
# pozri: the first look at a page, a phone view or the x270 screen before saying it works.
odkaz "$R/pozri/pozri.ts" "$HOME/.local/bin/pozri"
# sleduj: watch something from a systemd user timer, the thread hears only of a change (sledovanie/SKILL.md).
odkaz "$R/sledovanie/sleduj.ts" "$HOME/.local/bin/sleduj"
# tazke: typecheck, tests and lint from x270, dell and e540 run on asus (Karchi, 2026-12-15; hook below).
odkaz "$R/tazke/tazke.mts" "$HOME/.local/bin/tazke"
# pgrep -f that does not match the shell asking (agents hung in `while pgrep -f …` on themselves; nastroje/pgrep).
odkaz "$R/nastroje/pgrep" "$HOME/.local/bin/pgrep"
# lakebed: a small page or app online on *.lakebed.app in seconds, its CLI in the sandbox on asus (lakebed/SKILL.md).
odkaz "$R/lakebed/lakebed.mts" "$HOME/.local/bin/lakebed"
# cliproxy: CLIProxyAPI on asus (Tailscale, port 8317) for Claude and ChatGPT/Codex (Karchi, 2026-12-21; OpenCode untouched).
odkaz "$R/cliproxy/nastav.mts" "$HOME/.local/bin/cliproxy-nastav"
odkaz "$R/cliproxy/cliproxy-tunel.mts" "$HOME/.local/bin/cliproxy-tunel"
odkaz "$R/cliproxy/katalog.mts" "$HOME/.local/bin/cliproxy-katalog"
# One AGENTS.md for every agent: Claude Code reads it as ~/.claude/CLAUDE.md, Codex as ~/.codex/AGENTS.md,
# Antigravity as ~/.gemini/AGENTS.md.
# A real file there is kept once as <name>.bak-<date>, then replaced by the link.
# No ~/.claude/AGENTS.md: Claude Code reads that one too, so every session carried the rules twice (2026-12-03).
[ "$(readlink "$HOME/.claude/AGENTS.md")" = "$R/AGENTS.md" ] && rm "$HOME/.claude/AGENTS.md" && echo "removed ~/.claude/AGENTS.md"
for f in "$HOME/.claude/CLAUDE.md" "$HOME/.codex/AGENTS.md" "$HOME/.gemini/AGENTS.md"; do
  [ -d "$(dirname "$f")" ] || continue
  [ "$(readlink "$f")" = "$R/AGENTS.md" ] && continue
  [ -e "$f" ] && [ ! -L "$f" ] && mv "$f" "$f.bak-$(date +%F)"
  odkaz "$R/AGENTS.md" "$f" && echo "ok $f -> AGENTS.md"
done
# Claude defaults and skills from claude.ai that Karchi does not want listed (2026-11-09).
# Skill overrides only fill missing keys, so a later change in /skills stays.
python3 -I - "$HOME/.claude/settings.json" <<'PY' || true
import json, os, sys
p = sys.argv[1]
if not os.path.exists(p): sys.exit()
s = json.load(open(p)); o = s.setdefault("skillOverrides", {}); n = len(o)
# Compaction at 350k on every machine (Karchi, 2026-11-11; off 2026-12-13, back on 2026-12-14, so the
# DISABLE_AUTO_COMPACT left from that day goes away). /autocompact or --autocompact can override per model/session.
compact_changed = s.get("autoCompactWindow") != 350000 or "DISABLE_AUTO_COMPACT" in s.get("env", {})
s["autoCompactWindow"] = 350000
s.get("env", {}).pop("DISABLE_AUTO_COMPACT", None)
for k, v in {"anthropic-skills:morning": "off", "anthropic-skills:google-workspace": "off",
             "anthropic-skills:deep-research": "off", "deep-research": "off",
             "anthropic-skills:computer-use": "user-invocable-only",
             "anthropic-skills:chrome-browser": "user-invocable-only",
             "anthropic-skills:built-in-browser": "user-invocable-only",
             # Only when he types /name: the agent never needs them on its own.
             "code-review": "user-invocable-only",
             "simplify": "user-invocable-only", "run": "user-invocable-only",
             "workflow-authoring": "user-invocable-only", "loop": "user-invocable-only",
             "schedule": "user-invocable-only", "anthropic-skills:skill-creator": "user-invocable-only",
             "anthropic-skills:xlsx": "user-invocable-only",
             # Not used: they overlap his own skills or tools he does not have.
             "anthropic-skills:brand-partner": "off", "anthropic-skills:import-memory": "off",
             "fewer-permission-prompts": "off", "plugin-authoring": "off"}.items():
    o.setdefault(k, v)
# delegate_task was denied for an hour on 2026-11-18; Karchi wants side threads back (AGENTS.md says when).
deny = s.get("permissions", {}).get("deny", [])
deny_changed = "mcp__t3-code__delegate_task" in deny
if deny_changed: deny.remove("mcp__t3-code__delegate_task")
# The Cowork plugin from claude.ai: its skills ignore skillOverrides, so the whole plugin goes off.
e = s.setdefault("enabledPlugins", {}); new_plugin = "cowork-plugin-management@synced" not in e
e.setdefault("cowork-plugin-management@synced", False)
# Claude Code deletes its transcripts after 30 days; Karchi's history of agents is kept for a year (2026-12-24).
keep_changed = s.get("cleanupPeriodDays", 0) < 365
if keep_changed: s["cleanupPeriodDays"] = 365
# The hooks go through brana.sh, which starts node or python only when the event needs it (2026-12-24: 170 -> 13 ms a
# Bash call). tazke (2026-12-15: heavy commands of x270, dell and e540 run on asus),
# domov (2026-12-17: nothing but four folders in his home on x270).
hooks = s.setdefault("hooks", {}); hooks_old = json.dumps(hooks)
D = "~/.work/karchi-skills/hooks/"; B = "sh " + D + "brana.sh "; F = "Edit|Write|MultiEdit|NotebookEdit"
# overenie: its hooks are gone (Karchi, 2026-12-26).
OFF = [c + a for c in (B + "overenie", "python3 -I " + D + "overenie-gate.py") for a in ("", " plan")]
for event, groups in list(hooks.items()):
    for g in groups: g["hooks"] = [h for h in g.get("hooks", []) if h.get("command") not in OFF]
    hooks[event] = groups = [g for g in groups if g["hooks"]]
    if not groups: del hooks[event]
    for g in groups:
        for h in g.get("hooks", []):
            h["command"] = {"python3 -I " + D + "background-wait.py": B + "pozadie",
                            "node " + D + "tazke-hook.mts": B + "tazke",
                            "node " + D + "domov-hook.mts": B + ("domov-pred" if event == "PreToolUse" else "domov-po"),
                            }.get(h.get("command"), h.get("command"))
for event, matcher, what in (("PreToolUse", "Bash", "tazke"),
                             ("PreToolUse", F, "domov-pred"), ("PostToolUse", "Bash|" + F, "domov-po")):
    groups = hooks.setdefault(event, [])
    if not any(h.get("command") == B + what for g in groups for h in g.get("hooks", [])):
        groups.append({"matcher": matcher, "hooks": [{"type": "command", "command": B + what, "timeout": 10}]})
hooks_new = json.dumps(hooks) != hooks_old
if len(o) != n or new_plugin or compact_changed or deny_changed or keep_changed or hooks_new:
    json.dump(s, open(p + ".tmp", "w"), indent=2, ensure_ascii=False); os.replace(p + ".tmp", p)
    print("ok Claude settings: auto-compact 350k, skillOverrides, delegate_task allowed, transcripts for a year, hooks")
PY
# Codex compacts at 350k too (T3's Codex accounts link their config.toml to this one).
if [ -d "$HOME/.codex" ]; then
  python3 -I - "$HOME/.codex/config.toml" <<'PY' || true
import os, re, sys
p = os.path.realpath(sys.argv[1]); line = "model_auto_compact_token_limit = 350000\n"
old = open(p).read() if os.path.exists(p) else ""
rest = [l for l in old.splitlines(True) if not re.match(r"model_auto_compact_token_limit\s*=", l)]
new = line + "".join(rest)
# Codex 0.176+ lists skills by name only, so an agent cannot tell what a skill is for (2026-12-22).
flag = "omit_skill_descriptions = false\n"
if not re.search(r"(?m)^\s*(features\.)?omit_skill_descriptions\s*=", new):
    new, n = re.subn(r"(?m)^\[features\][^\n]*\n", lambda m: m.group(0) + flag, new, count=1)
    if not n: new = new.rstrip("\n") + "\n\n[features]\n" + flag
if new != old:
    open(p, "w").write(new)  # in place, so links to it stay
    print("ok Codex config: auto-compact 350k, skill descriptions")
PY
fi
# Antigravity CLI (agy) asks before reading files outside the workspace, so a skill it picks would wait for a
# yes (and headless `agy -p` drops it). Reading the skills is always allowed.
if [ -d "$HOME/.gemini/antigravity-cli" ]; then
  python3 -I - "$HOME/.gemini/antigravity-cli/settings.json" "$HOME" <<'PY' || true
import json, os, sys
p, h = sys.argv[1], sys.argv[2]
s = json.load(open(p)) if os.path.exists(p) and os.path.getsize(p) else {}
allow = s.setdefault("permissions", {}).setdefault("allow", [])
need = [f"read_file({h}/.gemini/config/skills/)", f"read_file({h}/.work/karchi-skills/)"]
if any(r not in allow for r in need):
    allow += [r for r in need if r not in allow]
    json.dump(s, open(p + ".tmp", "w"), indent=2); os.replace(p + ".tmp", p)
    print("ok Antigravity settings: skills readable")
PY
fi
# What `pozri` saves (overenie/) stays out of every repo, so it never shows in T3's changed files or in a commit.
ign=$(git config --global --get core.excludesFile || true); ign=${ign/#\~/$HOME}
ign=${ign:-${XDG_CONFIG_HOME:-$HOME/.config}/git/ignore}
if ! grep -qx 'overenie/' "$ign" 2>/dev/null; then
  mkdir -p "$(dirname "$ign")"
  [ -s "$ign" ] && [ -n "$(tail -c1 "$ign")" ] && echo >> "$ign"
  echo 'overenie/' >> "$ign" && echo "ok $ign: overenie/"
fi
# self-update: a push reaches every machine within 3 minutes, before the next session starts.
if command -v systemctl >/dev/null && systemctl --user show-environment >/dev/null 2>&1; then
  mkdir -p "$HOME/.config/systemd/user"
  if ! cmp -s "$R/self-update/karchi-skills-update.service" "$HOME/.config/systemd/user/karchi-skills-update.service" ||
     ! cmp -s "$R/self-update/karchi-skills-update.timer" "$HOME/.config/systemd/user/karchi-skills-update.timer"; then
    cp "$R"/self-update/karchi-skills-update.{service,timer} "$HOME/.config/systemd/user/"
    systemctl --user daemon-reload
  fi
  systemctl --user is-enabled --quiet karchi-skills-update.timer 2>/dev/null ||
    { systemctl --user enable --now karchi-skills-update.timer && echo "ok karchi-skills-update.timer"; }
fi
# limit-fallback: pri 3 % zvyšku týždenného Claude limitu prepne T3 default na Codex, po resete späť.
if [ -d "$HOME/.t3/userdata" ] && command -v systemctl >/dev/null; then
  mkdir -p "$HOME/.local/bin" "$HOME/.config/systemd/user"
  odkaz "$R/limit-fallback/t3-claude-fallback" "$HOME/.local/bin/t3-claude-fallback"
  if ! cmp -s "$R/limit-fallback/t3-claude-fallback.timer" "$HOME/.config/systemd/user/t3-claude-fallback.timer"; then
    cp "$R"/limit-fallback/t3-claude-fallback.{service,timer} "$HOME/.config/systemd/user/"
    systemctl --user daemon-reload && systemctl --user enable --now t3-claude-fallback.timer && echo "ok t3-claude-fallback.timer"
  fi
fi
# limit-vlakno: vlákno, ktorému dôjde limit, pokračuje iným modelom (Karchi, 2026-12-20); časovač mu založí až `add`.
[ -d "$HOME/.t3/userdata" ] && mkdir -p "$HOME/.local/bin" && odkaz "$R/limit-fallback/limit-vlakno.ts" "$HOME/.local/bin/limit-vlakno"
# t3-mena: inštancie T3 sa volajú podľa mailu účtu, „eSYST“ (@esyst.sk) alebo „Môj“ (Karchi, 2026-12-18).
if [ -d "$HOME/.t3/userdata" ]; then
  mkdir -p "$HOME/.local/bin"
  odkaz "$R/t3-mena/t3-mena.mts" "$HOME/.local/bin/t3-mena"
  bash -lc 'command -v bun >/dev/null || exit 0; bun "$0"' "$R/t3-mena/t3-mena.mts" ||
    echo "<4>t3-mena failed: run t3-mena --skontroluj" >&2
fi
# agy-usage: len na x270 dával T3 limity Antigravity pre každý účet (zdroj „Antigravity“ v usageLimitSources T3).
# Od 2026-12-14 ich T3 číta sám (`agy usage --json` cez agy-guard), takže služba beží, len kým ten zdroj v T3
# ešte je: po jeho odstránení v Nastaveniach T3 ju ďalší beh vypne a zmaže.
# Only jq's exit 1 (the source is gone) turns it off: missing jq or settings that cannot be read (a half-written file,
# exit 2 or more, also after a first false) keep the service.
agy_usage_source() { jq -e '.usageLimitSources.antigravity.url // "" | test(":3779")' "$HOME/.t3/userdata/settings.json" >/dev/null 2>&1; echo $?; }
if [ "$(uname -n)" = karchi ] && command -v systemctl >/dev/null && [ "$(agy_usage_source)" = 1 ]; then
  if [ -e "$HOME/.config/systemd/user/agy-usage.service" ]; then
    systemctl --user disable --now agy-usage.service 2>/dev/null
    rm -f "$HOME/.config/systemd/user/agy-usage.service"
    systemctl --user daemon-reload && echo "ok agy-usage.service vypnutá (limity Antigravity číta T3 sám)"
  fi
elif [ "$(uname -n)" = karchi ] && command -v systemctl >/dev/null; then
  mkdir -p "$HOME/.config/systemd/user"
  if ! cmp -s "$R/antigravity/agy-usage.service" "$HOME/.config/systemd/user/agy-usage.service" ||
     ! systemctl --user is-enabled -q agy-usage.service 2>/dev/null; then
    cp "$R/antigravity/agy-usage.service" "$HOME/.config/systemd/user/"
    systemctl --user daemon-reload && systemctl --user enable --now agy-usage.service && echo "ok agy-usage.service"
  fi
fi
# opencode-nastav: OpenCode začína najsilnejším bezplatným modelom a T3 ukazuje jeho denný limit (Karchi, 2026-12-20).
# Limit počíta pre všetky stroje opencode-limit na asuse.
if [ -d "$HOME/.t3/userdata" ]; then
  bash -lc 'command -v bun >/dev/null || exit 0; bun "$0"' "$R/opencode-zadarmo/nastav.mts" ||
    echo "<4>opencode-nastav failed: bun $R/opencode-zadarmo/nastav.mts" >&2
fi
if [ "$(uname -n)" = asus-vivobook-x1504v ] && command -v systemctl >/dev/null; then
  unit="$HOME/.config/systemd/user/opencode-limit.service"
  if ! cmp -s "$R/opencode-zadarmo/opencode-limit.service" "$unit" || [ "$R/opencode-zadarmo/limit.mts" -nt "$unit" ]; then
    mkdir -p "$HOME/.config/systemd/user" && cp "$R/opencode-zadarmo/opencode-limit.service" "$unit"
    systemctl --user daemon-reload && systemctl --user enable -q opencode-limit.service &&
      systemctl --user restart opencode-limit.service && echo "ok opencode-limit.service"
  fi
fi
# limit-ping: len na asuse drží 5-hodinové okná Claude a Codex účtov za sebou v plánovaných časoch.
if [ "$(uname -n)" = asus-vivobook-x1504v ] && command -v systemctl >/dev/null; then
  mkdir -p "$HOME/.local/bin" "$HOME/.config/systemd/user"
  odkaz "$R/limit-ping/limit-ping" "$HOME/.local/bin/limit-ping"
  if ! cmp -s "$R/limit-ping/limit-ping.service" "$HOME/.config/systemd/user/limit-ping.service" ||
     ! cmp -s "$R/limit-ping/limit-ping.timer" "$HOME/.config/systemd/user/limit-ping.timer"; then
    cp "$R"/limit-ping/limit-ping.{service,timer} "$HOME/.config/systemd/user/"
    systemctl --user daemon-reload && systemctl --user enable --now limit-ping.timer && echo "ok limit-ping.timer"
  fi
fi
# disk-strazca: koľko miesta ostáva na / a kde sa míňa, len hlási (riadok „disk“ v karchi-doctor na každom stroji);
# denný beh s prehľadom priečinkov a riadkom v inboxe pri WARN/FAIL len na asuse.
mkdir -p "$HOME/.local/bin" && odkaz "$R/disk-strazca/disk-strazca.ts" "$HOME/.local/bin/disk-strazca"
if [ "$(uname -n)" = asus-vivobook-x1504v ] && command -v systemctl >/dev/null; then
  mkdir -p "$HOME/.config/systemd/user"
  if ! cmp -s "$R/disk-strazca/disk-strazca.service" "$HOME/.config/systemd/user/disk-strazca.service" ||
     ! cmp -s "$R/disk-strazca/disk-strazca.timer" "$HOME/.config/systemd/user/disk-strazca.timer" ||
     ! systemctl --user is-enabled -q disk-strazca.timer 2>/dev/null; then
    cp "$R"/disk-strazca/disk-strazca.{service,timer} "$HOME/.config/systemd/user/"
    systemctl --user daemon-reload && systemctl --user enable --now disk-strazca.timer && echo "ok disk-strazca.timer"
  fi
fi
# upratovac: na každom stroji s T3 denne vyprázdni priečinky vlákien, v ktorých sa 3 dni nepracovalo (Karchi, 2026-12-31).
if [ -d "$HOME/.t3/scratch" ] && command -v systemctl >/dev/null; then
  mkdir -p "$HOME/.config/systemd/user"
  odkaz "$R/upratovac/upratovac.ts" "$HOME/.local/bin/upratovac"
  if ! cmp -s "$R/upratovac/upratovac.service" "$HOME/.config/systemd/user/upratovac.service" ||
     ! cmp -s "$R/upratovac/upratovac.timer" "$HOME/.config/systemd/user/upratovac.timer"; then
    cp "$R"/upratovac/upratovac.{service,timer} "$HOME/.config/systemd/user/"
    systemctl --user daemon-reload && systemctl --user enable --now upratovac.timer && echo "ok upratovac.timer"
  fi
fi
# t3-links: len na asuse každý deň obnoví T3 prepojenia medzi strojmi, kým nevypršia (30-dňové tokeny T3 neobnovuje).
if [ "$(uname -n)" = asus-vivobook-x1504v ] && command -v systemctl >/dev/null; then
  mkdir -p "$HOME/.local/bin" "$HOME/.config/systemd/user"
  odkaz "$R/t3-links/t3-links" "$HOME/.local/bin/t3-links"
  if ! cmp -s "$R/t3-links/t3-links.service" "$HOME/.config/systemd/user/t3-links.service" ||
     ! cmp -s "$R/t3-links/t3-links.timer" "$HOME/.config/systemd/user/t3-links.timer" ||
     ! systemctl --user is-enabled -q t3-links.timer 2>/dev/null; then
    cp "$R"/t3-links/t3-links.{service,timer} "$HOME/.config/systemd/user/"
    systemctl --user daemon-reload && systemctl --user enable --now t3-links.timer && echo "ok t3-links.timer"
  fi
fi
# t3-zostava: len na asuse pripraví pre appku T3 na x270 Karchiho úpravy vzhľadu, keď tam pribudne nová verzia.
if [ "$(uname -n)" = asus-vivobook-x1504v ] && command -v systemctl >/dev/null; then
  odkaz "$R/t3-zostava/t3-zostava" "$HOME/.local/bin/t3-zostava"
  if ! cmp -s "$R/t3-zostava/t3-zostava.service" "$HOME/.config/systemd/user/t3-zostava.service" ||
     ! cmp -s "$R/t3-zostava/t3-zostava.timer" "$HOME/.config/systemd/user/t3-zostava.timer" ||
     ! systemctl --user is-enabled -q t3-zostava.timer 2>/dev/null; then
    cp "$R"/t3-zostava/t3-zostava.{service,timer} "$HOME/.config/systemd/user/"
    systemctl --user daemon-reload && systemctl --user enable --now t3-zostava.timer && echo "ok t3-zostava.timer"
  fi
fi
# dvor-ci: len na delli rozdeľuje CI úlohy všetkých repozitárov (runs-on: dvor) na najvoľnejší z e540, dell, asus (github/SKILL.md).
if [ "$(uname -n)" = dell-latitude-e5440 ] && command -v systemctl >/dev/null; then
  mkdir -p "$HOME/.local/bin" "$HOME/.config/systemd/user"
  odkaz "$R/github/dvor-ci/dvor-ci.mts" "$HOME/.local/bin/dvor-ci"
  # A new version of the dispatcher's code restarts it; a job already running keeps its runner.
  v=$(cat "$R"/github/dvor-ci/{dvor-ci.mts,vyber.ts,dvor-ci.service} | sha256sum)
  if [ "$v" != "$(cat "$HOME/.config/dvor-ci.verzia" 2>/dev/null)" ] ||
     ! systemctl --user is-enabled -q dvor-ci.service 2>/dev/null; then
    cp "$R/github/dvor-ci/dvor-ci.service" "$HOME/.config/systemd/user/"
    systemctl --user daemon-reload && systemctl --user enable dvor-ci.service && systemctl --user restart dvor-ci.service &&
      echo "$v" > "$HOME/.config/dvor-ci.verzia" && echo "ok dvor-ci.service"
  fi
fi
# konverzacie-snimky: len na asuse raz za týždeň snímky T3 databáz všetkých strojov do ~/konverzacie/t3 (konverzacie/snimky.sh).
if [ "$(uname -n)" = asus-vivobook-x1504v ] && command -v systemctl >/dev/null; then
  mkdir -p "$HOME/.config/systemd/user"
  if ! cmp -s "$R/konverzacie/konverzacie-snimky.service" "$HOME/.config/systemd/user/konverzacie-snimky.service" ||
     ! cmp -s "$R/konverzacie/konverzacie-snimky.timer" "$HOME/.config/systemd/user/konverzacie-snimky.timer"; then
    cp "$R"/konverzacie/konverzacie-snimky.{service,timer} "$HOME/.config/systemd/user/"
    systemctl --user daemon-reload && systemctl --user enable --now konverzacie-snimky.timer && echo "ok konverzacie-snimky.timer"
  fi
fi
# Codex: domov-hook in every Codex home, trusted (hooks/codex-hooks.mts). A login shell, because bun
# and codex live in mise or vite-plus paths that the timer's PATH lacks.
bash -lc 'command -v bun >/dev/null && command -v codex >/dev/null || exit 0; bun "$0"' "$R/hooks/codex-hooks.mts" ||
  echo "<4>codex-hooks failed: run bun $R/hooks/codex-hooks.mts" >&2
# codex-unlock: po zlyhanom Codex ťahu (limit) pustí konverzáciu, aby išla prepnúť na iný Codex účet.
if [ -d "$HOME/.t3/userdata" ] && command -v systemctl >/dev/null; then
  mkdir -p "$HOME/.local/bin" "$HOME/.config/systemd/user"
  odkaz "$R/codex-unlock/t3-codex-unlock" "$HOME/.local/bin/t3-codex-unlock"
  if ! cmp -s "$R/codex-unlock/t3-codex-unlock.service" "$HOME/.config/systemd/user/t3-codex-unlock.service"; then
    cp "$R/codex-unlock/t3-codex-unlock.service" "$HOME/.config/systemd/user/"
    systemctl --user daemon-reload && systemctl --user enable --now t3-codex-unlock.service && echo "ok t3-codex-unlock.service"
  fi
fi
# cliproxy: služba CLIProxyAPI na asuse (len keď existuje lokálny config.yaml mimo gitu) a nastavenie klientov
# (Claude, Codex keď má v proxy účet, T3 hub) všade, kde je lokálny ~/.config/cliproxy/env.
if [ "$(uname -n)" = asus-vivobook-x1504v ] && [ -s "$HOME/.config/cliproxyapi/config.yaml" ] && command -v systemctl >/dev/null; then
  unit="$HOME/.config/systemd/user/cliproxyapi.service"
  if ! cmp -s "$R/cliproxy/cliproxyapi.service" "$unit" || ! systemctl --user is-enabled -q cliproxyapi.service 2>/dev/null; then
    mkdir -p "$HOME/.config/systemd/user" && cp "$R/cliproxy/cliproxyapi.service" "$unit"
    systemctl --user daemon-reload && systemctl --user enable -q cliproxyapi.service &&
      systemctl --user restart cliproxyapi.service && echo "ok cliproxyapi.service"
  fi
  # Katalóg modelov: oficiálny + Claude modely, ktoré v ňom ešte nie sú (cliproxy/katalog.mts).
  bash -lc 'command -v bun >/dev/null || exit 0; bun "$0"' "$R/cliproxy/katalog.mts" ||
    echo "<4>cliproxy-katalog failed: bun $R/cliproxy/katalog.mts" >&2
fi
if [ -s "$HOME/.config/cliproxy/env" ]; then
  bash -lc 'command -v bun >/dev/null || exit 0; bun "$0"' "$R/cliproxy/nastav.mts" ||
    echo "<4>cliproxy-nastav failed: bun $R/cliproxy/nastav.mts" >&2
fi
