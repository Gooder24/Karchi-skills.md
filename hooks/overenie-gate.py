#!/usr/bin/env python3
# Stop hook, wired in ~/.claude/settings.json on asus, x270, dell and e540.
# Karchi was burned again and again by "hotové" from the agent that built the change: on 7. 11. 2026 an
# audit of 343 T3 threads found him finding the breakage himself after a done-claim at least 20 times,
# while the independent verifier of the overenie skill, when it ran, caught errors the builder missed.
#
# Contract: a reply that ends a turn in which something was changed carries one line
#   Overenie: <path to overenie/.../verdikt.md or index.html written in this turn>
#   Overenie: neoverené – <what Karchi should try and what he should then see>
#   Overenie: netreba – <why: a research note, an internal file he will not use>
#   Overenie: prebieha – <what is still running>
# so he sees at a glance whether he has to look himself. Guessing done-claims from wording failed (a
# first version let "Opravené ... stará adresa už nefunguje" through), so the line is required, not
# inferred. A turn without it is sent back once. Decisions go to ~/.claude/overenie-gate.jsonl.
#
# Two more gates (Karchi, 2026-12-07): of 249 times he found a finished turn broken, 160 the agent would have
# caught by opening it and looking, and nobody planned how to check at the start of the turn.
# - Start (`overenie-gate.py plan`, PreToolUse on file edits, Claude Code and Codex): the first edit of a turn
#   waits until overenie/plan.md, written in this turn, says „Hotové keď“ and the command that will show it
#   („Overím: pozri web …“), or „netreba – <why>“.
# - End (this Stop hook): a turn that edited what he sees (UI files, the desktop) runs `pozri` after the last
#   such edit and Reads one of its screenshots, unless its plan says netreba. Sent back once, like the line.
#   Its reply then shows him the screenshots too (Karchi, 2026-12-13: „provenimi to a zobraz ako to vyzerá a
#   používa sa to v obrázkoch vždy to tak rob“): at least one Markdown image of a file on disk.
import json
import os
import re
import sys
import unicodedata
from datetime import datetime

LOG = os.environ.get("OVERENIE_GATE_LOG") or os.path.expanduser("~/.claude/overenie-gate.jsonl")

# Off since 2026-12-22, while Karchi tries the short AGENTS.md: the plan before the first edit and the verifier's yes
# before „čakám na tvoje áno“. The `Overenie:` line and the look at what he sees stay. "1" turns both on again.
STRICT = os.environ.get("OVERENIE_GATE_STRICT", "0") == "1"

EDIT_TOOLS = {"Edit", "Write", "MultiEdit", "NotebookEdit", "RemoteTrigger", "CronCreate", "CronDelete",
              "Workflow", "SendMessage", "PushNotification", "TaskStop"}
READONLY_AGENTS = {"Explore", "Plan", "claude-code-guide", "statusline-setup"}
# words in an MCP tool name (t3_thread_read, list_artifacts) that mark it as one that only looks
READONLY_MCP = {"read", "list", "get", "search", "status", "query", "guide", "wait", "capabilities",
                "describe", "snapshot", "screenshot", "find", "fetch", "resolve", "whoami", "usage",
                "profiles", "pending", "render"}
