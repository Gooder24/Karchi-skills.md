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
`contacts`, `send`, `recv`, `listen`, `bench`, `flash`, `t3`, `chat`, `okno`, `app`, `sync`, `zrkadlo`, `najdi`, `auto`; `mesh` alone
prints the usage. On asus stop
`mesh-t3` first (`systemctl --user stop mesh-t3`, then `start`): only one program can hold the radio.

- `mesh flash --touch` puts MeshCore on a radio that runs any Arduino-style firmware (Meshtastic included): a
  1200-baud touch reboots it into the serial bootloader, and `dfu.mts` speaks the Nordic serial DFU itself. No
  RST button (Karchi could not find it) and no nrfutil. Then `mesh setup`.
- `mesh listen 1800` shows whether the Slovak network is in range: every packet heard, with SNR and RSSI.

## Channels and messages with people

The Mesh tab of the bar's network window on x270 (KarchiOS `karchiNet`; Karchi, 2026-12-17: „nastav to aby som si mohol
písať priamo v tom okne na tie rôzne kanály“) talks to the hub in `mesh auto` (`kanaly.mts`), which holds the radio
whenever no other program wants it. Every message that comes or goes is kept in `~/.local/state/mesh/mesh.db`, also those
that come while `mesh okno` holds the radio (writing waits until it lets go).

- Joined from the start: Public, #skauting (region `sk`, what Vzdušný skauting recommends: program.mustangy.sk/projekty/meshcore),
  #slovakia (`sk`), #zilina (`sk-za`). The rest of the network's list is in `kanal.mts` (from mesh.om3kff.sk/channels.html).
  A channel with # is open: its key is made from its name. A closed one needs its key (hex or base64).
- A region keeps a message to that region's repeaters. Nobody confirms a channel message; the repeaters heard passing it on
  are named under it, and none heard means it probably did not get far.
- One message: 160 bytes with „<radio's name>: “ before the text.
- A channel is read by real people: never a test message there. Test on a closed channel of your own between x270 and asus.
- The socket is `$XDG_RUNTIME_DIR/mesh.sock`, JSON lines. Every change comes as the whole state (`chats`, `offer`, `people`,
  `nodes`, `radio.state` on/busy/off, `open` = the messages of the chat this client opened, `error`, `done`). Commands:
  `open {chat, limit}`, `read {chat}`, `send {chat, text}`, `join {name, region?, secret?}`, `leave {chat}`,
  `person {name: id}`, `advert`.

## T3 Code over the mesh

`mesh t3 <command>` on x270 sends one command to asus and prints the reply as it arrives (up to 30 min,
`MESH_T3_WAIT=<s>`); the reply's last message ends with ■.
`mesh chat` is the same typed line by line (`q` or Ctrl-D ends it), the radio held for the whole session.

`mesh okno` is the window for it (Karchi, 2026-12-13: "urob tú aplikáciu tak isto intuitívnu [ako T3 app] s tým že
je tam taký istý throughput ako doteraz"; 2026-12-12: "v jednej aplikácii aj na ktoré nodes dočiahne", "všetky
vlákna, nie iba z asusu"). An Electron window (the system `electron`, class `karchi-mesh-chat`; without it Helium
`--app`) in the look of x270's T3: left the threads of asus, x270, dell and e540 with search, machine filter and the
nodes the radio hears, right the selected thread, below it a box to write in, as in T3. `okno.mts` serves it from
127.0.0.1 on a random port behind a random token (`--server` only prints the address); closing the window frees the
radio. `mesh app` is the same in one terminal. Both run on `relacia.mts`, so they send exactly the same radio messages:

- Sidebar as T3's (Karchi, 2026-12-13: „nezobrazuje sa to všetko tak ako má v tom side bare“): on top the threads that
  want something (done and not settled, waiting for him, failed) and the open one, each with its project, state, machine
  and model; pinned threads on top; below them the groups Pracuje, Odložené and Uzavreté, opened by a click. Search
  lists every match.
- Shortcuts are T3's own (Karchi, 2026-12-14: „totožná aplikácia čo T3 … všetky skratky … ktoré som potreboval
  prestaviť“): the window reads `~/.t3/userdata/keybindings.json` of its computer over T3's defaults
  (`okno/klavesy.mts`) and resolves them as T3 (last matching rule, `when`, `mod` = Ctrl, physical keys). Ctrl+Shift+[ ]
  and Ctrl+1–9 move between threads (holding Ctrl shows the numbers), Ctrl+[ ] back and forward, F6 the regions,
  Ctrl+B the sidebar, Ctrl+K the palette, Ctrl+F find in the thread, Ctrl+N / Ctrl+Shift+N (the open thread's project; one the radio cannot name, e.g. KarchiOS, by going on from that
  thread) / Ctrl+Alt+N new thread,
  Ctrl+Shift+M and Ctrl+1–9 in it the model, Ctrl+Shift+S settle and open the next, Ctrl+Shift+P pin, Ctrl+Z undo a
  settle, snooze or unpin, Ctrl+Shift+C copy T3's link to the thread, Escape stop a running turn, Ctrl+S stash the draft,
  Alt+↑ an undelivered message back into the box. What T3 does with files, the terminal, diffs, the preview or usage
  says „cez rádio nejde“ (the palette lists it as „len v T3“).
