#!/usr/bin/env node
// mesh: the MeshCore radio on this machine's USB (Seeed XIAO nRF52840 + Wio-SX1262, companion USB firmware).
// See SKILL.md. On asus the radio belongs to mesh-t3.service: stop it before using `mesh` there.
import { execFile, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { app } from "./app.mts";
import { okno } from "./okno.mts";
import { flash } from "./dfu.mts";
import { Hub, Store, type News } from "./kanaly.mts";
import { PROBE, openGateway, reachable, type Gateway } from "./klient.mts";
import { MAX_TEXT, PUSH, Radio, findRadio, hex, lockRadio, relayHops } from "./radio.mts";
import { refreshDirectory } from "./uzly.mts";
import { findThread, snapshot, sync } from "./zrkadlo.mts";
const FIRMWARE =
  "https://github.com/meshcore-dev/MeshCore/releases/download/companion-v1.19.0/Xiao_nrf52_companion_radio_usb-v1.19.0-a292187.zip";

const USAGE = `mesh info                     radio, firmware, frequency, contacts
mesh setup [name]             Slovak network settings (869.618 MHz, 62.5 kHz, SF7, CR5, 2-byte path hashes,
                              multi acks), optional name
mesh advert [--flood]         announce this radio in direct range (0 hops), or through every repeater
mesh contacts                 known radios
mesh send <name|key> <text>   a direct message, waits for its delivery ack
mesh recv [s]                 print direct messages for s seconds (default 60)
mesh listen [s]               every packet heard, with SNR and RSSI (default 60)
mesh bench <name|key> [n] [B] n messages of B bytes (10 × 160), delivery time and B/s
mesh flash [zip] [--touch]    MeshCore companion USB firmware (default ${FIRMWARE.split("/").at(-1)});
                              --touch reboots a running app into the bootloader first
mesh t3 <command>             T3 Code on asus over the radio (mesh t3 ? for help)
mesh chat                     mesh t3 typed line by line, the radio held for the whole session
mesh app                      one terminal window: the threads of asus, x270, dell and e540 (from the copy, also offline),
                              messages over the radio, the nodes the radio hears
mesh okno [--server]          the same as a window like T3 (Electron): threads left, the thread right, a box to write
                              in; --server only serves the page and prints its address
mesh sync                     copy every machine's threads here for mesh app (needs internet)
mesh zrkadlo [--since iso]    this machine's threads changed since then as JSON (what mesh sync fetches)
mesh najdi <short id>         this machine's thread with that short id (what the gateway asks other machines)
mesh auto                     x270 service: the mesh channels for the bar's network window, keeps the copy fresh, opens
                              mesh okno when asus is out of reach`;

const [cmd, ...args] = process.argv.slice(2);
const fail = (msg: string): never => {
  console.error(`mesh: ${msg}`);
  process.exit(1);
};

const open = async () => {
  const radio = await Radio.open();
  const self = await radio.start();
  return { radio, self };
};

const findContact = async (radio: Radio, who: string) => {
  const contacts = await radio.contacts();
  const w = who.toLowerCase();
  const hit = contacts.filter((c) => c.key.startsWith(w) || c.name.toLowerCase() === w);
  if (hit.length !== 1) fail(hit.length ? `"${who}" matches ${hit.length} contacts` : `no contact "${who}" (mesh contacts; the other side runs mesh advert)`);
  return hit[0]!;
};

// Errors (no radio, radio in use, no reply) are one line, not a stack trace; MESH_DEBUG=1 shows the frames.
const oneLine = (e: unknown) => fail(e instanceof Error ? e.message : String(e));
process.on("uncaughtException", oneLine);
process.on("unhandledRejection", oneLine);

const seconds = (s: string | undefined, d: number) => (s ? Number(s) : d) * 1000;


// mesh chat: the window mesh auto opens. A line goes to the gateway right away and replies are printed when they come,
// so the prompt never waits for a reply (q always works, and a late reply cannot pass for the next one's). Without the
// radio (unplugged, or held by another program) it says so and takes the radio again once it can.
const chat = async () => {
  const rl = createInterface({ input: process.stdin, output: process.stdout, prompt: "t3> " });
  let lineOpen = false; // a reply piece ended inside a line, so the prompt is not drawn under it yet
  const print = (piece: string) => {
    const text = piece.replace(/^»/, ""); // » starts the next piece of the same reply
    process.stdout.write(lineOpen ? text : `\r\x1b[K${text}`);
    lineOpen = !(text.endsWith("\n") || text.endsWith("■"));
    if (!lineOpen) {
      if (text.endsWith("■")) process.stdout.write("\n");
      rl.prompt(true);
    }
  };
  let t3: Gateway | undefined;
  let lastError = "";
  const take = async () => {
    for (;;) {
      try {
        const g = await openGateway(print);
        g.radio.onClose(() => {
          if (t3 !== g) return;
          t3 = undefined;
          g.radio.close(); // the lock is this process's own until closed
          print("mesh: rádio sa odpojilo, čakám, kým ho znova zapojíš…\n");
          taking = take();
        });
        t3 = g;
        if (lastError) print("mesh: rádio je znova pripojené.\n");
        lastError = "";
        return;
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (msg !== lastError) print(`mesh: ${msg}; skúšam znova…\n`);
        lastError = msg;
        await new Promise((r) => setTimeout(r, 3000));
      }
    }
  };
  let taking = Promise.resolve();
  // A command typed while the radio is away (or still opening) goes once the radio is back.
  const sendLine = (command: string): Promise<void> =>
    t3 ? t3.send(command).then((err) => { if (err) print(`mesh: ${err}\n`); }) : taking.then(() => sendLine(command));
  const quit = () => { t3?.radio.close(); process.exit(); };
  // Anything else unexpected: say it and keep the window until Enter, so it is read.
  const fatal = (e: unknown) => {
    rl.removeAllListeners("line");
    rl.removeAllListeners("close");
    process.stdout.write(`\nmesh: ${e instanceof Error ? e.message : String(e)}\nEnter zavrie okno.\n`);
    rl.once("line", () => process.exit(1));
    rl.once("close", () => process.exit(1));
  };
  process.off("uncaughtException", oneLine);
  process.off("unhandledRejection", oneLine);
  process.on("uncaughtException", fatal);
  process.on("unhandledRejection", fatal);
  console.log("T3 na asuse cez mesh rádio (bez internetu). Píš príkazy bez „mesh t3“:");
  console.log("  ls [projekt] · new [projekt] <text> · <id> <text> · s <id> · v [id] · ? pomoc · q koniec");
  console.log("Odpoveď končí ■ a príde, keď príde: jedna správa ide asi sekundu, práca vlákna môže trvať minúty.");
  rl.on("close", quit);
  rl.on("line", (line) => {
    const command = line.trim();
    if (command === "q" || command === "exit") quit();
    if (command && !t3 && lastError) print("mesh: rádio nie je pripojené, príkaz odíde, keď bude.\n");
    if (command) void sendLine(command);
    if (!lineOpen) rl.prompt();
  });
  taking = take();
  await taking;
  rl.prompt();
};

// mesh auto (x270, karchi-mesh-auto.service): every 20 s it tries asus over the tailnet (T3 reaches it by ssh,
// MESH_AUTO_PROBE=host:port, default asus:22; MESH_AUTO_RADIO=<path> instead of /dev/meshcore). In reach: the copy of
// asus's threads is refreshed every 3 minutes and the node names weekly. Out of reach three times in a row (about 40 s
// awake) with the radio plugged in: a notification and the mesh app window, once per outage and again when the radio
// is plugged back in. Back in reach: a notification.
const notify = (title: string, body: string) =>
  execFile("notify-send", ["-a", "T3 cez mesh", "-i", "network-wireless-disconnected", title, body], () => {});

// A message on the mesh: its own program name, the shell shows those (KarchiOS, dms-settings.jq). A click opens the chat.
// After a longer silence the radio hands over many at once: more than 3 in one chat are one notification.
const announce = (news: News[], open: (chat: string) => void) => {
  const plain = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  for (const [chat, list] of Map.groupBy(news, (n) => n.chat)) {
    const last = list.at(-1)!;
    const shown = list.length > 3 ? [{ who: "", text: `${list.length} nových správ, posledná: ${last.text}` }] : list.map((n) => ({ who: n.kind === "person" ? "" : `${n.sender || "niekto"} · `, text: n.text }));
    for (const { who, text } of shown)
      execFile("notify-send", ["-a", "Mesh", "-i", "mail-message-new", "--action=default=Otvoriť", who + last.name, plain(text)], { timeout: 600_000 }, (_, out) => { if (out.trim() === "default") open(chat); });
  }
};

const chatWindowOpen = () => {
  try {
    const clients = JSON.parse(execFileSync("hyprctl", ["clients", "-j"], { encoding: "utf8" })) as { class: string }[];
    return clients.some((c) => c.class === "karchi-mesh-chat");
  } catch { return false; }
};

// The radio is held in the background while no other program wants it: the hub (kanaly.mts) keeps its messages, sends
// his from the Mesh tab of the bar's network window, and what goes through is counted for the bar (meter.mts).
const messages = async () => {
  const hub = new Hub(new Store());
  hub.onNews = (news) => announce(news, (chat) => hub.show(chat));
  for (let failed = ""; ; await new Promise((r) => setTimeout(r, 5000))) {
    if (!existsSync("/dev/meshcore")) continue;
    const gone = Promise.withResolvers<void>();
    let radio: Radio | undefined;
    try {
      radio = await Radio.open("/dev/meshcore", () => { radio?.close(); gone.resolve(); });
      radio.onClose(() => gone.resolve());
      await Promise.race([hub.attach(radio), gone.promise]);
      failed = "";
      await gone.promise;
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e);
      if (!/iný program/.test(why) && why !== failed) console.error(`radio: ${failed = why}`);
    }
    hub.detach();
    radio?.close();
  }
};

