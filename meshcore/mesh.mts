#!/usr/bin/env node
// mesh: the MeshCore radio on this machine's USB (Seeed XIAO nRF52840 + Wio-SX1262, companion USB firmware).
// See SKILL.md. On asus the radio belongs to mesh-t3.service: stop it before using `mesh` there.
import { execFile, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { connect } from "node:net";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { flash } from "./dfu.mts";
import { MAX_TEXT, PUSH, Radio, chunks, findRadio, hex, lockRadio, relayHops } from "./radio.mts";

// The asus radio that runs mesh-t3 (2026-12-11).
const GATEWAY = "ce216f0242236736432e5fcdf9f91317888418154a998be677cd9263441cbaf3";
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
mesh auto                     x270 service: asus out of reach and the radio plugged in opens mesh chat`;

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

// T3 Code on asus through its gateway (mesh-t3). onText gets every piece of the gateway's replies as it comes: the
// pieces of one reply joined give its text, a status line ends with a line break, the reply's last piece with ■.
// send() sends one command and resolves to an error message, or undefined once every part was delivered.
const openGateway = async (onText: (text: string) => void) => {
  const radio = await Radio.open();
  let gw;
  try {
    await radio.start();
    gw = (await radio.contacts()).find((c) => c.key === GATEWAY);
    if (!gw) throw new Error("this radio does not know the asus gateway (mesh contacts; asus runs mesh advert)");
    await radio.drain(); // older messages are not answers to this session's commands
  } catch (e) {
    radio.close(); // frees the radio's lock, so the next try can take it
    throw e;
  }
  let showing = Promise.resolve();
  const show = () => (showing = showing.then(async () => {
    for (const m of await radio.drain()) if (gw.key.startsWith(m.from)) onText(m.text);
  }).catch(() => {})); // a radio that went away is reported by onClose
  // The reply can start before the radio confirms the command's delivery, so listen before sending.
  radio.onPush((f) => { if (f[0] === PUSH.msgWaiting) void show(); });
  let sending = Promise.resolve<string | undefined>(undefined);
  const send = (command: string) => (sending = sending.then(async () => {
    try {
      // One message carries 160 B; a longer command goes as parts, all but the last starting with ».
      const parts = chunks(command, MAX_TEXT - 2);
      for (const [i, p] of parts.entries()) {
        const r = await radio.sendText(gw.key, i < parts.length - 1 ? `»${p}` : p);
        if (!r.delivered) return `part ${i + 1}/${parts.length} not delivered to ${gw.name}`;
      }
      void show();
      return undefined;
    } catch (e) {
      return e instanceof Error ? e.message : String(e);
    }
  }));
  return { radio, send };
};
type Gateway = Awaited<ReturnType<typeof openGateway>>;

// mesh chat: the window mesh auto opens. A line goes to the gateway right away and replies are printed when they come,
// so the prompt never waits for a reply (q always works, and a late reply cannot pass for the next one's). Without the
// radio (unplugged, or held by another program) it says so and takes the radio again once it can.
const chat = async () => {
  const rl = createInterface({ input: process.stdin, output: process.stdout, prompt: "t3> " });
  let lineOpen = false; // a reply piece ended inside a line, so the prompt is not drawn under it yet
  const print = (text: string) => {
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
// MESH_AUTO_PROBE=host:port, default asus:22; MESH_AUTO_RADIO=<path> instead of /dev/meshcore). Out of reach three times in a row (about 40 s awake) with the radio
// plugged in: a notification and the mesh chat window, once per outage and again when the radio is plugged back in.
// Back in reach: a notification.
const reachable = (target: string) =>
  new Promise<boolean>((resolve) => {
    const i = target.lastIndexOf(":");
    const s = connect({ host: target.slice(0, i), port: Number(target.slice(i + 1)), timeout: 3000 });
    const end = (ok: boolean) => { s.destroy(); resolve(ok); };
    s.once("connect", () => end(true));
    s.once("timeout", () => end(false));
    s.once("error", () => end(false));
  });

const notify = (title: string, body: string) =>
  execFile("notify-send", ["-a", "T3 cez mesh", "-i", "network-wireless-disconnected", title, body], () => {});

const chatWindowOpen = () => {
  try {
    const clients = JSON.parse(execFileSync("hyprctl", ["clients", "-j"], { encoding: "utf8" })) as { class: string }[];
    return clients.some((c) => c.class === "karchi-mesh-chat");
  } catch { return false; }
};

const auto = async () => {
  const target = process.env.MESH_AUTO_PROBE ?? "100.110.180.15:22";
  const step = 20_000;
  let misses = 0, onMesh = false, radioWas = false, last = Date.now();
  for (;;) {
    const up = await reachable(target);
    // A suspend shows as a long gap (the wall clock runs on): the network needs a moment after it, so count anew.
    const now = Date.now();
    if (now - last > step + 10_000) misses = 0;
    last = now;
    misses = up ? 0 : misses + 1;
    const radio = existsSync(process.env.MESH_AUTO_RADIO ?? "/dev/meshcore");
    if (up && onMesh) {
      onMesh = false;
      notify("T3 je späť cez internet", "Okno T3 cez mesh môžeš zavrieť (q).");
    } else if (misses >= 3 && radio && (!onMesh || !radioWas)) {
      if (!onMesh) notify("Bez internetu – T3 ide cez mesh", "Okno T3 cez mesh: ls, new <text>, ? pomoc.");
      onMesh = true;
      // Started by Hyprland (its config is Lua in KarchiOS), so restarting this service does not close the window.
      if (!chatWindowOpen()) {
        const window = `uwsm-app -- foot --app-id karchi-mesh-chat --title "T3 cez mesh" ${process.argv[1]} chat`;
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
      process.stdout.write(text);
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
  default:
    console.log(USAGE);
    process.exitCode = cmd && cmd !== "help" && cmd !== "-h" && cmd !== "--help" ? 2 : 0;
}