- Thread menu (Karchi, 2026-12-14: „ľahkým signálom settlenúť thread cez mesh“, „alebo ho snooznuť“): … in the thread
  header – Zastaviť beh, Uzavrieť / Znovu otvoriť, Pripnúť / Odopnúť, Odložiť (o hodinu, dnes o 18:00, zajtra o 8:00,
  o týždeň), Zrušiť odloženie, Archivovať, Pokračovať v novom vlákne (`^id`), Skopírovať odkaz. Over the radio
  `d <id>` (8 B) or `o <id> …`; `mesh app` has `/d`.
- Model (Karchi, 2026-12-13: „neviem switchnúť model“): picked in the composer as in T3; a new thread starts on it, an
  existing one switches over the radio (`m <id> <model>`, T3 0.1.17 `thread configure`) and its next message runs on it.
- Writing: Enter sends to the selected thread, Shift+Enter is a new line; the box shows how many bytes and radio
  messages it takes. A message on its way says „posiela sa rádiom…“, one that did not reach asus stays with
  „Skúsiť znova“ and „Zahodiť“. „Nové vlákno“ (Ctrl+N) picks the project, „Posledná odpoveď“ is `s`; a draft stays
  with its thread.
- Long replies: the window asks for the rest (`v`) by itself and adds it to the same message, with „Zastaviť“.
  Measured 2026-12-13 on 0 hops: about 300 characters every 12 s, a 2 570-character reply complete in 73 s, a
  natural question about 8 threads (490 characters) answered in 46 s, most of it the agent's own run.

- The threads come from a copy on x270, `~/.local/state/mesh/zrkadlo.json`: every thread T3 shows in its sidebar on
  each of the four machines changed in the last 30 days (no archived, subagent, delegated or side-chat threads), with
  its latest 12 messages (each cut at 6000 characters). Each machine's `mesh zrkadlo` reads them from its own T3
  database, read-only, in well under a second (the `t3` CLI only when that fails: on x270 the desktop T3 refuses a CLI
  of another version while it runs). `mesh sync` fetches all four at once over ssh, x270's own directly; a machine
  out of reach keeps its threads from the last copy and shows `!` after its time in the header. `mesh auto` refreshes
  it every 3 minutes while asus is in reach, so without internet the window shows what T3 showed until then. The whole
  history and tool output stay on their machine: at 25–30 B/s they would take hours.
- A message goes over the radio to the selected thread (`<id> <text>` for the gateway, any project; a thread of
  dell, e540 or x270 is `<id>@<stroj>`, the gateway runs `t3` there over ssh and finds the thread with that machine's
  `mesh najdi`) and the reply is added to it, marked „cez rádio“ (in `mesh app` „cez mesh“). x270's own threads are only to read in the window:
  without internet asus cannot reach x270 and their agents need the internet anyway. In `mesh app`, `/new [projekt] <text>` starts a thread, `/s` asks for the selected thread's
  last reply, `/v` for the rest of a long one, `/sync` refreshes the copy, `/q` quits. On the first entry („asus“) a
  line goes to the gateway as typed (`ls weft`, `?`). ↑↓ thread, PgUp/PgDn messages, Tab goes through all machines,
  each machine and each project. A thread of another machine than asus has its name before the title (`dell · …`).
- Nodes: who sent each packet the radio caught (LOG_RX_DATA): the last repeater of a flood packet's path, or the
  sender of an advert heard straight. Names come from adverts, the radio's contacts and the map (map.meshcore.io,
  Slovakia's repeaters and rooms, refreshed weekly into `~/.cache/meshcore/uzly.json`); a 1-byte hash shared by
  several nodes ends with „?“. `/ohlas` sends a flood advert (at most every 5 minutes): the repeater that heard it
  first is on its path when it comes back, marked „počul ťa“, so the panel shows what x270's own signal reaches.
- The header says whether asus is in reach over the internet, the radio, whether the last message reached asus and
  how old the copy is.

The Mesh tab of x270's network window (KarchiOS, karchiNet) is the hub of `mesh auto` (`kanaly.mts`, socket
`$XDG_RUNTIME_DIR/mesh.sock`, JSON lines): channels, people, his messages and what became of them. Every message from
others is a notification of the program „Mesh“, always, a click opens its chat (Karchi, 2026-12-17). Who is in range it
learns by asking (`Radio.discover`, zero hop: each repeater in direct range answers with how well it heard the radio):
when the radio comes, every 15 minutes, when the tab opens and on „Check“. The map shows the repeaters of the network
heard from in the last 30 days and the places he measured at, and opens on his surroundings (the place of this Wi-Fi, the
last one he put, else Žilina); a place is put by hand and belongs to the Wi-Fi there. asus is one of the people: what he
writes there goes to `mesh-t3`, which answers in the same chat (Karchi, 2026-12-17: „že mu môžem napísať ja“). On
the modem (`ww*`, `ppp*`) `mesh auto` fetches neither the copies of threads (3 MB) nor the list of nodes (60 MB).

