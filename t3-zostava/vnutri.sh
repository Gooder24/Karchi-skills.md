# Inside the VM (sandbox run --rw). $1 = version, $2 = web | exe | check (web, then types and tests of what we changed).
# The archive goes to /work/.von.tgz: smolvm cuts a command's output at 11 MB.
# Works on the VM's own disk: the shared folder is too slow for node_modules.
set -e
export CI=1 NODE_OPTIONS=--max-old-space-size=$(awk '/MemTotal/{print int($2/1024*0.78)}' /proc/meminfo) T3CODE_TELEMETRY_CHANNEL=dev APP_VERSION="$1"
s=$(date +%s); t() { echo "## $(( $(date +%s) - s ))s $*"; }
mkdir /b; tar -C /work -cf - . | tar -C /b -xf -; cd /b
npm i -g pnpm@12.26.0 >/dev/null 2>&1
pnpm install --frozen-lockfile --filter '@t3tools/web...' --filter 't3...' --filter '@t3tools/monorepo' --filter '@t3tools/scripts...' --filter '@t3tools/oxlint-plugin-t3code...' > /tmp/i.log 2>&1 || { tail -30 /tmp/i.log; exit 1; }
t install
export PATH="$PWD/node_modules/.bin:$PWD/apps/web/node_modules/.bin:$PWD/apps/server/node_modules/.bin:$PATH"
(cd apps/web && vp build) > /tmp/w 2>&1 || { tail -30 /tmp/w; exit 1; }
t web
if [ "$2" = exe ]; then node apps/server/scripts/cli.ts build-exe > /tmp/e 2>&1 || { tail -30 /tmp/e; exit 1; }; t exe; fi
tar czf /work/.von.tgz apps/web/dist $( [ -f apps/server/dist-exe/t3 ] && echo apps/server/dist-exe/t3 )
if [ "$2" = check ]; then
  rc=0
  (cd packages/client-runtime && vp test run src/state/threadStage.test.ts src/state/threadList.test.ts src/state/threadListLayout.test.ts src/threadRowLayout.test.ts) > /tmp/t1 2>&1 & a=$!
  (cd apps/web && vp test run src/rightPanelStore.test.ts src/components/Sidebar.logic.test.ts src/components/Sidebar.drag.test.ts) > /tmp/t2 2>&1 & b=$!
  (cd packages/shared && vp test run src/sidebarRowLayout.test.ts) > /tmp/t3 2>&1 & c=$!
  wait $a || rc=1; wait $b || rc=1; wait $c || rc=1
  for f in /tmp/t1 /tmp/t2 /tmp/t3; do tail -n 45 "$f"; done; t tests
  # .zmenene: the changed files, one per line. Stock tsgo and vp check do not know the repo's effecttsgo plugin.
  effect-tsgo vp check --no-fmt $(grep -E '\.tsx?$' .zmenene) > /tmp/ty 2>&1 || { rc=1; tail -n 60 /tmp/ty; }; t types
  exit $rc
fi