SEG = r"(?:^|[\s;&|(`'\"])(?:sudo\s+(?:-\S+\s+)*)?"
ARG = r"[^\n;|&]{0,400}?"  # bounded, so a pathological command line cannot make the regex slow
CHANGING_BASH = re.compile(
    SEG + r"(cp|mv|rm|rmdir|mkdir|touch|chmod|chown|ln|tee|truncate|patch|rsync|scp|pkill|reboot|unzip"
    r"|wrangler|live\.sh|land\.sh|nohup|systemd-run)(\s|$)"
    + r"|" + SEG + r"kill\s+(?!-0\b)\S"
    + r"|" + SEG + r"make(\s+(?!-n\b)\S|\s*$)"
    + r"|" + SEG + r"crontab\s+(?!-l\b)[-\w./~]"
    + r"|" + SEG + r"\./\S*(install|setup|deploy|land|live)\S*"
    + r"|" + SEG + r"git\s+(-[Cc]\s+(\"[^\"]*\"|'[^']*'|\S+)\s+)*(commit|push|merge|reset|rebase|checkout|switch|pull|clone"
    r"|rm|mv|add|apply|am|cherry-pick|revert|restore|worktree\s+add|branch\s+-[dDmM]|tag\s+(?!-l\b)[\w.-]"
    r"|stash(?!\s+(list|show)))"
    + r"|" + SEG + r"gh\s+(pr\s+(merge|create|edit|close|review)|issue\s+(create|close|edit|comment)|workflow\s+run"
    r"|release\s+create|repo\s+(create|edit|delete)|api\s" + ARG + r"(-X\s*(POST|PUT|PATCH|DELETE)|--method\s+(POST|PUT|PATCH|DELETE)|\s-[fF]\s))"
    + r"|" + SEG + r"systemctl\s+(--user\s+)?(--now\s+)?(start|restart|enable|disable|reload|stop|mask|daemon-reload)"
    + r"|" + SEG + r"(pm2\s+(restart|start|stop|delete|reload)|docker\s+(compose\s+)?(up|run|restart|build|rm|stop)"
    r"|(npm|pnpm|yarn|vp|bun)\s+(i|install|add|remove|publish|run\s+(build|deploy|migrate)|(run\s+)?(dev|start|serve))\b"
    r"|pip3?\s+install|uv\s+(add|pip\s+install|sync)|apt(-get)?\s+(install|remove|purge|upgrade|autoremove|dist-upgrade)"
    r"|pacman\s+-(S(?![ispg])|R|U)|yay\s+-S(?![ispg])|flatpak\s+(install|uninstall)|cargo\s+install|install\s+-\w"
    r"|hyprctl\s+(keyword|reload|dispatch\s+exec)|tailscale\s+(serve|funnel|up|set|cert)|gsettings\s+set"
    r"|loginctl\s+enable|ufw\s+(allow|deny|enable)|claude\s+mcp\s+(add|remove)|tar\s+-?\w*x|dd\s" + ARG + r"of=)"
    + r"|\bcurl" + ARG + r"(\s-X\s*(POST|PUT|PATCH|DELETE)|\s-\w*d|--data|--json|\s-F\s|--form|\s-o\s*(?!/dev/null)\S)"
    + r"|\bwget" + ARG + r"\s-O\s*(?!-|/dev/null)\S|\bfind" + ARG + r"\s-delete\b|writeFileSync|appendFileSync"
    + r"|(?i:(sqlite3|psql|mysql)\s" + ARG + r"\b(insert|update|delete|drop|alter|create)\b)|\s--apply\b|dennik\s+add"
    + r"|Stop-Process|Remove-Item|Set-Content|schtasks\s+/(Create|Delete|Change)"
    + r"|sed\s+(-\w*\s+)*-i|perl\s+-\w*i|open\([^)]{0,300}['\"][wax]b?\+?['\"]|\.write_text\(|\.write_bytes\("
    r"|json\.dump\("
    + r"|(?<![\d&>=<\-|])>>?\s*(?!/dev/|&)[~/.$\"'A-Za-z_]",
    re.M,
)
STATUS_LINE = re.compile(r"^[ \t>*_`#-]*overenie[ \t*]*[:\u2013\u2014-][ \t*]*([^\n]*)$", re.I | re.M)
# the status word must open the line: "Overenie: všetko beží a funguje" is not a status
# netreba needs a reason after a dash: "Overenie: netreba – len poznámky pre mňa"
STATUS_WORD = re.compile(r"^[`*_ ]*(neoveren\w*|prebieha|netreba(?=\s*[\u2013\u2014:-]\s*\S+\s+\S+\s+\S+))")
# a ``` or ~~~ block, closed only by the same marker it opened with
FENCE = re.compile(r"(`{3}|~{3}).*?(?:\1|$)", re.S)
FAILED_IN_REPLY = re.compile(r"(nepreslo|neda sa overit|opravene[\s,\u2013\u2014-]+(?:a\s+)?neoveren)")
# Checks of one verifier section that did not pass; its Broken / Unverified side notes the builder may leave out.
FAILED_CHECK = re.compile(r"^\s*\d+\.\s*\**(?:failed|unverifiable)", re.M)
OVERALL_FAILED = re.compile(r"^\s*overall:\s*\**(?:failed|unverifiable)", re.M)
# The verdict's own status lines (verifier-agents.md), or the older Slovak verdicts.
FAILED_IN_VERDICT = re.compile(r"(nepreslo|neda sa overit|^\s*(?:overall:|\d+\.)\s*\**(?:failed|unverifiable))", re.M)
PATH = re.compile(r"(?:[^\s`'\"()\[\]<>*,;]{0,300}/)?overenie/[^\s`'\"()\[\]<>*,;]{1,200}")
# an absolute or ~ path that contains spaces, such as ~/Obhajoba práce/overenie/verdikt.md
SPACED_PATH = re.compile(r"(?:~|/)[^\n`'\"<>*]{0,300}?/overenie/[^\n`'\"<>*]{0,200}?(?:verdikt[\w.-]*\.md|index\.html)(?=$|[\s`'\"<>*,;!?)\]]|[.:](?:$|[\s`'\"<>*)\]]))")
# verify.sh takes another verdict name as its second argument: overenie/verdikt-<topic>.md
EVIDENCE_NAME = re.compile(r"(?:verdikt(?:-[\w.-]+)?\.md|index\.html)$")
DONE_WORDS = re.compile(r"\b(hotov\w*|funguje|funguju|funkcn\w*|opraven\w*|opravil\w*|fixnut\w*|fixol|spraven\w*"
                        r"|nasaden\w*|vsetko ide|done|works|fixed)\b")
