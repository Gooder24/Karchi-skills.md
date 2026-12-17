// A MeshCore companion radio on USB serial (firmware "companion_radio_usb"): frames out are '<' + u16 length + payload,
// frames in are '>' + u16 length + payload. Protocol constants come from MeshCore's examples/companion_radio/MyMesh.cpp.
import { spawnSync } from "node:child_process";
import { closeSync, constants, existsSync, openSync, readdirSync, realpathSync, writeSync } from "node:fs";
import { connect, createServer } from "node:net";
import { basename } from "node:path";
import { ReadStream } from "node:tty";
import { Meter, STATS, counted, report } from "./meter.mts";

export const CMD = {
  appStart: 1, sendText: 2, getContacts: 4, resetPath: 13, setOtherParams: 38, setPathHashMode: 61, setDeviceTime: 6, sendSelfAdvert: 7, setAdvertName: 8,
  syncNextMessage: 10, setRadioParams: 11, deviceQuery: 22, sendChannelText: 3, getChannel: 31, setChannel: 32, setFloodScope: 54, sendControl: 55,
} as const;
export const RESP = {
  ok: 0, err: 1, contactsStart: 2, contact: 3, endOfContacts: 4, selfInfo: 5, sent: 6, contactMsgV2: 7,
  noMoreMessages: 10, deviceInfo: 13, contactMsg: 16, channelMsgV2: 8, channelMsg: 17, channelInfo: 18, channelData: 27,
} as const;
export const PUSH = { advert: 0x80, sendConfirmed: 0x82, msgWaiting: 0x83, logRxData: 0x88, newAdvert: 0x8a, control: 0x8e } as const;

// The longest text one direct message carries (MAX_TEXT_LEN in BaseChatMesh.h).
export const MAX_TEXT = 160;

// /dev/meshcore (udev rule on x270 and asus), else the first XIAO on USB serial.
export const findRadio = () => {
  if (existsSync("/dev/meshcore")) return "/dev/meshcore";
  const byId = "/dev/serial/by-id";
  const hit = existsSync(byId) ? readdirSync(byId).find((n) => /XIAO|MeshCore/i.test(n)) : undefined;
  if (!hit) throw new Error("na USB nie je rádio MeshCore (chýba /dev/meshcore aj záznam v /dev/serial/by-id)");
  return `${byId}/${hit}`;
};

// Only one program may talk to a radio: two would split its replies between them. The lock is an abstract unix
// socket named after the tty: binding it is atomic and the kernel frees it when the holder exits in any way.
// Whoever finds it taken connects to it: a holder that only listens in the background (`yieldTo`, mesh auto) lets the
// radio go then, anybody else keeps it.
export const lockRadio = async (device: string, yieldTo?: () => void) => {
  const name = `\0meshcore-${basename(realpathSync(device))}`;
  const bind = () => new Promise<(() => void) | undefined>((resolve, reject) => {
    const server = createServer((asking) => { yieldTo?.(); asking.destroy(); });
    server.once("error", (e: NodeJS.ErrnoException) => (e.code === "EADDRINUSE" ? resolve(undefined) : reject(e)));
    server.listen(name, () => { server.unref(); resolve(() => void server.close()); });
  });
  let unlock = await bind();
  if (!unlock && !yieldTo) {
    await new Promise<void>((resolve) => connect(name).on("close", () => resolve()).on("error", () => {}).resume());
    unlock = await bind();
  }
  if (!unlock) throw new Error("rádio používa iný program (iné okno T3 cez mesh alebo mesh app; na asuse brána mesh-t3)");
  return unlock;
};

// How many repeaters passed on a packet the radio heard (push LOG_RX_DATA: [0x88, snr*4, rssi, raw packet]).
// Raw packet: header (route type in bits 0-1; types 0 and 3 carry 4 bytes of transport codes), then path length
// (hop count in bits 0-5, hash size - 1 in bits 6-7). A flood packet with hops > 0 came through the mesh, not
// straight from a radio in direct range.
export const relayHops = (frame: Uint8Array) => {
  const route = frame[3]! & 3;
  const at = 4 + (route === 0 || route === 3 ? 4 : 0);
  return route <= 1 && frame.length > at ? frame[at]! & 63 : 0;
};

export const u32 = (v: number) => [v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff];
export const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");
export const cstr = (b: Uint8Array) => new TextDecoder().decode(b).replace(/\0.*$/s, "");
const utf8 = (s: string) => [...new TextEncoder().encode(s)];