Without internet it switches by itself (Karchi, 2026-12-11): `karchi-mesh-auto.service` in KarchiOS (karchi-x270)
runs `mesh auto` on x270. T3 reaches asus by ssh, so it probes `100.110.180.15:22` every 20 s. Out of reach three
times in a row (about 40 s awake; a suspend starts the count anew) with the radio plugged in: a notification
„Bez internetu – T3 ide cez mesh“ and the window „T3 cez mesh“ (`mesh okno`, also in the app launcher),
once per outage and again when the radio is plugged back in. Back in reach: „T3 je späť cez internet“; the window
stays until closed. Without the radio the window waits for it and takes it when it comes. `install.sh` restarts the
service on x270 when the meshcore code changes. `MESH_AUTO_PROBE=host:port` points the probe elsewhere (a closed
port simulates an outage, also for `mesh okno` and `mesh app`), `MESH_AUTO_RADIO=<file>` stands in for the radio.

| ⚪ Command | 🔵 Does |
|---|---|
| `?` | help |
| `ls [projekt]` | 5 newest threads: short id, ▶ running / ✓ done / ? waits / ! failed, title |
| `new [projekt] [~model] [^id[@stroj]] [%n] <text>` | new thread, its reply comes back; it is an ordinary thread in T3's sidebar (not `start --wait`, which T3 archives when it ends). `~opus`, `~sonnet`, `~haiku`, `~fable`, `~sol`, `~neon` (`modely.mts`), else Opus 5.5 High; `^id` starts it where that thread ran (its machine and project) and gives the new agent its full id; `%n` (the window's request number) comes back in the first reply, `<id>%n ✓: …`, or a refusal, `new%n: …` |
| `<id>[@stroj] <text>` | the next message to that thread (a waiting question gets it as the answer); any thread on asus, `@dell`, `@e540` or `@x270` for theirs |
| `s <id>[@stroj]` | that thread's last reply again |
| `v [id]` | the rest of a long reply |
| `d <id>[@stroj]` | settle (uzavrieť) the thread |
| `o <id>[@stroj] settle\|unsettle\|snooze <ISO time>\|unsnooze\|archive\|pin\|unpin\|stop` | organize it as T3's sidebar does, or stop its running turn. T3's CLI cannot, so a short Haiku run on the thread's machine calls `t3_thread_organize` (`t3_thread_interrupt` for stop) and archives its own thread; about 10 s; the thread's state afterwards is the answer (`<id> ✓: settle`; pin from T3's database, which `show` does not tell) |
| `m <id>[@stroj] <model>` | switch the thread's model (`opus`, `sol`… as `~model`) with `t3 thread configure`; its next message runs on it (`<id> ✓: model sol`) |

A reply about a thread starts with its id and state (`03598d ✓: …`, `9f2c1a@dell ✓: …`, `+` for the rest of a long one), so the window
files it under the thread; the messages of one reply never mix with another's.

Projects: `scratch` (default), `spotrex`, `weft`; more in `~/.config/mesh-t3/config.json` on asus
(`{"projects": {...}, "allow": [...]}` overrides the defaults in `mesh-t3.mts`). A reply is at most 3 messages
of 140 B (every one but the first starts with », so the window never takes a reply whose end got lost for the start
of the next one; it files such a reply marked „koniec sa stratil“), the rest waits for `v`. A run longer than 20 s first sends `▶ beží`; the gateway waits until the thread
is at rest (a run that waited for background work goes on as the next run), at most 30 min, then says to ask
`s <id>` later. The agent is asked to answer in 300 characters. The gateway answers only radios whose full public
key is in `allow` (the x270 radio) with commands; a message that is no command gets how well asus heard it („asus: počujem
ťa 12 dB, priamo“), so anybody can see that the radio works. Another radio it knows gets only that, at most once in 10 minutes,
and its message goes on to x270; an unknown one is logged and dropped. MeshCore direct messages are end-to-end
encrypted between the two keys. `sudo journalctl _SYSTEMD_USER_UNIT=mesh-t3.service` on asus shows every command,
every reply and every dropped sender (`journalctl --user` there reads no user journal since 29. 11.).

## What went through it, on the bar

x270's bar counts the radio beside the internet (`karchiNet`, package `karchi-net` in KarchiOS; `SUPER + I`, parts Mesh
and Throughput). `meter.mts` in the radio library reports every second to `/run/karchi-net/socket`: received bytes are the
raw packets the radio caught, sent ones are worked out from the packet layout, acknowledgements come from the radio's own
counters (`CMD_GET_STATS`). Kinds: T3 over mesh, Messages, Adverts, Heard traffic, Control. Where that socket is missing
(asus, dell, e540) nothing is counted. While no window holds the radio, `mesh auto` does, only to count: it reads no
messages and lets the radio go the moment another program asks for it (`lockRadio`, `yieldTo`). Throughput (packets of
others passed on) stays 0: companion firmware repeats only on 433.000, 869.495 and 918.000 MHz, not on the Slovak 869.618.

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