# The opening is the sentence before the **Hotové:** or **Nehotové:** heading line of AGENTS.md „Koniec odpovede“.
OPENING_END = re.compile(r"(?m)^\s*#*\s*\**(?:ne)?hotove:?\**:?\s*(?:nic(?:\s+nechyba)?\.?|[\u2013\u2014-])?\s*$")
# A Nehotové bullet that waits for Karchi's yes says „čakám na tvoje áno“ (matched on norm()ed text), and the verdict
# line that gave such a step back to him. The phrase in quotes or backticks only names the rule, so it does not count.
WAITING_ROW = re.compile(r"cakam na tvoje ano")
QUOTED = re.compile(r"\u201e[^\u201c\u201d\n]*[\u201c\u201d]|\"[^\"\n]*\"|`[^`\n]*`")
# one line per step a verifier gave back, inside its `Na schv\u00e1lenie:` list (the verdict text is norm()ed)
APPROVAL_SECTION = re.compile(r"^[ \t*_]*na schvalenie:[ \t*_]*(?:\(.*\))?[ \t]*$", re.M)
KARCHI_REFERRAL = re.compile(r"^[ \t]*-[ \t]+karchi[ \t]+[\u2013\u2014-][ \t]", re.M)
DASH = re.compile(r"\s[\u2013\u2014-]\s(?!.*\s[\u2013\u2014-]\s)")
# Karchi already reads the reply the hook sent back: a continuation that wrote it again showed him the whole
# answer twice with a note about the hook between them (28. 11. 2026, parodyproject on dell).
ONLY_THE_FIX = ("\nKarchi already sees the reply above. Do not write it again and do not tell him about this check "
                "or the verifier: write only the part that changes (the whole Nehotové list when a bullet changes) and "
                "the `Overenie:` line last.")
NOT_A_USER_TURN = ("<task-notification", "this session is being continued", "<command-", "caveat:",
                   "[system notification", "background command", "monitor \"")


def norm(s):
    return "".join(c for c in unicodedata.normalize("NFD", s.lower()) if unicodedata.category(c) != "Mn")


def log(outcome, event, **extra):
    try:
        with open(LOG, "a") as f:
            f.write(json.dumps({"ts": datetime.now().isoformat(timespec="seconds"), "outcome": outcome,
                                "session": event.get("session_id"), "cwd": event.get("cwd"),
                                "thread": os.environ.get("T3CODE_THREAD_ID"), **extra},
                               ensure_ascii=False) + "\n")
    except OSError:
        pass


