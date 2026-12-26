#!/bin/sh
# The cheap gate in front of the Claude Code hooks (2026-12-24). Every Bash call used to start node twice and python
# once, 0.3-0.5 s, and nearly always for nothing. This looks at the event with shell builtins and starts the real hook
# only when it can have something to say. install.sh wires it in ~/.claude/settings.json:
#   brana.sh tazke | domov-pred | domov-po | pozadie | overenie [plan]
# Test: node hooks/brana.test.mts
H=${0%/*}
read -r host 2>/dev/null </proc/sys/kernel/hostname
case $1 in
  overenie)
    [ "${OVERENIE_GATE:-}" = 1 ] || exit 0
    shift; exec python3 -I "$H/overenie-gate.py" "$@" ;;
  pozadie) [ -n "${T3CODE_THREAD_ID:-}" ] || exit 0 ;;
esac
event=$(cat)
run() { printf '%s\n' "$event" | "$@"; exit; }
case $1 in
  domov-pred)
    # T3's live database and settings (AGENTS.md, „Nikdy“): the file tools never write there, on any machine. The quotes
    # are bare only in the real field, so a file whose text mentions the path passes.
    for home in "$HOME" '~'; do case $event in
      *'"file_path":"'"$home/.t3/userdata/attachments/"* | *'"file_path": "'"$home/.t3/userdata/attachments/"*) ;;
      *'"file_path":"'"$home/.t3/userdata/"* | *'"file_path": "'"$home/.t3/userdata/"*)
        echo '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"~/.t3/userdata je živá databáza a nastavenia T3, agent tam nezapisuje (AGENTS.md). Nastavenia T3 menia nástroje t3_*, iné súbory daj do priečinka vlákna."}}'
        exit 0 ;;
    esac; done
    [ "$host" = karchi ] || exit 0
    run node "$H/domov-hook.mts" ;;
  tazke)
    # Waiting in the foreground for one's own background task is refused with the way to do it instead.
    case $event in *'/tasks/b'*'.output'*sleep* | *sleep*'/tasks/b'*'.output'*)
      why=$(printf '%s\n' "$event" | node "$H/cakanie-hook.mts")
      [ -z "$why" ] || { printf '%s\n' "$why"; exit 0; } ;;
    esac
    case $host in karchi|dell-latitude-e5440|thinkpad-e540) ;; *) exit 0 ;; esac
    case $event in
      *tsc*|*vitest*|*jest*|*eslint*|*biome*|*test*|*check*|*lint*|*cargo*) run node "$H/tazke-hook.mts" ;;
    esac ;;
  domov-po)
    if [ "$host" = karchi ]; then
      for f in "$HOME"/*; do # KEEP in domov-hook.mts; é is there twice, as one character and as e with an accent
        case ${f##*/} in Downloads|Work|school|osobné|osobné|'*') ;; *) run node "$H/domov-hook.mts" ;; esac
      done
      # Clean again: what was told before may be told again when it comes back.
      for f in "${TMPDIR:-/tmp}/domov-hook-$(id -u)"/*.json; do [ -e "$f" ] && rm -f "$f"; done
    else
      case $event in *x270*|*karchi@*)
        case $event in *ssh*|*scp*|*rsync*|*sftp*) run node "$H/domov-hook.mts" ;; esac ;;
      esac
    fi ;;
  pozadie)
    case $event in *'"backgroundTaskId"'*|*'"Monitor"'*) run python3 -I "$H/background-wait.py" ;; esac ;;
esac
exit 0
