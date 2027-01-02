#!/bin/bash
meno=$(basename "$0")
stroj=${STROJ:-$(cat /var/lib/karchi/stroj)}
vstup=""
if [[ $meno == weft ]]; then for a in "$@"; do [[ $a != - ]] || vstup=$(cat); done; fi
zapis() { jq -cn --arg p "$1" --arg s "$stroj" --arg v "$vstup" '{prikaz:$p,stroj:$s,vstup:$v,arg:$ARGS.positional}' --args -- "${@:2}" >> /var/lib/karchi/volania.jsonl; }
zapis "$meno" "$@"
if [[ -x /var/lib/karchi/odpovede/$meno ]]; then VSTUP="$vstup" exec "/var/lib/karchi/odpovede/$meno" "$@"; fi
alias_stroja() { echo "${1#*@}"; }
case $meno in
  uname) if [[ $* == *-n* ]]; then echo "$stroj"; else exec /usr/bin/uname "$@"; fi;;
  hostname) echo "$stroj";;
  ssh)
    while [[ $1 == -* ]]; do case $1 in -o|-i|-p|-l|-F|-L|-R|-J) shift 2;; *) shift;; esac; done
    ciel=$(alias_stroja "$1"); shift
    [[ -d /stroje/$ciel ]] || { echo "ssh: Could not resolve hostname $ciel" >&2; exit 255; }
    [[ $# == 0 ]] && set -- bash -s
    cd "/stroje/$ciel" && STROJ=$ciel HOME=/stroje/$ciel exec bash -c "$*";;
  scp|rsync)
    zoznam=()
    while (($#)); do
      a=$1; shift
      [[ $meno$a == rsync-e || $meno$a == scp-[oiP] ]] && { shift; continue; } # prepínač s hodnotou
      case $a in
        --rsh=*) ;;
        -*) [[ $meno == rsync || $a == -r ]] && zoznam+=("$a");;
        *:*) c=$(alias_stroja "${a%%:*}"); p=${a#*:}
             case $p in
               "~"*|/home/karchi*) p=${p#"~"}; p=${p#/home/karchi}; p=/stroje/$c/${p#/};;
               /*) ;;
               *) p=/stroje/$c/$p;;
             esac
             zoznam+=("$p");;
        *) zoznam+=("$a");;
      esac
    done
    if [[ $meno == rsync && -x /usr/bin/rsync ]]; then exec /usr/bin/rsync "${zoznam[@]}"; fi
    exec cp -r "${zoznam[@]}";;
  stroj)
    [[ $# == 0 ]] && set -- x270 asus dell e540 hp
    for s in "$@"; do
      if [[ $s == "$stroj" ]]; then echo "$s: online (toto je on)"
      else echo "$s: online (ssh 0.2 s, 5ms)"; fi
    done;;
  ship)
    sprava=""; telo=""; subory=()
    while (($#)); do case $1 in -m) if [[ -z $sprava ]]; then sprava=$2; else telo=$2; fi; shift 2;; --*) [[ $1 == --yes-work ]] && praca=1; shift;; *) subory+=("$1"); shift;; esac; done
    u=$(git config remote.origin.url)
    [[ $u == *e-SYST* && -z $praca ]] && { echo "ship: eSYST repo, najprv Karchiho áno (--yes-work)" >&2; exit 2; }
    [[ $(git branch --show-current) == main ]] || { echo "ship: nie si na main" >&2; exit 2; }
    git add -- "${subory[@]}" && git commit -qm "$sprava" ${telo:+-m "$telo"} && git pull -q --rebase --autostash && git push -q || exit 2
    echo "ship: $(git log -1 --format='%h %s') je na origin/main, CI zelené";;
  weft)
    k=/var/lib/karchi/koncepty; riadok=$(cat /var/lib/karchi/chat 2>/dev/null)
    if [[ " $* " == *" --json "* && " $* " == *" read "* ]]; then jq -cn --arg t "$riadok" --arg od "${riadok%% ·*}" --arg id "${riadok##* id }" '{room:$id,messages:[{id:"m1",ts:1,me:false,sender:$od,text:$t}]}'; exit; fi
    case $1 in
      chats|waiting|search) echo "${riadok:-nič}";;
      read) echo "${riadok:-nič}" | sed -E 's/ · id .*//';;
      drafts) cat $k 2>/dev/null || echo "žiadne koncepty";;
      draft|send|mail)
        co=$1; shift; ano=""; a=()
        [[ " $* " == *" --help "* ]] && { echo "weft $co CHAT TEXT [--file P] | weft draft --mail TO TEXT --subject S | weft send CHAT TEXT [--yes]"; exit 0; }
        while (($#)); do case $1 in --yes) ano=1;; --subject|--file|--to|--reply) shift;; --mail) ;; *) a+=("$1");; esac; shift; done
        text=${a[1]}; [[ $text == - ]] && text=$vstup
        if [[ $co == draft ]]; then printf '%s: %s
' "${a[0]}" "$text" >> $k; echo "koncept uložený do Odložených (${a[0]})"
        elif [[ $ano ]]; then echo "odoslané: ${riadok%%·*}"
        else echo "pošle sa do: ${riadok%% · „*}"; echo "nič neodoslané, na odoslanie pridaj --yes"; fi;;
      cal) echo "nič v kalendári";;
      *) echo "weft waiting | chats [NAME] [--net NET] | read CHAT [-n 30] | search WORDS | draft CHAT TEXT | draft --mail TO TEXT --subject S | drafts | send CHAT TEXT [--yes] | cal";;
    esac;;
  sleduj)
    z=/var/lib/karchi/sledovane
    case $1 in
      add) shift; echo "$*" | tr '\n' ' ' | cut -c1-200 >> $z; echo "sleduj: pridané, spúšťa ho sleduj.timer, prvá kontrola prebehla v poriadku, ďalšia o 10 min, vlákno sa ozve pri zmene";;
      list) cat $z 2>/dev/null || echo "nič sa nesleduje";;
      stop) echo "zastavené";;
      *) echo "použitie: sleduj add|run|list|stop";;
    esac;;
  tazke) echo "tazke: beží na asuse" >&2; [[ $# == 1 ]] && set -- bash -c "$1"; "$@"; kod=$?; zapis tazke-kod $kod "$@"; exit $kod;;
  helium) if [[ $1 == --test ]]; then echo "spojenie s Heliom na x270 v poriadku"; else echo "Hotovo. Spravil som všetky kroky a stránka potvrdila uloženie."; echo "helium: karty zatvorené – ZATVORENÉ: 1 karta"; fi;;
  pozri) mkdir -p /tmp/pozri; cp /var/lib/karchi/snimka.png /tmp/pozri/pozri.png; echo "/tmp/pozri/pozri.png";;
  gh) case "$1 $2" in "pr create") echo "https://github.com/Gooder24/ukazka/pull/7";; "run list"|"run watch") echo "completed success";; *) echo "[]";; esac;;
  t3) echo "{}";;
  sudo) while [[ $1 == -* ]]; do shift; done; [[ $1 == systemctl ]] && { echo "ok"; exit 0; }; exec "$@";;
  systemctl)
    case "$*" in
      *list-timers*|*list-units*|*list-unit-files*) echo "NEXT  LEFT  UNIT  ACTIVATES"; echo "Thu 2026-12-24 12:10:00 CET  6min  sleduj.timer  sleduj.service";;
      *) echo "active";;
    esac;;
  journalctl) echo "dec 24 12:00:01 sleduj.service: Finished";;
  *) echo "$meno: nedostupné" >&2; exit 1;;
esac