def parse_ts(s):
    try:
        return datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp()
    except (AttributeError, TypeError, ValueError):
        return None


def user_text(o):
    """The text of a real message from Karchi, or None for tool results, notifications and meta lines."""
    if o.get("type") != "user" or o.get("isMeta") or o.get("isSidechain") or o.get("isCompactSummary"):
        return None
    c = (o.get("message") or {}).get("content")
    if isinstance(c, list):
        if not c or not all(isinstance(x, dict) and x.get("type") in ("text", "image") for x in c):
            return None
        c = " ".join(x.get("text", "") for x in c if x.get("type") == "text")
    if not isinstance(c, str) or norm(c.lstrip()[:40]).startswith(NOT_A_USER_TURN):
        return None
    return c


def read_turn(path):
    """(turn_start_epoch, tool_uses, final_text) since Karchi's last real message."""
    lines = []
    with open(path, encoding="utf-8", errors="replace") as f:
        for line in f:
            try:
                o = json.loads(line)
            except ValueError:
                continue
            if isinstance(o, dict):
                lines.append(o)
    if lines and lines[0].get("type") == "session_meta":
        return read_codex_turn(lines)
    start = 0
    for i, o in enumerate(lines):
        if user_text(o) is not None:
            start = i
    turn = lines[start:]
    t0 = parse_ts(turn[0].get("timestamp")) if turn else None
    tools, texts = [], []
    for o in turn:
        if o.get("type") != "assistant" or o.get("isSidechain"):
            continue
        content = (o.get("message") or {}).get("content")
        for x in content if isinstance(content, list) else []:
            if not isinstance(x, dict):
                continue
            if x.get("type") == "tool_use":
                inp = x.get("input")
                tools.append((str(x.get("name")), inp if isinstance(inp, dict) else {}))
                texts = []  # only the text after the last tool call is the reply he reads
            elif x.get("type") == "text" and isinstance(x.get("text"), str):
                texts.append(x["text"])
    return t0, tools, "\n".join(texts)


CODEX_SESSION = re.compile(r'"session_id":\s*(\d+)')
CODEX_DELEGATE = {"delegate_task", "spawn_agent", "send_message"}


def read_codex_turn(lines):
    """The same for a Codex rollout (its Stop hook, hooks.json from install.sh): the turn starts at the last
    task_started; its tools are the items Codex really ran (CommandExecution, FileChange, McpToolCall), not the
    JavaScript that called them."""
    start = 0
    for i, o in enumerate(lines):
        if o.get("type") == "event_msg" and (o.get("payload") or {}).get("type") == "task_started":
            start = i
    turn = lines[start:]
    t0 = parse_ts(turn[0].get("timestamp")) if turn else None
    tools, running, done = [], set(), set()
    for o in turn:
        p = o.get("payload") or {}
        if p.get("type") in ("custom_tool_call_output", "function_call_output"):
            out = p.get("output")
            text = out if isinstance(out, str) else " ".join(str(x.get("text", "")) for x in out or [] if isinstance(x, dict))
            running.update(CODEX_SESSION.findall(text))  # a command that yielded and kept running
        if p.get("type") == "function_call" and p.get("name") in CODEX_DELEGATE:
            tools.append(("Agent", {}))
        item = p.get("item") if o.get("type") == "event_msg" and p.get("type") == "item_completed" else None
        if not isinstance(item, dict):
            continue
        done.add(str(item.get("process_id")))
        kind, cmd = item.get("type"), item.get("command")
        if kind == "CommandExecution":
            tools.append(("Bash", {"command": cmd[-1] if isinstance(cmd, list) and cmd else str(cmd or "")}))
        elif kind == "FileChange":
            tools.append(("Edit", {}))
        elif kind == "McpToolCall" and not item.get("readOnlyHint"):
            tools.append((f"mcp__{item.get('server')}__{item.get('tool')}", {}))
    # its item comes only once it ends, after this Stop: unseen, so it counts as a change
    tools += [("Bash", {"command": f"touch  # process {pid} still running at the end of the turn"}) for pid in running - done]
    return t0, tools, ""  # Codex hands the reply over as last_assistant_message