// On the modem every megabyte costs his credit: no copies of threads and no list of nodes (60 MB) then.
const onModem = () => {
  try { return /\bdev (ww|ppp)/.test(execFileSync("ip", ["route", "get", "1.1.1.1"], { encoding: "utf8" })); } catch { return false; }
};

const auto = async () => {
  const step = 20_000;
  void messages();
  let misses = 0, onMesh = false, radioWas = false, last = Date.now(), synced = 0, syncing = false;
  for (;;) {
    const up = await reachable(PROBE);
    if (up && !syncing && Date.now() - synced > 3 * 60_000 && !onModem()) {
      syncing = true;
      sync().then(() => { synced = Date.now(); }, (e: Error) => console.error(`sync: ${e.message}`)).finally(() => { syncing = false; });
      refreshDirectory().catch((e: Error) => console.error(`node names: ${e.message}`));
    }
    // A suspend shows as a long gap (the wall clock runs on): the network needs a moment after it, so count anew.
    const now = Date.now();
    if (now - last > step + 10_000) misses = 0;
    last = now;
    misses = up ? 0 : misses + 1;
    const radio = existsSync(process.env.MESH_AUTO_RADIO ?? "/dev/meshcore");
    if (up && onMesh) {
      onMesh = false;
      notify("T3 je späť cez internet", "Okno T3 cez mesh môžeš zavrieť.");
    } else if (misses >= 3 && radio && (!onMesh || !radioWas)) {
      if (!onMesh) notify("Bez internetu – T3 ide cez mesh", "Okno T3 cez mesh: vlákna z kópie, správy idú rádiom.");
      onMesh = true;
      // Started by Hyprland (its config is Lua in KarchiOS), so restarting this service does not close the window.
      if (!chatWindowOpen()) {
        const window = `uwsm-app -- ${process.argv[1]} okno`;
        execFile("hyprctl", ["dispatch", `hl.dsp.exec_cmd(${JSON.stringify(window)})`], () => {});
      }
    }
    radioWas = radio;
    await new Promise((r) => setTimeout(r, step));
  }
};

