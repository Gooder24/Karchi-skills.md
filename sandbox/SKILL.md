---
name: sandbox
description: Run code in a throwaway microVM (smolvm on KVM) that cannot reach the machine, its keys, T3 or the tailnet, with the `sandbox` command on every machine. Use before running code nobody of ours wrote (a cloned foreign repo, its install or tests, a script or tool from the web, a package to try), for a project's clean-copy check before a push (`sandbox check`, Weft and Partsheet have a Smolfile), and when a project needs a Smolfile.
---

# sandbox

`sandbox` (`~/.local/bin/sandbox`, from `sandbox/sandbox.mts`) runs a command in a real VM with its own kernel. It
starts in about a second, and the guest takes only the memory it uses. The host folder is copied in, so nothing
the code writes comes back. The VM cannot see `~/.ssh`, `~/.claude`, `~/.t3`, gh tokens, this machine's ports or the
tailnet. smolvm installs itself on first use, into `~/.smolvm` and `~/.local/bin` without sudo.

```
sandbox check [DIR]                        the project's Smolfile on a clean copy (git-tracked and new unignored files)
sandbox run [--net|--allow HOST]... [--image IMG] [--mem MiB] [--rw] -- CMD...
sandbox shell [same options]               interactive, /bin/sh
```

- No network unless asked. `--net` opens the internet but closes the LAN, the tailnet and the host. `--allow HOST`
  opens only that host. `smolvm --net` on its own would reach asus and every Tailscale port, so never call
  `smolvm` directly for untrusted code.
- `--rw` works in the folder itself and keeps its `.git` read-only, so git hooks cannot be planted. Where a `.git`
  is a file or symlink (a worktree, a submodule) or a nested repo sits deeper, it is refused. Use it only for our
  own code; afterwards, `git diff` shows what changed.
- Outside a git repo the whole folder is copied except `.env*` files, sockets and pipes. The home folder and
  anything above it are refused.
- The default image is `debian:trixie-slim`. Others: `oven/bun:1`, `node:24`, `python:3.13`, `rust:1`.
- `sandbox` refuses to start when the machine has less memory available than the VM needs. On dell and e540
  (3.7 GB) it stays at 1.5 to 2 GB.

## When to use it

- **Foreign code** (skill `oss-prispevky`, a repo from an issue, a tool from the web): its install, build and tests
  run only in `sandbox run`, never on the host. Desktop and GUI repros stay in `oss-prispevky/desktop-vm`.
- **Before a push to a project with a Smolfile**: `sandbox check` runs the same checks as its CI, on the files git
  tracks plus new unignored ones, uncommitted changes included (commit or stash what should not go). It catches a
  missing dependency, a test that leans on an untracked file and a tool that only this machine has. It finishes in
  about 1 min (Weft) and 3 min (Partsheet) on dell, without waiting for the asus runner. A red check is red for the
  push too.

## A project's Smolfile

The Smolfile is in the repo root (TOML, [reference](https://github.com/smol-machines/smolvm/blob/main/docs/smolfile.md)).
`cmd` is the check, `init` installs system packages once (cached), and `[network] allow_hosts` lists only the
registries the check downloads from. `sandbox check` accepts only `image`, `entrypoint`, `cmd`, `env`, `workdir`,
`user`, `cpus`, `memory`, `net`, `storage`, `overlay`, `init` and `[network]` with `allow_hosts`,
`allow_host_patterns` or `allow_cidrs`; anything that could open the host (`volumes`, `[dev]`, `[auth]`,
`[secrets]`, `allow_private`, sockets) is refused, and `image` must be a registry name (smolvm would take `/…` or
`./…` as a host folder). With network on, private ranges and the tailnet stay closed.

```toml
image = "oven/bun:1"
memory = 1536
user = "bun"            # not root: root reads chmod 0 files, and tests of refused reads fail
cmd = ["sh", "-c", "bun install --frozen-lockfile && bun run check"]
init = ["apt-get update -qq && apt-get install -y -qq --no-install-recommends python3 sqlite3 >/dev/null"]

[network]
allow_hosts = ["registry.npmjs.org", "deb.debian.org"]
```

The user in the image must have the same uid as the host user (1000 on Karchi's machines), because the copy
belongs to the host user.

Removing it: `rm -rf ~/.smolvm ~/.local/share/smolvm ~/.cache/smolvm ~/.cache/sandbox ~/.local/bin/smolvm`.
`smolvm machine ls` lists VMs that are still running.
