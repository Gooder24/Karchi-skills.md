---
name: meshcore
description: Karchi's MeshCore LoRa radios (Seeed XIAO nRF52840 + Wio-SX1262 on USB of asus and x270) and T3 Code over them, with the `mesh` command. Use when he talks about the mesh, MeshCore, LoRa, the radio or antenna on asus or x270, controlling T3 over the mesh, flashing or setting up a radio, or what the mesh can carry.
---

# MeshCore radios

Two Seeed XIAO nRF52840 + Wio-SX1262 kits (AliExpress, December 2026), one on USB of each machine, on MeshCore
companion USB firmware 1.19.0 and the Slovak network settings (869.618 MHz, 62.5 kHz, SF7, CR5, since 8. 8. 2026;
mesh.om3kff.sk, 868.sk).

| ⚪ Machine | 🔵 Radio name | 🟣 Public key | 🟤 Role |
|---|---|---|---|
| asus | CE216F02 | `ce216f0242236736…441cbaf3` | `mesh-t3.service` owns it, answers T3 commands |
| x270 | 0B01CDBE | `0b01cdbed0ddcc25…46386259` | `mesh t3 …` client |

Both machines give the radio `/dev/meshcore`, keep it out of USB autosuspend (it hangs otherwise, 2026-12-11) and
let the user open it without sudo: x270 through karchi-os `packages/karchi-x270` (udev rule + TLP `USB_DENYLIST`),
asus through `/etc/udev/rules.d/70-meshcore.rules` (a copy is here: `sudo cp 70-meshcore.rules /etc/udev/rules.d/`).

## mesh

`mesh` (every machine, node) talks to the radio on this machine's USB: `info`, `setup [name]`, `advert`,
`contacts`, `send`, `recv`, `listen`, `bench`, `flash`, `t3`, `chat`, `auto`; `mesh` alone prints the usage. On asus stop
`mesh-t3` first (`systemctl --user stop mesh-t3`, then `start`): only one program can hold the radio.

- `mesh flash --touch` puts MeshCore on a radio that runs any Arduino-style firmware (Meshtastic included): a
  1200-baud touch reboots it into the serial bootloader, and `dfu.mts` speaks the Nordic serial DFU itself. No
  RST button (Karchi could not find it) and no nrfutil. Then `mesh setup`.
- `mesh listen 1800` shows whether the Slovak network is in range: every packet heard, with SNR and RSSI.

## T3 Code over the mesh

`mesh t3 <command>` on x270 sends one command to asus and prints the reply as it arrives (up to 30 min,
`MESH_T3_WAIT=<s>`); the reply's last message ends with ■.
`mesh chat` is the same typed line by line (`q` or Ctrl-D ends it), the radio held for the whole session.

Without internet it switches by itself (Karchi, 2026-12-11): `karchi-mesh-auto.service` in KarchiOS (karchi-x270)
runs `mesh auto` on x270. T3 reaches asus by ssh, so it probes `100.110.180.15:22` every 20 s. Out of reach three
times in a row (about 40 s awake; a suspend starts the count anew) with the radio plugged in: a notification
„Bez internetu – T3 ide cez mesh“ and a foot window „T3 cez mesh“ (`app-id karchi-mesh-chat`) with `mesh chat`,
once per outage and again when the radio is plugged back in. Back in reach: „T3 je späť cez internet“; the window
stays until closed. In the window a line goes right away and replies print when they come, so `q` always works;
without the radio it waits for it and sends then. `MESH_AUTO_PROBE=host:port` points the probe elsewhere (a closed
port simulates an outage), `MESH_AUTO_RADIO=<file>` stands in for the radio.

| ⚪ Command | 🔵 Does |
|---|---|
| `?` | help |
| `ls [projekt]` | 5 newest threads: short id, ▶ running / ✓ done / ? waits / ! failed, title |
| `new [projekt] <text>` | new thread, its reply comes back; it is an ordinary thread in T3's sidebar (not `start --wait`, which T3 archives when it ends) |
| `<id> <text>` | the next message to that thread (a waiting question gets it as the answer) |
| `s <id>` | that thread's last reply again |
| `v [id]` | the rest of a long reply |

Projects: `scratch` (default), `spotrex`, `weft`; more in `~/.config/mesh-t3/config.json` on asus
(`{"projects": {...}, "allow": [...]}` overrides the defaults in `mesh-t3.mts`). A reply is at most 3 messages
of 140 B, the rest waits for `v`. A run longer than 20 s first sends `▶ beží`; the gateway waits until the thread
is at rest (a run that waited for background work goes on as the next run), at most 30 min, then says to ask
`s <id>` later. The agent is asked to answer in 300 characters. The gateway answers only radios whose full public
key is in `allow` (the x270 radio); others are logged and dropped. MeshCore direct messages are end-to-end
encrypted between the two keys. `sudo journalctl _SYSTEMD_USER_UNIT=mesh-t3.service` on asus shows every command,
every reply and every dropped sender (`journalctl --user` there reads no user journal since 29. 11.).

## What it carries (measured 2026-12-11, radio to radio, 0 hops)

- A 160 B message is delivered with its ack in about 0.98 s, a 40 B one in about 0.6 s: about 160 B/s in a burst.
- The EU sub-band allows 10 % airtime, so sustained traffic is about 25–30 B/s. Each repeater hop adds about
  a second and the chance of a lost message.
- A message whose learned route is gone (one side moved, a repeater went down) is not lost: `sendText` forgets the
  route and floods it once (tested with a fake route through a repeater that does not exist: 12.7 s, then the
  route was learned again).

## Reaching the network

The Slovak network around Žilina is dense (map.meshcore.dev, 2026-12-11: SK-ZA-Vlky, -Obchodna, -UNIZA-Test,
-Zavodie, -Borova, -Rosinky, -Svedernik, SK-KM-Neslusa, all on the Slovak preset). Repeaters stay quiet unless
they pass something on (the network asks for one flood advert per 47 h), so a silent `mesh listen` alone does not
prove the radio is out of reach; a flood advert (`mesh advert --flood`) is answered by every repeater in reach
passing it on. From asus with the stock antenna (2026-12-11) neither 30 minutes of listening nor a flood advert
brought anything: asus needs an 868 MHz antenna by a window or outside (U.FL/IPEX to SMA-female pigtail and an
SMA-male antenna, not RP-SMA).

`mesh-t3` looks for the network by itself: until it hears a packet a repeater passed on, it sends a flood advert
when it starts (the radio plugged back in, at most one an hour) and once a day. The first such packet sets
`network.heard` in `~/.local/state/mesh-t3/state.json` (`since`, `hops`, and 5 min later `heardFrom`, the contacts
heard), and the `sleduj` watch `mesh-siet` on asus then wakes the T3 thread "X270 Mesh Access via External
Antenna", which tells Karchi and ends the watch.

`mesh setup` also sets what the network asks of clients (mesh.om3kff.sk/settings.html): 2-byte path hashes and
multi acks.