// pathBytes: how long the learned route is in a packet. type: NODE_TYPE in uzly.mts.
export type Contact = { key: string; name: string; type: number; pathLen: number; pathBytes: number };
// pathLen: hops of a flood-routed message, 255 for one that came along a learned route.
export type Message = { from: string; text: string; snr: number | null; timestamp: number; pathLen: number };

// A slot of the radio's channel list; secret is 16 bytes in hex. An empty slot has no name.
export type Slot = { index: number; name: string; secret: string };
// text starts with the sender's name („Meno: …“), as it goes over the air. hops: 255 when it did not come as a flood.
export type ChannelMessage = { index: number; text: string; snr: number | null; timestamp: number; hops: number };

type Waiter = { codes: readonly number[]; resolve: (f: Uint8Array) => void; reject: (e: Error) => void; timer: NodeJS.Timeout };

export class Radio {
  private fd: number;
  private input: ReadStream;
  private pending = Buffer.alloc(0);
  private waiters: Waiter[] = [];
  // Replies that came before anyone waited for them: several frames arrive in one read, and a waiter for the next
  // one is registered only after the previous waiter's promise resolved.
  private unclaimed: Uint8Array[] = [];
  private pushListeners: ((f: Uint8Array) => void)[] = [];
  private channelListeners: ((m: ChannelMessage) => void)[] = [];

  readonly device: string;
  private unlock: () => void;
  private closed = false;
  private meter: Meter | undefined;
  private stopReport: (() => void) | undefined;

  // Takes the radio's lock first, so a second program never opens the port and eats the first one's replies.
  // With `yieldTo` it is held only until another program asks for it: close it there, at once.
  static async open(device = findRadio(), yieldTo?: () => void) {
    const unlock = await lockRadio(device, yieldTo);
    try {
      return new Radio(device, unlock);
    } catch (e) {
      unlock(); // the port did not open (a replug not finished yet), so the next try can take it
      throw e;
    }
  }

  private constructor(device: string, unlock: () => void) {
    this.device = device;
    this.unlock = unlock;
    const stty = spawnSync("stty", ["-F", device, "115200", "raw", "-echo", "-hupcl"]);
    if (stty.status !== 0) throw new Error(`stty ${device}: ${stty.stderr.toString().trim()}`);
    // Never this process's controlling terminal: the kernel hangs up (SIGHUP) a service whose one is unplugged.
    this.fd = openSync(device, constants.O_RDWR | constants.O_NOCTTY);
    this.input = new ReadStream(this.fd);
    this.input.on("data", (chunk: Buffer) => this.receive(chunk));
    this.input.on("error", (e) => this.failAll(e));
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.stopReport?.();
    this.stopReport = undefined;
    this.input.destroy();
    try { closeSync(this.fd); } catch { /* already closed with the stream */ }
    this.unlock();
  }

  // The port closed or failed (radio unplugged).
  onClose(fn: () => void) {
    this.input.on("close", fn);
    this.input.on("end", fn);
  }

  onPush(fn: (f: Uint8Array) => void) {
    this.pushListeners.push(fn);
  }

  // Messages on channels: drain() takes them out of the radio together with the direct ones it returns.
  onChannel(fn: (m: ChannelMessage) => void) {
    this.channelListeners.push(fn);
  }

  send(payload: number[]) {
    if (this.closed) throw new Error("the radio was let go"); // its descriptor's number may be another file's by now
    writeSync(this.fd, Uint8Array.from([0x3c, payload.length & 0xff, payload.length >> 8, ...payload]));
  }

