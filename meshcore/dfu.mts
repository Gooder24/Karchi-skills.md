// Flashes an application to an nRF52 running the Adafruit bootloader over USB serial (legacy Nordic serial DFU,
// the protocol adafruit-nrfutil speaks), so no reset button and no nrfutil are needed.
// `touch` first opens the port at 1200 baud: a running Arduino-style app (MeshCore, Meshtastic) then reboots
// into the serial bootloader.
import { spawnSync } from "node:child_process";
import { closeSync, existsSync, openSync, readSync, realpathSync, writeSync } from "node:fs";
import { u32 } from "./radio.mts";

const sleep = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Math.max(0, ms));

const crc16 = (data: Uint8Array) => {
  let crc = 0xffff;
  for (const b of data) {
    crc = ((crc >> 8) & 0xff) | ((crc << 8) & 0xff00);
    crc ^= b;
    crc ^= (crc & 0xff) >> 4;
    crc ^= (crc << 12) & 0xffff;
    crc ^= ((crc & 0xff) << 5) & 0xffff;
  }
  return crc & 0xffff;
};

export const flash = (device: string, firmware: Uint8Array, init: Uint8Array, touch: boolean, log = console.log) => {
  // /dev/meshcore names only the app; the bootloader comes back on the same ttyACM without it.
  const dev = realpathSync(device);
  const stty = (...args: string[]) => {
    const r = spawnSync("stty", ["-F", dev, ...args]);
    if (r.status !== 0) throw new Error(`stty ${dev}: ${r.stderr.toString().trim()}`);
  };
  if (touch) {
    // The app reboots when the port closes at 1200 baud with DTR dropped; `mesh` and mesh-t3 leave -hupcl set.
    stty("1200", "hupcl");
    for (let i = 0; i < 40 && existsSync(dev); i++) sleep(100);
    for (let i = 0; i < 100 && !existsSync(dev); i++) sleep(100);
    sleep(1500);
  }
  // raw, no hangup on close; a read returns after 0.1 s without data
  stty("115200", "raw", "-echo", "-hupcl", "min", "0", "time", "1");
  const fd = openSync(dev, "r+");

  let seq = 0;
  const packet = (payload: number[]) => {
    seq = (seq + 1) % 8;
    const len = payload.length;
    const h0 = seq | (((seq + 1) % 8) << 3) | (1 << 6) | (1 << 7);
    const h1 = 14 | ((len & 0x0f) << 4);
    const h2 = (len & 0x0ff0) >> 4;
    const h3 = (~(h0 + h1 + h2) + 1) & 0xff;
    const body = [h0, h1, h2, h3, ...payload];
    const crc = crc16(Uint8Array.from(body));
    body.push(crc & 0xff, (crc >> 8) & 0xff);
    const out = [0xc0];
    for (const b of body) {
      if (b === 0xc0) out.push(0xdb, 0xdc);
      else if (b === 0xdb) out.push(0xdb, 0xdd);
      else out.push(b);
    }
    out.push(0xc0);
    return { seq, bytes: Uint8Array.from(out) };
  };

  const readAck = (timeoutMs: number) => {
    const buf: number[] = [];
    const chunk = new Uint8Array(64);
    const deadline = Date.now() + timeoutMs;
    while (buf.filter((b) => b === 0xc0).length < 2 && Date.now() < deadline) {
      const n = readSync(fd, chunk, 0, chunk.length, null);
      for (let i = 0; i < n; i++) buf.push(chunk[i]!);
    }
    const start = buf.indexOf(0xc0);
    if (start < 0 || buf.length < start + 2) return null;
    let b = buf[start + 1]!;
    if (b === 0xdb) b = buf[start + 2] === 0xdc ? 0xc0 : 0xdb;
    return (b >> 3) & 0x07;
  };

  const send = (payload: number[], label: string) => {
    const pkt = packet(payload);
    for (let attempt = 1; attempt <= 3; attempt++) {
      writeSync(fd, pkt.bytes);
      const ack = readAck(1000);
      if (ack === (pkt.seq + 1) % 8) return;
      log(`${label}: ack ${ack} for seq ${pkt.seq}, attempt ${attempt}`);
    }
    throw new Error(`${label}: no acknowledgement from the bootloader (is the radio in its bootloader? try --touch)`);
  };

  const PAGE = 4096;
  const eraseMs = Math.max(500, (Math.floor(firmware.length / PAGE) + 1) * 89.7);
  const pageWriteMs = (PAGE / 4) * 0.1;
  try {
    log(`start: application ${firmware.length} B, erase ${Math.round(eraseMs)} ms`);
    send([...u32(3), ...u32(4), ...u32(0), ...u32(0), ...u32(firmware.length)], "start");
    sleep(eraseMs);
    send([...u32(1), ...init, 0, 0], "init");
    const frames = Math.ceil(firmware.length / 512);
    for (let i = 0; i < frames; i++) {
      send([...u32(4), ...firmware.subarray(i * 512, (i + 1) * 512)], `data ${i}`);
      if (i % 8 === 0) sleep(pageWriteMs);
      if (i % 128 === 0) log(`data ${i}/${frames}`);
    }
    sleep(pageWriteMs);
    send(u32(5), "stop");
  } finally {
    closeSync(fd);
  }
  const activateMs = eraseMs + (Math.floor(firmware.length / PAGE) + 1) * pageWriteMs;
  log(`activating, ${Math.round(activateMs)} ms`);
  sleep(activateMs);
};