switch (cmd) {
  case "info": {
    const { radio, self } = await open();
    const d = await radio.deviceInfo();
    const contacts = await radio.contacts();
    console.log(`${self.name}  ${self.key}\n${d.model}, MeshCore ${d.firmware} (${d.built}) on ${radio.device}`);
    console.log(`${self.freqMHz} MHz, ${self.bwKHz} kHz, SF${self.sf}, CR${self.cr}, ${self.txPowerDbm} dBm, ${contacts.length} contacts`);
    radio.close();
    break;
  }
  case "setup": {
    const { radio } = await open();
    await radio.setSlovakia();
    await radio.setSlovakClient();
    if (args[0]) await radio.setName(args[0]);
    const self = await radio.start();
    console.log(`${self.name}: ${self.freqMHz} MHz, ${self.bwKHz} kHz, SF${self.sf}, CR${self.cr}`);
    radio.close();
    break;
  }
  case "advert": {
    const { radio, self } = await open();
    const flood = args.includes("--flood");
    await (flood ? radio.advertFlood() : radio.advertZeroHop());
    console.log(`announced ${self.name}${flood ? " to the whole mesh" : " to radios in direct range"}`);
    radio.close();
    break;
  }
  case "contacts": {
    const { radio } = await open();
    for (const c of await radio.contacts()) console.log(`${c.key.slice(0, 12)}  ${c.pathLen < 0 ? "flood" : `${c.pathLen} hops`}  ${c.name}`);
    radio.close();
    break;
  }
  case "send": {
    const [who, ...words] = args;
    if (!who || !words.length) fail("mesh send <name|key> <text>");
    const { radio } = await open();
    const c = await findContact(radio, who!);
    const t0 = Date.now();
    const r = await radio.sendText(c.key, words.join(" "));
    console.log(r.delivered ? `delivered to ${c.name} in ${Date.now() - t0} ms${r.flood ? " (flood)" : ""}` : "not delivered");
    radio.close();
    process.exitCode = r.delivered ? 0 : 1;
    break;
  }
  case "recv": {
    const { radio } = await open();
    const contacts = await radio.contacts();
    const show = async () => {
      for (const m of await radio.drain()) {
        const name = contacts.find((c) => c.key.startsWith(m.from))?.name ?? m.from;
        console.log(`${new Date(m.timestamp * 1000).toLocaleTimeString()} ${name} (snr ${m.snr}): ${m.text}`);
      }
    };
    radio.onPush((f) => { if (f[0] === PUSH.msgWaiting) void show(); });
    await show();
    setTimeout(() => radio.close(), seconds(args[0], 60));
    break;
  }
  case "listen": {
    const { radio } = await open();
    let heard = 0;
    radio.onPush((f) => {
      if (f[0] !== PUSH.logRxData) return;
      heard++;
      console.log(`${new Date().toLocaleTimeString()} snr ${new Int8Array(f.buffer)[1]! / 4} dB rssi ${new Int8Array(f.buffer)[2]} dBm ${f.length - 3} B, ${relayHops(f)} hops ${hex(f.subarray(3, 11))}…`);
    });
    const ms = seconds(args[0], 60);
    setTimeout(() => { console.log(`heard ${heard} packets in ${ms / 1000} s`); radio.close(); }, ms);
    break;
  }
  case "bench": {
    const [who, n = "10", size = "160"] = args;
    if (!who) fail("mesh bench <name|key> [n] [bytes]");
    const bytes = Math.min(MAX_TEXT, Number(size));
    const { radio } = await open();
    const c = await findContact(radio, who!);
    let ok = 0, okBytes = 0;
    const t0 = Date.now();
    for (let i = 0; i < Number(n); i++) {
      const text = `${i} `.padEnd(bytes, "x");
      const t = Date.now();
      const r = await radio.sendText(c.key, text);
      console.log(`${i}: ${r.delivered ? `${Date.now() - t} ms` : "lost"}${r.flood ? " flood" : ""}`);
      if (r.delivered) { ok++; okBytes += bytes; }
    }
    const s = (Date.now() - t0) / 1000;
    console.log(`${ok}/${n} delivered, ${okBytes} B in ${s.toFixed(1)} s = ${(okBytes / s).toFixed(1)} B/s`);
    radio.close();
    break;
  }
  case "flash": {
    const zipArg = args.find((a) => !a.startsWith("--"));
    let zip = zipArg;
    if (!zip) {
      const cache = join(homedir(), ".cache/meshcore");
      mkdirSync(cache, { recursive: true });
      zip = join(cache, FIRMWARE.split("/").at(-1)!);
      if (!existsSync(zip)) execFileSync("curl", ["-fsSL", "-o", zip, FIRMWARE], { stdio: "inherit" });
    }
    const unzip = (name: string) => execFileSync("unzip", ["-p", zip!, name], { maxBuffer: 4 << 20 });
    const dev = findRadio();
    await lockRadio(dev);
    flash(dev, unzip("firmware.bin"), unzip("firmware.dat"), args.includes("--touch"));
    console.log("flashed; mesh setup puts it on the Slovak network");
    break;
  }
  case "t3": {
    const command = args.join(" ").trim();
    if (!command) fail("mesh t3 <command>  (mesh t3 ? for help)");
    let finish = (_ok: boolean) => {};
    const done = new Promise<boolean>((resolve) => (finish = resolve));
    const t3 = await openGateway((text) => {
      process.stdout.write(text.replace(/^»/, ""));
      if (text.endsWith("■")) { process.stdout.write("\n"); finish(true); }
    });
    const err = await t3.send(command);
    if (err) { t3.radio.close(); fail(err); }
    const waitMs = Number(process.env.MESH_T3_WAIT ?? 1800) * 1000;
    setTimeout(() => { console.error(`mesh: no end of reply (■) in ${waitMs / 1000} s`); finish(false); }, waitMs);
    const ok = await done;
    t3.radio.close();
    process.exit(ok ? 0 : 1);
  }
  case "chat":
    await chat();
    break;
  case "auto":
    await auto();
    break;
  case "app":
    await app();
    break;
  case "okno":
    await okno(args.includes("--server"));
    break;
  case "sync": {
    const r = await sync();
    console.log(`${r.changed} threads changed, ${r.total} in the copy`);
    for (const [machine, c] of Object.entries(r.machines)) console.log(`  ${machine}: ${c.error ? `not reached (${c.error})` : `copy from ${c.at}`}`);
    break;
  }
  case "najdi": {
    const id = args[0] && (await findThread(args[0]));
    if (!id) fail(`no thread ${args[0] ?? ""}`);
    console.log(id);
    break;
  }
  case "zrkadlo": {
    const i = args.indexOf("--since");
    process.stdout.write(JSON.stringify(await snapshot(i >= 0 ? args[i + 1] : undefined)));
    break;
  }
  default:
    console.log(USAGE);
    process.exitCode = cmd && cmd !== "help" && cmd !== "-h" && cmd !== "--help" ? 2 : 0;
}