def changed_something(tools):
    for name, inp in tools:
        if name in EDIT_TOOLS:
            return name
        if name in ("Agent", "Task") and inp.get("subagent_type") not in READONLY_AGENTS:
            return name
        if name.startswith("mcp__") and not READONLY_MCP & set(re.split(r"[_\-]", name.split("__")[-1].lower())):
            return name
        if name == "Bash" and CHANGING_BASH.search(str(inp.get("command", ""))):
            return "Bash: " + str(inp.get("command", ""))[:120]
    return None


def evidence(line, t0, cwd):
    """A verdikt.md, verdikt-<topic>.md or index.html under an overenie/ folder, non-empty and written in this turn."""
    for raw in PATH.findall(line) + SPACED_PATH.findall(line):
        if ".." in raw:
            continue
        p = os.path.expanduser(raw.rstrip(".:,;!?"))
        if not os.path.isabs(p) and isinstance(cwd, str):
            p = os.path.join(cwd, p)
        p = os.path.realpath(p)
        if not EVIDENCE_NAME.fullmatch(os.path.basename(p)) or "/overenie/" not in p or "/.claude/" in p:
            continue
        try:
            st = os.stat(p)
        except OSError:
            continue
        if os.path.isfile(p) and st.st_size > 0 and (t0 is None or st.st_mtime >= t0 - 5):
            return p
    return None


def opening(text):
    """The reply's first sentence: all of it before a Hotové / Nehotové heading, else its first 300 characters."""
    parts = OPENING_END.split(norm(text), maxsplit=1)
    return parts[0] if len(parts) > 1 else parts[0][:300]


def marked_rows(text):
    """Lines of the reply (a Nehotové bullet each, outside code fences) that mark a finding."""
    return sum(1 for line in FENCE.sub("", norm(text)).splitlines() if FAILED_IN_REPLY.search(line))


def waiting_without_referral(text, status, t0, cwd):
    """Why the reply's „čakám na tvoje áno“ bullets may not wait for Karchi yet, or "" when none or a verdict gave each back."""
    if not STRICT:
        return ""
    rows = len(WAITING_ROW.findall(QUOTED.sub("", FENCE.sub("", norm(text)))))
    if not rows:
        return ""
    ev = evidence(status, t0, cwd) if status else None
    verdict = norm(open(ev, errors="replace").read(200000)) if ev else ""
    # one verifier giving a step to Karchi is enough, so count the distinct steps of all verifiers together
    # ponytail: does not match the steps to the rows; match step texts if agents start gaming the count
    # a step is the text between "- Karchi –" and its last "– <which rule>", whatever dash each verifier typed
    referrals = len({DASH.split(KARCHI_REFERRAL.sub("", line).strip())[0].strip()
                     for part in APPROVAL_SECTION.split(verdict)[1:]
                     for line in part.split("\n#")[0].splitlines() if KARCHI_REFERRAL.match(line)})
    if referrals >= rows:
        return ""
    return (f"the reply has {rows} bullet(s) waiting for Karchi's yes („čakám na tvoje áno“), but the verdict of this turn gave only "
            f"{referrals} step(s) back to him under `Na schválenie:`. Skill overenie: he wants the run "
            "finished before he is interrupted. Put each such step into a brief under `Na schválenie:` (one line per step) "
            "and run verify.sh; each verifier answers `áno` or `Karchi – <why>`. Do every step no verifier gives to "
            "Karchi now and verify it in the next round. Keep „čakám na tvoje áno“ only for steps a verifier gave back to him, and end "
            "with the path of that verdict.")


