#!/usr/bin/env bash
# Snímky histórie konverzácií s AI (T3 databázy a relácie Claude Code mimo T3) zo všetkých strojov do ~/konverzacie/t3
# na asuse, kde ich spúšťa konverzacie-snimky.timer. Claude Code svoje relácie po 30 dňoch maže, tu ostanú.
#   snimky.sh           všetky stroje
#   snimky.sh --stare   len stroje, ktorých snímka má aspoň 6 dní (denný časovač: x270 často spí)
set -euo pipefail
[ "$(uname -n)" = asus-vivobook-x1504v ] || { echo "snimky.sh beží len na asuse" >&2; exit 1; }
T="$HOME/konverzacie/t3" W="$HOME/.cache/konverzacie-snimky"
mkdir -p "$T" "$W"
STROJE="asus dell e540 x270"
on() { local h=$1; shift; if [ "$h" = asus ]; then bash -c "$*"; else ssh -o ConnectTimeout=20 "$h" "$*"; fi; }
vlakna() { sqlite3 "$1" 'select count(*) from orchestration_v2_projection_threads' 2>/dev/null || echo 0; }

# Konzistentná snímka živej T3 databázy (len číta). Menej vlákien než minulá snímka = databáza bola zmazaná
# alebo nová: minulá ostáva a nová sa uloží bokom, vždy do toho istého súboru.
snimka() {
  local h=$1 nova="$T/.t3-$1.nova.sqlite" stara="$T/t3-$1.sqlite"
  # `snimka || echo` vypína set -e, preto každý krok vracia chybu sám (nedostupný stroj = CHYBA, nie POZOR).
  rm -f "$nova"
  # BEGIN + čítanie: .backup kopíruje po kúskoch a bez otvorenej transakcie začne po každom zápise T3 odznova
  # (24. 12. sa na asuse točil 10 minút a neskončil; takto je hotový na jeden raz).
  on "$h" 'umask 077; rm -f /tmp/t3-snimka.sqlite*; timeout 900 sqlite3 "file:$HOME/.t3/userdata/statev2.sqlite?mode=ro" "BEGIN" "select 1 from orchestration_v2_projection_threads limit 1" ".backup /tmp/t3-snimka.sqlite" "COMMIT" >/dev/null' || return 1
  if [ "$h" = asus ]; then mv /tmp/t3-snimka.sqlite "$nova" || return 1
  else rsync -q "$h:/tmp/t3-snimka.sqlite" "$nova" || return 1; on "$h" 'rm -f /tmp/t3-snimka.sqlite' || true; fi
  # Snímka, ktorá sa nedá prečítať alebo je prázdna, minulú neprepíše.
  [ -s "$nova" ] && [ "$(vlakna "$nova")" -gt 0 ] || { rm -f "$nova"; return 1; }
  if [ -f "$stara" ] && [ "$(vlakna "$nova")" -lt "$(vlakna "$stara")" ]; then
    mv "$nova" "$T/t3-$h-menej-vlakien.sqlite"
    echo "POZOR $h: T3 má menej vlákien ako minulá snímka, tá ostáva; nová je v $T/t3-$h-menej-vlakien.sqlite"
  else
    mv "$nova" "$stara"; rm -f "$stara-wal" "$stara-shm"
    echo "ok $h: $(vlakna "$stara") vlákien, najnovší beh $(sqlite3 "file:$stara?mode=ro&immutable=1" 'select substr(max(requested_at),1,16) from orchestration_v2_projection_runs')"
  fi
  # Relácie Claude Code mimo T3 (priamo v termináli); Claude Code ich po 30 dňoch maže, tu ostanú.
  local list
  list=$(on "$h" 'cd ~/.claude/projects 2>/dev/null && rg -l --max-count 1 -g "*.jsonl" -g "!**/subagents/**" "\"entrypoint\":\"(cli|claude-desktop|local-agent)\"" . || true')
  if [ -n "$list" ]; then
    printf '%s\n' "$list" | sed 's|^\./||; p; s|\.jsonl$|/subagents/|' > "$W/claude-$h.list"
    local src="$h:.claude/projects/"; [ "$h" = asus ] && src="$HOME/.claude/projects/"
    mkdir -p "$T/claude-$h" && rsync -rq --files-from="$W/claude-$h.list" "$src" "$T/claude-$h/" 2>/dev/null || true
  fi
}

cerstva() { [ "${2:-}" = --stare ] && [ -n "$(find "$T/t3-$1.sqlite" "$T/t3-$1-menej-vlakien.sqlite" -mtime -6 2>/dev/null)" ]; }
# Stroje naraz: čaká sa len na najpomalší.
for h in $STROJE; do
  cerstva "$h" "${1:-}" || { snimka "$h" || echo "CHYBA $h: nedostupný alebo nečitateľný, ostáva minulá snímka ($(date -r "$T/t3-$h.sqlite" +%F 2>/dev/null || echo žiadna))"; } &
done; wait
