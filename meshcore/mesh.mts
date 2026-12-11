#!/usr/bin/env node
// mesh: the MeshCore radio on this machine's USB (Seeed XIAO nRF52840 + Wio-SX1262, companion USB firmware).
// See SKILL.md. On asus the radio belongs to mesh-t3.service: stop it before using `mesh` there.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { flash } from "./dfu.mts";
import { MAX_TEXT, PUSH, Radio, chunks, findRadio, hex, lockRadio } from "./radio.mts";

// The asus radio that runs mesh-t3 (2026-12-11).
const GATEWAY = "ce216f0242236736432e5fcdf9f91317888418154a998be677cd9263441cbaf3";
const FIRMWARE =
  "https://github.com/meshcore-dev/MeshCore/releases/download/companion-v1.19.0/Xiao_nrf52_companion_radio_usb-v1.19.0-a292187.zip";

const USAGE = `mesh info                     radio, firmware, frequency, contacts
mesh setup [name]             Slovak network settings (869.618 MHz, 62.5 kHz, SF7, CR5), optional name
mesh advert                   announce this radio to radios in direct range (0 hops)
mesh contacts                 known radios
mesh send <name|key> <text>   a direct message, waits for its delivery ack
mesh recv [s]                 print direct messages for s seconds (default 60)
mesh listen [s]               every packet heard, with SNR and RSSI (default 60)
mesh bench <name|key> [n] [B] n messages of B bytes (10 × 160), delivery time and B/s
mesh flash [zip] [--touch]    MeshCore companion USB firmware (default ${FIRMWARE.split("/").at(-1)});
                              --touch reboots a running app into the bootloader first
mesh t3 <command>             T3 Code on asus over the radio (mesh t3 ? for help)`;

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
    if (args[0]) await radio.setName(args[0]);
    const self = await radio.start();
    console.log(`${self.name}: ${self.freqMHz} MHz, ${self.bwKHz} kHz, SF${self.sf}, CR${self.cr}`);
    radio.close();
    break;
  }
  case "advert": {
    const { radio, self } = await open();
    await radio.advertZeroHop();
    console.log(`announced ${self.name}`);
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
      console.log(`${new Date().toLocaleTimeString()} snr ${new Int8Array(f.buffer)[1]! / 4} dB rssi ${new Int8Array(f.buffer)[2]} dBm ${f.length - 3} B ${hex(f.subarray(3, 11))}…`);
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
    const { radio } = await open();
    const gw = await findContact(radio, GATEWAY.slice(0, 12));
    await radio.drain(); // older messages are not answers to this command
    // The reply can start before the radio confirms the command's delivery, so listen before sending.
    const waitMs = Number(process.env.MESH_T3_WAIT ?? 1800) * 1000;
    let finish = () => {};
    const done = new Promise<void>((resolve) => (finish = resolve));
    let showing = Promise.resolve();
    const show = () => (showing = showing.then(async () => {
      for (const m of await radio.drain()) {
        if (!gw.key.startsWith(m.from)) continue;
        // The pieces of one reply joined give its text; the gateway ends a status line with a line break.
        process.stdout.write(m.text);
        if (m.text.endsWith("■")) { process.stdout.write("\n"); finish(); }
      }
    }));
    radio.onPush((f) => { if (f[0] === PUSH.msgWaiting) void show(); });
    // One message carries 160 B; a longer command goes as parts, all but the last starting with ».
    const parts = chunks(command, MAX_TEXT - 2);
    for (const [i, p] of parts.entries()) {
      const r = await radio.sendText(gw.key, i < parts.length - 1 ? `»${p}` : p);
      if (!r.delivered) { radio.close(); fail(`part ${i + 1}/${parts.length} not delivered to ${gw.name}`); }
    }
    void show();
    setTimeout(() => { console.error(`mesh: no end of reply (■) in ${waitMs / 1000} s`); process.exitCode = 1; finish(); }, waitMs);
    await done;
    radio.close();
    process.exit();
  }
  default:
    console.log(USAGE);
    process.exitCode = cmd && cmd !== "help" && cmd !== "-h" && cmd !== "--help" ? 2 : 0;
}
