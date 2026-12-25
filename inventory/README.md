# Prehľad dvora

What runs on Karchi's machines on a schedule or all the time, which of it calls AI and on what
subscription, and what is waiting for an update. Served on asus by the user unit `prehlad.service` at https://rerun.dvoriste.xyz/prehlad/ (behind
Cloudflare Access) and on Tailscale at https://<asus>:3443/prehlad/ (asus's Tailscale address).

- `inventory.py`: every recurring or always-on process on asus, dell, e540, x270 and the VPS (read-only).
- `updates.py`: system updates per machine and the hand-installed tools on asus against their newest release.
- `cakajuce.py`: what waits for Karchi, split into firma and osobné: open P1/P2 inbox lines, T3 threads with an unread reply or open request on every machine (`prehlad/t3-caka.py` over ssh, read-only).
- `prehlad/server.py`: reruns both (30 min and 6 h), works out the next run of each job, serves the page.
- `prehlad/farby.default.json`: project families and their colours, taken from Kalendarix where a
  calendar fits. Edits from the page land in `~/.config/prehlad/farby.json`.

Install on asus: copy `prehlad.service` below to `~/.config/systemd/user/` and
`systemctl --user enable --now prehlad`; Caddy (`~/matrix-spike/web/Caddyfile`) routes `/prehlad/*` to 127.0.0.1:3460.

```ini
[Unit]
Description=Prehľad dvora
After=network-online.target

[Service]
Environment=PATH=%h/.local/bin:/usr/local/bin:/usr/bin:/bin
ExecStart=/usr/bin/python3 %h/.work/karchi-skills/inventory/prehlad/server.py 3460
Restart=on-failure

[Install]
WantedBy=default.target
```

## Weft Automations

`automations/agent.py` collects host schedulers without modifying them; `automations/stats.py` reads live
CPU, memory, disk, temperature and per-service cgroup usage from /proc and /sys. `automations/manager.py` adds
login-free GET `/_automations/data` and `/_automations/stats` (tailnet and localhost only) to the existing server; all
POSTs are rejected. Live samples run every 5 s while the page is open, otherwise every minute, over shared SSH connections.
`GET /_automations/ai` returns the CLIProxyAPI state and the daily tokens; `dvoriste.xyz/stroje` reads both.
The Weft page lists every process directly for Ctrl+F. There are no deletion actions or extra controls.
Source/frontend deployment notes: Gooder24/weft `server/automations/README.md`.

Every five minutes the existing process refreshes a 0600 per-host cache; failures retain the previous
host data with an offline marker. Cron results without existing logs stay unknown. The integration does
not read the inbox or enable scheduled jobs. Previous mutation APIs and agent deletion code were removed.

What `/stats` and `/ai` add for `dvoriste.xyz/stroje` (state in `~/.cache/prehlad/`, so it survives a restart):

- `peaks.py`: the highest CPU and RAM of the last 24 h per host (`cpu_peak_24h`, `mem_peak_24h`).
- `proxy.py`: CLIProxyAPI state and accounts. Keys come from `~/.config/cliproxy/env` and never leave the
  process; accounts go out under a label, never as a mail address, and only whitelisted fields are passed on.
- `tokens.py`: daily tokens by model and project, counted on each machine from the Claude Code and Codex session
  logs. Only numbers are stored, no prompts or replies. OpenCode, Antigravity and claude.ai are not counted.
- `jobs.py`: heavy jobs running on asus right now (tazke, spevnik-audio, ffmpeg, OCR/import, builds).

Checks: `bun test features/prehlad-zber.test.ts`.