  // The next frame whose first byte is one of `codes`.
  next(codes: readonly number[], timeoutMs = 5000) {
    const i = this.unclaimed.findIndex((f) => codes.includes(f[0]!));
    if (i >= 0) return Promise.resolve(this.unclaimed.splice(i, 1)[0]!);
    return new Promise<Uint8Array>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiters = this.waiters.filter((w) => w.timer !== timer);
        reject(new Error(`no reply ${codes.join("/")} within ${timeoutMs} ms`));
      }, timeoutMs);
      this.waiters.push({ codes, resolve, reject, timer });
    });
  }

  async request(payload: number[], codes: readonly number[], timeoutMs = 5000) {
    this.unclaimed = [];
    const reply = this.next([...codes, RESP.err], timeoutMs);
    this.send(payload);
    const f = await reply;
    if (f[0] === RESP.err && !codes.includes(RESP.err)) throw new Error(`radio refused command ${payload[0]}: error ${f[1]}`);
    return f;
  }

  private receive(chunk: Buffer) {
    if (process.env.MESH_DEBUG) console.error(`rx ${chunk.toString("hex")}`);
    this.pending = Buffer.concat([this.pending, chunk]);
    for (;;) {
      const start = this.pending.indexOf(0x3e);
      if (start < 0) { this.pending = Buffer.alloc(0); return; }
      if (this.pending.length < start + 3) return;
      const len = this.pending[start + 1]! | (this.pending[start + 2]! << 8);
      if (this.pending.length < start + 3 + len) return;
      const frame = Uint8Array.from(this.pending.subarray(start + 3, start + 3 + len));
      this.pending = this.pending.subarray(start + 3 + len);
      this.dispatch(frame);
    }
  }

  private dispatch(frame: Uint8Array) {
    if (process.env.MESH_DEBUG) console.error(`frame ${frame[0]} ${frame.length} B`);
    if (frame[0] === PUSH.logRxData) this.meter?.heard(frame);
    if (frame[0] === STATS.reply && this.stopReport) return this.meter!.stats(frame);
    const i = this.waiters.findIndex((w) => w.codes.includes(frame[0]!));
    if (i >= 0) {
      const [w] = this.waiters.splice(i, 1);
      clearTimeout(w!.timer);
      w!.resolve(frame);
      return;
    }
    if (frame[0]! >= 0x80) for (const fn of this.pushListeners) fn(frame);
    if (frame[0]! < 0x80 || frame[0] === PUSH.sendConfirmed) this.unclaimed = [...this.unclaimed.slice(-31), frame];
  }

  private failAll(e: Error) {
    for (const w of this.waiters) { clearTimeout(w.timer); w.reject(e); }
    this.waiters = [];
  }

  // Commands

  async start() {
    // The radio keeps what it wrote while nobody had the port open, often cut mid-frame; that would swallow the
    // first real replies. Let it arrive and drop it.
    await new Promise((r) => setTimeout(r, 300));
    this.pending = Buffer.alloc(0);
    this.unclaimed = [];
    // The first command after opening the port is sometimes lost, so it is tried 3 times. The radio refuses to set its
    // clock back (error 6) when its own clock ran ahead; any answer means it listens.
    for (let attempt = 1; ; attempt++) {
      try {
        await this.request([CMD.setDeviceTime, ...u32(Math.floor(Date.now() / 1000))], [RESP.ok, RESP.err], 2000);
        break;
      } catch (e) {
        if (attempt === 3) throw e;
      }
    }
    // Which frame layout this program reads: without it a radio fresh from a replug sends messages in the old one.
    await this.request([CMD.deviceQuery, 3], [RESP.deviceInfo]);
    const f = await this.request([CMD.appStart, 3, 0, 0, 0, 0, 0, 0, ...utf8("karchi-mesh")], [RESP.selfInfo]);
    const v = new DataView(f.buffer);
    const name = cstr(f.subarray(58)), key = hex(f.subarray(4, 36));
    await this.count({ name, key });
    return {
      name,
      key,
      txPowerDbm: f[2]!,
      freqMHz: v.getUint32(48, true) / 1000,
      bwKHz: v.getUint32(52, true) / 1000,
      sf: f[56]!,
      cr: f[57]!,
      // CMD_SET_OTHER_PARAMS takes these back in this order: manual add, telemetry, location policy, multi acks.
      other: { manualAdd: f[47]!, telemetry: f[46]!, locPolicy: f[45]!, multiAcks: f[44]! },
    };
  }

  // What goes through the radio from now on is counted for the bar (meter.mts), where there is one.
  private async count(self: { name: string; key: string }) {
    if (this.stopReport || !counted()) return;
    const meter = new Meter(self);
    this.meter = meter;
    try {
      meter.repeats = (await this.deviceInfo()).repeats;
      await this.contacts();
      meter.stats(await this.request([...STATS.command], [STATS.reply]));
    } catch (e) {
      console.error(`radio counters: ${e instanceof Error ? e.message : e}`);
      return; // an older firmware: no counters, nothing to report
    }
    // Not a request(): the reply goes to the meter, so it never meets another command's.
    this.stopReport = report(meter, () => { try { this.send([...STATS.command]); } catch { /* unplugged: onClose says so */ } });
    this.onClose(() => { this.stopReport?.(); this.stopReport = undefined; });
  }

  async deviceInfo() {
    const d = await this.request([CMD.deviceQuery, 3], [RESP.deviceInfo]);
    return { channels: d[3]!, repeats: d[80] === 1, firmware: cstr(d.subarray(60, 80)), built: cstr(d.subarray(8, 20)), model: cstr(d.subarray(20, 60)) };
  }

  // Slovak network since 8. 8. 2026 (mesh.om3kff.sk): 869.618 MHz, 62.5 kHz, SF7, CR5.
  setSlovakia() {
    return this.request([CMD.setRadioParams, ...u32(869618), ...u32(62500), 7, 5], [RESP.ok]);
  }

  setName(name: string) {
    return this.request([CMD.setAdvertName, ...utf8(name)], [RESP.ok]);
  }

  // Zero hops: only radios in direct range hear it, repeaters do not pass it on.
  // What the Slovak network asks of clients (mesh.om3kff.sk/settings.html, December 2026): 2-byte path hashes
  // and a second acknowledgement of direct messages (multi acks).
  async setSlovakClient() {
    await this.request([CMD.setPathHashMode, 0, 1], [RESP.ok]);
    const { other } = await this.start();
    await this.request([CMD.setOtherParams, other.manualAdd, other.telemetry, other.locPolicy, 1], [RESP.ok]);
  }

  // Through the whole mesh: every repeater that hears it sends it on, and they add this radio to their lists.
  advertFlood() {
    return this.advert(1);
  }

  advertZeroHop() {
    return this.advert(0);
  }

  // Asks the repeaters in direct range to answer; the question goes no further. Each one answers at most 4 times in 2 min,
  // within a few seconds: push `control`, read with discovered() in uzly.mts.
  discover(tag: number) {
    return this.request([CMD.sendControl, 0x80, 1 << 2, ...u32(tag)], [RESP.ok]);
  }

  private async advert(flood: 0 | 1) {
    const ok = await this.request([CMD.sendSelfAdvert, flood], [RESP.ok]);
    this.meter?.sentAdvert();
    return ok;
  }

  async contacts() {
    const list: Contact[] = [];
    const done = new Promise<void>((resolve, reject) => {
      const take = () => this.next([RESP.contact, RESP.endOfContacts]).then((f) => {
        if (f[0] === RESP.endOfContacts) return resolve();
        // Route length: 0xff no route yet (flood), else hops in bits 0-5 and hash size - 1 in bits 6-7.
        list.push({ key: hex(f.subarray(1, 33)), name: cstr(f.subarray(100, 132)), type: f[33]!, pathLen: f[35] === 0xff ? -1 : f[35]! & 63, pathBytes: f[35] === 0xff ? 0 : (f[35]! & 63) * ((f[35]! >> 6) + 1) });
        take();
      }, reject);
      take();
    });
    await this.request([CMD.getContacts], [RESP.contactsStart]);
    await done;
    this.meter?.know(list);
    return list;
  }

  async slots() {
    const { channels } = await this.deviceInfo();
    const list: Slot[] = [];
    for (let index = 0; index < channels; index++) {
      const f = await this.request([CMD.getChannel, index], [RESP.channelInfo]);
      list.push({ index, name: cstr(f.subarray(2, 34)), secret: hex(f.subarray(34, 50)) });
    }
    this.meter?.joined(list.filter((s) => s.name));
    return list;
  }

  // An empty name and secret free the slot.
  async setSlot({ index, name, secret }: Slot) {
    const field = Buffer.alloc(32);
    Buffer.from(name).copy(field, 0, 0, 31);
    await this.request([CMD.setChannel, index, ...field, ...Buffer.from(secret.padEnd(32, "0"), "hex")], [RESP.ok]);
  }

  // To everybody on a channel. `scope` (16 bytes in hex) keeps it in one region's repeaters. Nobody confirms it: the
  // only sign that it got out are repeaters heard passing it on.
  async sendChannel(slot: Slot, text: string, scope: string | undefined, at: number) {
    if (scope) await this.request([CMD.setFloodScope, 0, ...Buffer.from(scope, "hex")], [RESP.ok]);
    try {
      await this.request([CMD.sendChannelText, 0, slot.index, ...u32(at), ...utf8(text)], [RESP.ok]);
    } finally {
      if (scope) await this.request([CMD.setFloodScope, 0], [RESP.ok]);
    }
    this.meter?.sentChannel(slot.name, Buffer.byteLength(text), !!scope);
  }

  // Forget the stored route to a contact: the next message to it floods through every repeater and learns a new one.
  resetPath(key: string) {
    return this.request([CMD.resetPath, ...Buffer.from(key, "hex")], [RESP.ok]);
  }

  // Sends a direct message and resolves when its delivery ack arrives. The radio sends along the route it learned
  // last; when that route is gone (one side moved, a repeater went down) and `toKey` is a full 64-hex key, it forgets
  // the route and floods the message once through the whole mesh, which also learns the new route.
  // Every try of one message carries the same timestamp `at`: when an earlier one arrived and only its ack was lost,
  // the receiver knows the next for a copy (radioCopies). A caller that retries on its own passes the same `at` and a
  // higher `attempt`, so the radio does not take the try for a packet it already saw. The attempt has 2 bits (0–3):
  // two rounds of two tries use them all.
  async sendText(toKey: string, text: string, attempt = 0, at = Math.floor(Date.now() / 1000)) {
    const r = await this.sendOnce(toKey, text, attempt, at);
    if (r.delivered || r.flood || toKey.length !== 64) return r;
    await this.resetPath(toKey);
    return this.sendOnce(toKey, text, attempt + 1, at);
  }

  private async sendOnce(toKeyPrefix: string, text: string, attempt: number, at: number) {
    const body = utf8(text);
    if (body.length > MAX_TEXT) throw new Error(`message is ${body.length} B, at most ${MAX_TEXT}`);
    const s = await this.request(
      [CMD.sendText, 0, attempt, ...u32(at), ...Buffer.from(toKeyPrefix.slice(0, 12), "hex"), ...body],
      [RESP.sent],
    );
    this.meter?.sentText(toKeyPrefix, body.length, s[1] === 1);
    const sv = new DataView(s.buffer);
    const ack = sv.getUint32(2, true), timeout = sv.getUint32(6, true);
    const deadline = Date.now() + timeout + 5000;
    while (Date.now() < deadline) {
      try {
        const c = await this.next([PUSH.sendConfirmed], deadline - Date.now());
        if (new DataView(c.buffer).getUint32(1, true) === ack) return { delivered: true, flood: s[1] === 1 };
      } catch {
        break;
      }
    }
    return { delivered: false, flood: s[1] === 1 };
  }

  // Every direct message the radio has queued for the app; those on channels go to onChannel.
  async drain() {
    const out: Message[] = [];
    for (;;) {
      const m = await this.request([CMD.syncNextMessage], [RESP.contactMsg, RESP.contactMsgV2, RESP.channelMsg, RESP.channelMsgV2, RESP.channelData, RESP.noMoreMessages]);
      if (m[0] === RESP.noMoreMessages) return out;
      if (m[0] === RESP.channelData) continue; // packets of other apps, not text
      if (m[0] === RESP.channelMsg || m[0] === RESP.channelMsgV2) {
        const c = channelMessage(m);
        for (const fn of this.channelListeners) fn(c);
        continue;
      }
      // v3: [16, snr, 2 reserved, sender prefix 6, path length, text type, timestamp 4, text]; the older layout
      // (7, a radio that was not told the app reads v3) has no snr and no reserved bytes.
      const v3 = m[0] === RESP.contactMsg ? 3 : 0;
      out.push({
        snr: v3 ? new Int8Array(m.buffer)[1]! / 4 : null,
        from: hex(m.subarray(1 + v3, 7 + v3)),
        pathLen: m[7 + v3]!,
        timestamp: new DataView(m.buffer).getUint32(9 + v3, true),
        text: cstr(m.subarray(13 + v3)),
      });
    }
  }
}