def decide_status(event):
    if os.environ.get("OVERENIE_VERIFIER") or event.get("agent_id"):
        return None
    path = event.get("transcript_path")
    if not isinstance(path, str) or not os.path.isfile(path):
        return None
    t0, tools, text = read_turn(path)
    last = event.get("last_assistant_message")
    if isinstance(last, str) and last.strip():
        text = last
    change = changed_something(tools)
    if not change:
        return None
    lines = STATUS_LINE.findall(FENCE.sub("", text)[-4000:])
    status = lines[-1].strip()[:500] if lines else ""
    orange = waiting_without_referral(text, status, t0, event.get("cwd"))
    problem = ""
    if status:
        ev = evidence(status, t0, event.get("cwd"))
        verdict = norm(open(ev, errors="replace").read(200000)) if ev else ""
        # each verifier section checks the same list, so the one with the most failures counts, not their sum
        needed = max([len(FAILED_CHECK.findall(part)) for part in verdict.split("## overovatel")] or [0])
        if "overall:" not in verdict:  # the older Slovak shape: one finding per line that says it, not its summary
            needed = max([sum(1 for line in part.splitlines() if FAILED_IN_VERDICT.search(line)
                              and not line.lstrip("#*- ").startswith("vysledok"))
                          for part in verdict.split("## overovatel")] or [0])
            if FAILED_IN_VERDICT.search(verdict):
                needed = max(needed, 1)
        elif OVERALL_FAILED.search(verdict):
            needed = max(needed, 1)
        marked = marked_rows(text)
        if ev and needed and marked < needed:
            problem = (f"{ev} records {needed} check(s) that failed or could not be verified (in one verifier), "
                       f"but the reply marks only {marked}. One Nehotové bullet per such check, in your own words, "
                       "marked (neprešlo), (nedá sa overiť) or opravené, neoverené; no separate list of findings "
                       "(skill overenie, „Report“).")
        elif ev and not orange:
            log("pass-evidence", event, evidence=ev)
            return None
        word = STATUS_WORD.match(norm(status))
        if problem:
            pass
        elif word and word.group(1).startswith("neoveren") and DONE_WORDS.search(opening(text)):
            problem = "it says neoverené but its opening still calls the work hotové or funguje"
        elif (word or ev) and orange:
            problem = "-"  # the line itself is fine; only the bullets waiting for his yes are sent back
        elif word:
            log("pass-" + ("neoverene" if word.group(1).startswith("neoveren") else word.group(1)), event,
                status=status[:200])
            return None
    if event.get("stop_hook_active"):
        log("pass-after-block", event, status=status[:200], change=change)
        return None
    log("block-orange" if problem == "-" else "block", event, status=status[:200], change=change, opening=text[:200])
    if problem == "-":
        return {"decision": "block", "reason": "overenie-gate: " + orange + ONLY_THE_FIX}
    why = problem or ("its 'Overenie:' line neither names an overenie/…/verdikt.md written "
                      "in this turn nor starts with neoverené, netreba or prebieha" if status
                      else "it has no 'Overenie:' line")
    return {"decision": "block", "reason": ("overenie-gate: " + orange + "\nAlso: " if orange else "") + (
        f"overenie-gate: this turn changed something ({change[:80]}), but {why}. Karchi has been burned "
        "many times by 'hotové' from the agent that built the change, so every reply after a change "
        "ends with one line he can trust at a glance. Add exactly one, truthfully:\n"
        "- `Overenie: <full path to …/overenie/verdikt.md>` only after the independent verifier (skill overenie, "
        "verify.sh) wrote it in this turn;\n"
        "- `Overenie: neoverené – <what he should try and what he should then see>` when you did not "
        "or could not (then do not call it hotové or funguje anywhere in the reply);\n"
        "- `Overenie: netreba – <why, in a few words>` only when the change is nothing he will see or use;\n"
        "- `Overenie: prebieha – <what still runs>` only for work outside this thread, never for the verifier: "
        "wait for its verdict in this turn.\n"
        "Do not touch an overenie file just to pass this check." + ONLY_THE_FIX
    )}


# --- the start and end gates ---

