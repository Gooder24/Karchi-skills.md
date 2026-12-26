#!/usr/bin/env bash
# Keeps this machine's karchi-skills the same as GitHub, both ways (Karchi, 2026-12-26: „aby všetky stroje mali dobré
# skilly“). install.sh runs it every 3 minutes. GitHub is the one source; no machine is the main one.
#
#   uloz.sh              pull; and save what somebody left here: changes nobody touched for 15 minutes are committed and
#                        pushed, forgotten commits are pushed. A conflict with GitHub goes to the branch
#                        konflikt/<machine>-<time> there, and this machine returns to main, so nothing is lost or stuck.
#   skilly-stav          one line per machine
#   skilly-stav problemy only what needs an agent, nothing when all is well (for sleduj)
#
# While the repo is public, forgotten changes are only reported: nobody has read them, so they must not be published.
set -u
[ "$(basename "$0")" = skilly-stav ] && set -- stav "$@"
R="${KS_REPO:-$HOME/.work/karchi-skills}"
S="${XDG_STATE_HOME:-$HOME/.local/state}/karchi-skills"
KLUD="${KS_KLUD:-900}"
WEB="https://github.com/Gooder24/Karchi-skills.md"
HOST="${KS_HOST:-$(uname -n)}"
export GIT_TERMINAL_PROMPT=0
g() { git -C "$R" "$@"; }

if [ "${1:-}" = tu ]; then  # this machine's line for skilly-stav
  printf '%s|%s|%s\n' "$(g rev-parse HEAD)" "$(git --no-optional-locks -C "$R" status --porcelain -uall | wc -l)" "$(cat "$S/problem" 2>/dev/null)"
  exit 0
fi

if [ "${1:-}" = stav ]; then
  len_problemy=${2:-}; tu=$(uname -n)
  g fetch -q --prune origin || { echo "GitHub neodpovedá" >&2; exit 1; }
  main=$(g rev-parse origin/main); vek=$(( $(date +%s) - $(g log -1 --format=%ct origin/main) ))
  for m in asus:asus-vivobook-x1504v x270:karchi dell:dell-latitude-e5440 e540:thinkpad-e540; do
    p='bash ~/.work/karchi-skills/self-update/uloz.sh tu'
    if [ "${m#*:}" = "$tu" ]; then o=$(bash -c "$p"); else o=$(ssh -o ConnectTimeout=8 -o BatchMode=yes "${m%%:*}" "$p" 2>/dev/null); fi
    IFS='|' read -r h n problem <<< "$o"
    if [ -z "$h" ]; then t="neodpovedá"; zle=0
    elif [ -n "$problem" ]; then t="$problem"; zle=1
    elif [ "$h" != "$main" ]; then t="iná verzia než GitHub (${h:0:7})"; zle=$(( vek > 1800 ))
    elif [ "$n" != 0 ]; then t="rozrobené súbory: $n"; zle=0
    else t="v poriadku (${h:0:7})"; zle=0; fi
    if [ "$len_problemy" != problemy ] || [ "$zle" = 1 ]; then echo "${m%%:*}: $t"; fi
  done
  g for-each-ref --format='konflikt čaká na zlúčenie: %(refname:lstrip=3)' 'refs/remotes/origin/konflikt/*'
  exit 0
fi

mkdir -p "$S"
exec 9> "$S/zamok"; flock -w 20 9 || exit 0  # the timer and a session start at once
problem() { echo "$1" > "$S/problem"; echo "<4>karchi-skills: $1" >&2; exit 0; }
dobre() { rm -f "$S/problem"; exit 0; }

# --no-write-fetch-head: a second fetch at the same moment broke `git pull` („Cannot fast-forward to multiple branches“).
g fetch -q --no-write-fetch-head origin main || { echo "<4>karchi-skills: GitHub neodpovedá" >&2; exit 0; }
stare() { [ $(( $(date +%s) - $1 )) -ge "$KLUD" ]; }
d=$(g rev-parse --absolute-git-dir)
[ -e "$d/index.lock" ] && exit 0
if [ -e "$d/MERGE_HEAD" ] || [ -d "$d/rebase-merge" ] || [ -d "$d/rebase-apply" ]; then
  stare "$(stat -c %Y "$d/HEAD")" && problem "nedokončené zlučovanie"; exit 0