// [17, snr*4, 2 reserved, channel, path length, text type, timestamp 4, text]; the older layout (8) has no snr and no
// reserved bytes.
export const channelMessage = (m: Uint8Array): ChannelMessage => {
  const v3 = m[0] === RESP.channelMsg ? 3 : 0;
  const path = m[2 + v3]!;
  return {
    index: m[1 + v3]!,
    snr: v3 ? new Int8Array(m.buffer, m.byteOffset)[1]! / 4 : null,
    hops: path === 0xff ? 255 : path & 63,
    timestamp: new DataView(m.buffer, m.byteOffset).getUint32(4 + v3, true),
    text: cstr(m.subarray(8 + v3)),
  };
};

// A command to the gateway as radio messages. One that fits goes as it is. A longer one goes as parts: the first starts
// with « and the number of parts, the others with » and their index (base 36), so the gateway knows when it is whole
// and takes a part the radio sent twice (its confirmation lost) only once; a message without a mark is always a whole
// command (never glued to a lost one's start).
export const commandParts = (command: string) => {
  if (Buffer.byteLength(command) <= MAX_TEXT) return [command];
  const parts = chunks(command, MAX_TEXT - 3); // the mark (2 B) and one digit
  if (parts.length > 35) throw new Error(`správa je pre rádio pridlhá (${parts.length} častí, najviac 35)`);
  return parts.map((p, i) => (i === 0 ? `«${parts.length.toString(36)}${p}` : `»${i.toString(36)}${p}`));
};