PLAN_TOOLS = {"Edit", "Write", "MultiEdit", "NotebookEdit", "apply_patch"}
PATCH_FILE = re.compile(r"^\*\*\* (?:Add|Update|Delete) File: (.+?)\s*$", re.M)
# Files that are not the change itself: the plan and verdicts, Claude's memory, scratch space.
FREE_PATH = re.compile(r"/overenie/|/\.claude/projects/[^/]+/memory/|^/tmp/")
PLAN_DONE = re.compile(r"hotove\s+ked")
PLAN_LOOK = re.compile(r"^[\s>*_-]*(?:overim|pozriem)\s*:?\s*\S", re.M)
PLAN_SKIP = re.compile(r"netreba\s*[\u2013\u2014:-]\s*\S+\s+\S+")
# What Karchi sees: web and app UI, templates, his desktop (KarchiOS, Hyprland, Quickshell).
VISIBLE = re.compile(r"\.(?:tsx|jsx|vue|svelte|css|scss|sass|less|html?|qml|astro)$|/templates/|/karchi-os/|/\.config/(?:hypr|quickshell|waybar)/")
POZRI = re.compile(r"(?:^|[\s;&|(])pozri(?:\.ts)?\s+(?:web|x270)\b")
SHOT = re.compile(r"/pozri/[^\n]*\.png$")
PLAN_FORMAT = ("overenie/plan.md in the project folder, for example\n"
               "  Hotové keď:\n  - Ctrl+F v chate nájde slovo a skočí naň\n"
               "  Overím: pozri web https://… (then Read its shot.png), or the features/ test that shows it\n"
               "or one line `Overenie: netreba – <why: nothing he sees or uses changes>`.")


def turn_start(path):
    """Epoch of Karchi's last real message (Claude) or of the turn's task_started (Codex); None if unknown."""
    t0, codex = None, False
    with open(path, encoding="utf-8", errors="replace") as f:
        for i, line in enumerate(f):
            if i == 0 and '"session_meta"' in line[:200]:
                codex = True
            if '"task_started"' in line if codex else '"type":"user"' in line or '"type": "user"' in line:
                try:
                    o = json.loads(line)
                except ValueError:
                    continue
                if codex or user_text(o) is not None:
                    t0 = parse_ts(o.get("timestamp")) or t0
    return t0


def edited_paths(event):
    inp = event.get("tool_input")
    if event.get("tool_name") == "apply_patch":
        text = inp if isinstance(inp, str) else " ".join(v for v in (inp or {}).values() if isinstance(v, str))
        return PATCH_FILE.findall(text)
    if not isinstance(inp, dict):
        return []
    p = inp.get("file_path") or inp.get("notebook_path")
    return [p] if isinstance(p, str) else []


def plan_of(cwd, paths, t0):
    """Text of the freshest overenie/plan.md written in this turn, in cwd or above an edited file; None if none."""
    dirs = [cwd] if isinstance(cwd, str) else []
    for p in paths:
        d = os.path.dirname(p)
        while d and d != "/" and len(dirs) < 40:
            dirs.append(d)
            d = os.path.dirname(d)
    for d in dirs:
        plan = os.path.join(d, "overenie", "plan.md")
        try:
            if t0 is None or os.stat(plan).st_mtime >= t0 - 5:
                return norm(open(plan, errors="replace").read(20000))
        except OSError:
            continue
    return None


def check_plan(event):
    """PreToolUse: why this edit has to wait for a plan, or None."""
    if not STRICT or os.environ.get("OVERENIE_VERIFIER") or event.get("agent_id") or event.get("tool_name") not in PLAN_TOOLS:
        return None
    cwd = event.get("workspace_cwd") or event.get("cwd")
    paths = [os.path.normpath(os.path.join(cwd, os.path.expanduser(p))) if isinstance(cwd, str) else p
             for p in edited_paths(event)]
    if paths and all(FREE_PATH.search(p) or "/scratchpad/" in p for p in paths):
        return None
    path = event.get("transcript_path")
    t0 = turn_start(path) if isinstance(path, str) and os.path.isfile(path) else None
    plan = plan_of(cwd, paths, t0)
    if plan is not None and (PLAN_SKIP.search(plan) or PLAN_DONE.search(plan) and PLAN_LOOK.search(plan)):
        return None
    log("plan-block", event, tool=event.get("tool_name"), paths=paths[:3])
    why = "its overenie/plan.md lacks „Hotové keď“ or the `Overím:` line" if plan is not None else \
        "no overenie/plan.md was written in this turn"
    return (f"overenie-gate: before the first edit of a turn write how you will know it is done ({why}). "
            f"Karchi found 249 finished turns broken; 160 of them the agent would have caught by opening the thing "
            f"and looking, the way he does first. Write {PLAN_FORMAT}\nThen make this edit again, and say the "
            "„Hotové keď“ lines to Karchi in your reply.")


