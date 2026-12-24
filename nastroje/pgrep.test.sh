#!/bin/bash
# bash nastroje/pgrep.test.sh
cd "$(dirname "$0")" || exit 1
PATH=$PWD:$PATH
fail() { echo "FAIL: $1"; exit 1; }
mark=pgrep-skuska-$$
# The loop that used to hang: the job is over, only the asking shell carries its name.
timeout 5 bash -c "while pgrep -f $mark-nic >/dev/null; do sleep 0.2; done" || fail "loop waits for itself"
timeout 5 bash -c "while pgrep -fu$(id -u) $mark-nic >/dev/null; do sleep 0.2; done" || fail "loop with -fu1000 waits for itself"
timeout 5 bash -c "while pgrep -d, -f $mark-nic >/dev/null; do sleep 0.2; done" || fail "loop with -d waits for itself"
timeout 5 bash -c "while pgrep -f -dval $mark-nic >/dev/null; do sleep 0.2; done" || fail "loop with -dval waits for itself"
timeout 5 bash -c "until [ \"\$(pgrep -fc $mark-nic)\" = 0 ]; do sleep 0.2; done" || fail "loop with -c waits for itself"
timeout 5 bash -c "until [ \"\$(pgrep -cu$(id -u) -f $mark-nic)\" = 0 ]; do sleep 0.2; done" || fail "loop with -cu1000 waits for itself"
bash -c "exec -a $mark sleep 20" & job=$!
sleep 0.3
[ "$(bash -c "pgrep -f $mark; true")" = "$job" ] || fail "the real job is not found"
[ "$(bash -c "pgrep -fc $mark; true")" = 1 ] || fail "-c"
[ "$(bash -c "pgrep -af $mark; true")" = "$job $mark 20" ] || fail "-a"
[ "$(bash -c "pgrep -nf $mark; true")" = "$job" ] || fail "-n"
[ "$(bash -c "pgrep -nu$(id -u) -f $mark; true")" = "$job" ] || fail "-nu1000"
[ "$(bash -c "pgrep -f -u$(id -un) $mark; true")" = "$job" ] || fail "-u with a name"
bash -c "pgrep -qf $mark; exit \$?" || fail "-q"
[ "$(bash -c "pgrep -d, -f $mark; true")" = "$job" ] || fail "-d"
[ "$(bash -c "pgrep -f -- $mark; true")" = "$job" ] || fail "--"
bash -c "pgrep -f -- -cat-$mark; exit \$?" && fail "a pattern after -- is taken for options"
[ "$(pgrep -P $$ -f "$mark")" = "$job" ] || fail "-P"
[ "$(pgrep -x sleep)" = "$(/usr/bin/pgrep -x sleep)" ] || fail "without -f it differs"
kill "$job"; wait "$job" 2>/dev/null
bash -c "pgrep -f $mark; exit \$?" && fail "found after the end"
echo ok
