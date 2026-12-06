#!/usr/bin/env bash
# Sets a machine up to take CI jobs from dvor-ci (runs-on: dvor), under the user github-ci, which has no Docker
# and no sudo and cannot reach the tailnet, so a CI job cannot become root here or on another machine.
#   dvor-runner.sh <asus|dell|e540>            set it up, or refresh the runner to GitHub's latest release
#   dvor-runner.sh --remove <asus|dell|e540>   take it away; jobs then go to the other machines
# It installs a runner template in /var/lib/github-ci/dvor/runner and the launcher /usr/local/lib/github-runner/dvor-job,
# which dvor-ci calls with sudo: each job runs in its own copy of the template as the transient unit dvor-ci-<name>,
# deleted when the job ends. See them: systemctl list-units 'dvor-ci-*' on the machine, or `dvor-ci stav`.
set -euo pipefail

remove=
[ "${1:-}" = --remove ] && { remove=1; shift; }
stroj=${1:?usage: dvor-runner.sh [--remove] <asus|dell|e540>}
case $(uname -n) in
  asus-vivobook-x1504v) tu=asus ;; dell-latitude-e5440) tu=dell ;; thinkpad-e540) tu=e540 ;; *) tu= ;;
esac
if [ "$stroj" != "$tu" ]; then
  exec ssh "$stroj" bash -s -- ${remove:+--remove} "$stroj" <"$0"
fi

user=github-ci
home=/var/lib/$user
base=$home/dvor
job=/usr/local/lib/github-runner/dvor-job

if [ -n "$remove" ]; then
  for u in $(systemctl list-units 'dvor-ci-*' --no-legend --plain | awk '{print $1}'); do sudo systemctl stop "$u"; done
  sudo rm -rf "$base" "$job"
  echo "dvor-ci on $stroj removed; the user $user and the hook reject-forks.sh stay"
  exit
fi

# The same hook as asus-runner.sh: it lives outside $home, where CI jobs cannot replace it.
hook=/usr/local/lib/github-runner/reject-forks.sh
sudo install -d -o root -g root -m 755 "${hook%/*}"
sudo tee "$hook" >/dev/null <<'EOF'
#!/bin/sh
# Job-started hook of every runner on asus: a pull request from a fork is someone else's code,
# so it fails here (the workflows send such jobs to GitHub's own machines).
exec python3 - "$GITHUB_EVENT_PATH" <<'PY'
import json, sys
event = json.load(open(sys.argv[1]))
pr = event.get("pull_request")
if pr and ((pr.get("head") or {}).get("repo") or {}).get("full_name") != event["repository"]["full_name"]:
    sys.exit("A pull request from a fork does not run on asus; route it to a GitHub-hosted runner.")
PY
EOF
sudo chmod 755 "$hook"

id "$user" >/dev/null 2>&1 ||
  sudo useradd --system --create-home --home-dir "$home" --shell /bin/bash "$user"
sudo chmod 700 "$home"

url=$(curl -fsSL https://api.github.com/repos/actions/runner/releases/latest |
  python3 -c 'import json,sys; print(next(a["browser_download_url"] for a in json.load(sys.stdin)["assets"] if a["name"].startswith("actions-runner-linux-x64-") and a["name"].endswith(".tar.gz")))')
# tool: Node, Go and the like that setup-* actions download, kept for the next job (each job's own folder is deleted);
# caches of Go, npm and pnpm stay in the home of github-ci, as for the older runners.
sudo -u "$user" mkdir -p "$base/jobs" "$base/tool"
if [ "$(sudo cat "$base/runner/.version" 2>/dev/null)" != "$url" ]; then
  sudo rm -rf "$base/runner.new"
  sudo -u "$user" mkdir "$base/runner.new"
  curl -fsSL "$url" | sudo -u "$user" tar -xz -C "$base/runner.new"
  echo "$url" | sudo -u "$user" tee "$base/runner.new/.version" >/dev/null
  sudo rm -rf "$base/runner" && sudo mv "$base/runner.new" "$base/runner"
fi

sudo tee "$job" >/dev/null <<EOF
#!/bin/sh
# dvor-job <name>: runs one GitHub Actions job (its JIT runner config on stdin) as $user in a fresh copy of the runner.
# Called by dvor-ci (github/dvor-ci in Karchi-skills.md) through sudo; written by dvor-runner.sh.
set -eu
name=\$1
case \$name in dvor-*) ;; *) echo "dvor-job: bad name" >&2; exit 2 ;; esac
case \$name in *[!a-z0-9-]*) echo "dvor-job: bad name" >&2; exit 2 ;; esac
dir=$base/jobs/\$name
# A runner of that name still running (or its folder) is left alone: mkdir is the lock, and only a launch that
# created the folder cleans it up.
if systemctl is-active -q "dvor-ci-\$name" || ! runuser -u $user -- mkdir "\$dir" 2>/dev/null; then
  echo "dvor-job: \$name already exists" >&2; exit 1
fi
trap 'rm -rf "\$dir"' EXIT
runuser -u $user -- cp -a $base/runner/. "\$dir"
runuser -u $user -- sh -c 'umask 077; cat > "\$1/.jit"' sh "\$dir"
# The config goes to the runner in its environment, not its arguments: /proc/<pid>/cmdline is readable by every
# user, the environment only by github-ci. The file is gone before the runner starts.
# No tailnet: Tailscale SSH trusts the machine, not the user, so a job could log in to the other machines as Karchi.
# Neither its addresses nor tailscaled's socket (tailscale ssh/nc dial for the caller), and nothing that starts a
# process outside this unit: no setuid helper such as crontab, no system D-Bus (polkit on asus lets any user turn on
# linger and so get a systemd --user of its own), and no other process of github-ci (this launcher's own steps, the
# older asus runners), whose /proc/<pid>/root would show the hidden sockets again.
systemd-run --quiet --collect --unit "dvor-ci-\$name" --uid $user --gid $user \\
  -p WorkingDirectory="\$dir" -p RuntimeMaxSec=3h -p Nice=10 -p ExecStopPost="/bin/rm -rf \$dir" \\
  -p IPAddressDeny=100.64.0.0/10 -p IPAddressDeny=fd7a:115c:a1e0::/48 -p InaccessiblePaths=/run/tailscale \\
  -p InaccessiblePaths=/run/dbus \\
  -p NoNewPrivileges=yes -p PrivatePIDs=yes \\
  -E HOME=$home -E LANG=C.UTF-8 -E ACTIONS_RUNNER_HOOK_JOB_STARTED=$hook -E RUNNER_TOOL_CACHE=$base/tool \\
  /bin/sh -c 'ACTIONS_RUNNER_INPUT_JITCONFIG=\$(cat .jit); rm .jit; export ACTIONS_RUNNER_INPUT_JITCONFIG; exec ./run.sh'
trap - EXIT
EOF
sudo chmod 755 "$job"
echo "$stroj takes dvor-ci jobs (runner $(basename "$url"))"