fi
if [ "$(g symbolic-ref -q --short HEAD)" != main ]; then
  stare "$(stat -c %Y "$d/HEAD")" && problem "repo nie je na vetve main"; exit 0
fi

g merge -q --ff-only origin/main 2>/dev/null  # refuses when it would touch a changed file; handled below
zmeny() { git --no-optional-locks -C "$R" status --porcelain -uall; }

if [ -n "$(zmeny)" ]; then
  novy=0; mazane=0
  while IFS= read -r -d '' f; do
    if [ -e "$R/$f" ]; then t=$(stat -c %Y "$R/$f"); [ "$t" -gt "$novy" ] && novy=$t; else mazane=1; fi
  done < <(g ls-files -z -m -o -d --exclude-standard; g diff --cached --name-only --no-renames -z)
  [ "$mazane" = 1 ] && { t=$(stat -c %Y "$d/index" "$R" | sort -n | tail -1); [ "$t" -gt "$novy" ] && novy=$t; }
  stare "$novy" || exit 0  # an agent is still working on it
  n=$(zmeny | wc -l)
  # Only a clear 404 without a login means private; anything else counts as public.
  kod=${KS_WEB_KOD:-$(curl -s -m 15 -o /dev/null -w '%{http_code}' "$WEB")}
  [ "$kod" = 404 ] || problem "neuložené súbory: $n (repo je verejné, preto ich musí prečítať agent)"
  g add -A || exit 0
  zle=$(g diff --cached --name-only --diff-filter=d | grep -iE '(^|/)(\.env[^/]*|credentials[^/]*\.json|id_(rsa|ed25519)|[^/]*\.(pem|key|sqlite|db))$' | head -3 | paste -sd' ')
  g diff --cached -U0 --no-color | grep -aE '^\+' |
    grep -qaE '(^|[^A-Za-z0-9])sk-[A-Za-z0-9_-]{24,}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|AKIA[0-9A-Z]{16}|eyJ[A-Za-z0-9_-]{30,}|-----BEGIN [A-Z ]*PRIVATE KEY|xox[bp]-[A-Za-z0-9-]{10,}|[0-9]{8,10}:AA[A-Za-z0-9_-]{30,}' &&
    zle="$zle (vyzerá to na heslo alebo token)"
  while IFS= read -r -d '' f; do
    [ -f "$R/$f" ] && [ "$(stat -c %s "$R/$f")" -gt 5000000 ] && zle="$zle $f (nad 5 MB)"
  done < <(g diff --cached --name-only -z)
  if [ -n "$zle" ]; then g reset -q; problem "neuložené súbory: $n, neposlal som ich:$zle"; fi
  g commit -q -m "auto: zabudnuté zmeny z $HOST" -m "$(g diff --cached --name-only | head -20)" || { g reset -q; problem "commit zlyhal"; }
elif [ "$(g rev-list --count origin/main..HEAD)" != 0 ]; then
  stare "$(g log -1 --format=%ct)" || exit 0  # its agent pushes it itself
fi

[ "$(g rev-list --count origin/main..HEAD)" = 0 ] && dobre
if [ "$(g rev-list --count HEAD..origin/main)" != 0 ] && ! g rebase -q origin/main > /dev/null 2>&1; then
  g rebase --abort 2>/dev/null
  v="konflikt/$HOST-$(date +%Y%m%d-%H%M%S)"
  g push -q origin "HEAD:refs/heads/$v" || problem "konflikt s GitHubom a vetva $v sa neodoslala"
  # Its commits are safe on that branch; --keep refuses rather than drop an edit made this very second.
  g reset -q --keep origin/main || problem "konflikt je na vetve $v, ale stroj ostal na starej verzii"
  echo "<4>karchi-skills: konflikt, zmeny sú na vetve $v" >&2
  dobre
fi
g push -q origin HEAD:main || problem "zmeny sa nepodarilo poslať na GitHub"
dobre