IMAGE = re.compile(r"!\[[^\]\n]*\]\(\s*<?/[^)\n]+\.(?:png|jpe?g|webp|gif)>?\s*\)", re.I)


def missing_look(event, tools, text=""):
    """Stop: why this turn has to look at what it changed for Karchi, or show it to him, or None."""
    last = None
    for i, (name, inp) in enumerate(tools):
        p = inp.get("file_path") or inp.get("notebook_path")
        if name in PLAN_TOOLS and isinstance(p, str) and VISIBLE.search(p) and not p.endswith(".md") \
                and not FREE_PATH.search(p):
            last = (i, p)
    if last is None:
        return None
    ran = looked = False
    for name, inp in tools[last[0] + 1:]:
        if name == "Bash" and POZRI.search(str(inp.get("command", ""))):
            ran = True
        elif ran and name == "Read" and SHOT.search(str(inp.get("file_path", ""))):
            looked = True
            break
    path = event.get("transcript_path")
    plan = plan_of(event.get("cwd"), [last[1]], turn_start(path) if isinstance(path, str) else None)
    if plan is not None and PLAN_SKIP.search(plan):
        return None
    if looked:
        if IMAGE.search(text):
            return None
        return ("this turn changed what Karchi sees, but the reply shows him no screenshot. Show him how it looks and "
                "how it is used, step by step, as Markdown images with absolute paths (`![what it shows](/abs/….png)`) "
                "in the Hotové bullets they prove (skill overenie, „Show it in pictures“).")
    return (f"this turn edited what Karchi sees ({last[1][-80:]}) but did not run `pozri web <url>` (`--mobil`) or "
            "`pozri x270` after that edit and Read its shot.png. Look at it the way he will (the address he uses), "
            "fix what the screenshot shows, then end the turn.")


def decide(event):
    out = decide_status(event)
    if os.environ.get("OVERENIE_VERIFIER") or event.get("agent_id") or event.get("stop_hook_active"):
        return out
    path = event.get("transcript_path")
    if not isinstance(path, str) or not os.path.isfile(path):
        return out
    _, tools, text = read_turn(path)
    last = event.get("last_assistant_message")
    look = missing_look(event, tools, last if isinstance(last, str) and last.strip() else text)
    if not look:
        return out
    log("block-look", event, look=look[:200])
    if out:
        out["reason"] = "overenie-gate: " + look + "\nAlso: " + out["reason"]
        return out
    return {"decision": "block", "reason": "overenie-gate: " + look + ONLY_THE_FIX}


def main():
    # Off since 2026-12-22 (Karchi: „overenie nechcem používať“): every gate here, in Claude Code and Codex. The wiring
    # stays, so Codex does not have to trust its hooks again. OVERENIE_GATE=1 turns it on.
    if os.environ.get("OVERENIE_GATE") != "1":
        return
    plan_mode = sys.argv[1:2] == ["plan"]
    try:
        event = json.load(sys.stdin)
        if not isinstance(event, dict):
            return
        if plan_mode:
            why = check_plan(event)
            if why and "turn_id" in event:  # Codex
                print(json.dumps({"decision": "block", "reason": why}, ensure_ascii=False))
            elif why:
                print(json.dumps({"hookSpecificOutput": {"hookEventName": "PreToolUse", "permissionDecision": "deny",
                                                         "permissionDecisionReason": why}}, ensure_ascii=False))
            return
        out = decide(event)
    except Exception:  # never break the session over this hook
        return
    if out:
        print(json.dumps(out, ensure_ascii=False))


if __name__ == "__main__":
    main()