// The gateway's side: messages from one sender back into commands. `run` is a whole command to run; `lost` says a
// part came with no command it belongs to (its start was lost, or it came too late), so the sender is told.
export const PART_GAP = 60_000; // parts follow within seconds; an unfinished command older than this is dropped
// A message the radio sent twice (its ack lost, then flooded again) arrives twice with the same sender timestamp
// (Radio.sendText): a message whose sender, timestamp and text were seen within PART_GAP is that copy and is ignored.
// The same text with another timestamp is a new message (`v` for the next page, „áno“ twice). `expire` drops unfinished
// commands nobody completed (the gateway calls it on a timer and answers them).
// Whether a message is a copy of one seen within a minute: same sender, sender timestamp and text (both sides use it).
export const radioCopies = () => {
  const seen = new Map<string, number>();
  return (from: string, stamp: number, text: string, now = Date.now()) => {
    for (const [k, at] of seen) if (now - at >= PART_GAP) seen.delete(k);
    const key = `${from}|${stamp}|${text}`;
    const copy = seen.has(key);
    seen.set(key, now); // a copy keeps it: the tries of one message can span more than a minute
    return copy;
  };
};

export const commandAssembler = () => {
  const open = new Map<string, { parts: string[]; need: number; at: number }>();
  const isCopy = radioCopies();
  const textOf = (c: { parts: string[] }) => c.parts.join("");
  const add = (from: string, text: string, now = Date.now(), stamp?: number): { run?: string; lost?: boolean; dropped?: string } => {
    if (stamp !== undefined && isCopy(from, stamp, text, now)) return {}; // before « too: a copy never resets the parts
    const before = open.get(from);
    const live = before && now - before.at < PART_GAP ? before : undefined;
    const first = text.match(/^«([0-9a-z])/);
    if (first) {
      open.set(from, { parts: [text.slice(2)], need: parseInt(first[1]!, 36), at: now });
      return before ? { dropped: textOf(before) } : {};
    }
    const next = text.match(/^»([0-9a-z])/);
    if (next) {
      if (!live) { open.delete(from); return { lost: true, ...(before ? { dropped: textOf(before) } : {}) }; }
      live.parts[parseInt(next[1]!, 36)] ??= text.slice(2);
      live.at = now;
      if (live.parts.filter((p) => p !== undefined).length < live.need) return {};
      open.delete(from);
      return { run: textOf(live) };
    }
    open.delete(from);
    return { run: text, ...(before ? { dropped: textOf(before) } : {}) };
  };
  const expire = (now = Date.now()) => {
    const out: { from: string; dropped: string }[] = [];
    for (const [from, c] of open) if (now - c.at >= PART_GAP) { open.delete(from); out.push({ from, dropped: textOf(c) }); }
    return out;
  };
  return Object.assign(add, { expire });
};

// Text cut into direct-message pieces of at most `size` bytes: at a line break or a space when one is in the
// second half of the piece (a line break first), never inside a UTF-8 character. Pieces keep their separators, so joined they give the text.
export const chunks = (text: string, size = MAX_TEXT) => {
  const out: string[] = [];
  let rest = text;
  while (Buffer.byteLength(rest) > size) {
    let cut = 0, bytes = 0;
    for (const ch of rest) {
      bytes += Buffer.byteLength(ch);
      if (bytes > size) break;
      cut += ch.length;
    }
    const piece = rest.slice(0, cut);
    const line = piece.lastIndexOf("\n"), space = piece.lastIndexOf(" ");
    const at = line >= cut / 2 ? line : space;
    if (at >= cut / 2) cut = at + 1;
    out.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  if (rest) out.push(rest);
  return out;
};
