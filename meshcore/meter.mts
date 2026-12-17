// What the radio sent and received, for the network widget on x270's bar (karchi-net, KarchiOS): every second
// it goes to /run/karchi-net/socket, split into kinds and names. Without that socket (asus) nothing is counted.
// Received bytes are the raw packets the radio caught. Sent ones are worked out from the packet layout, and the packets
// the radio sends by itself (acknowledgements) from its own counters.
import { existsSync } from "node:fs";
import { connect, type Socket } from "node:net";
import { channelHash } from "./kanal.mts";
import { loadDirectory, nameOf, parsePacket, type Known } from "./uzly.mts";

const SOCKET = process.env.KARCHI_NET_SOCKET ?? "/run/karchi-net/socket";
// The radios T3 runs over: asus (mesh-t3) and x270.
export const GATEWAY = "ce216f0242236736432e5fcdf9f91317888418154a998be677cd9263441cbaf3";
const T3: Record<string, string> = { [GATEWAY]: "asus", "0b01cdbed0ddcc2573a54833eabd52d0c8f8979b4436279b42864c9a46386259": "x270" };

const PAYLOAD = { text: 2, ack: 3, advert: 4, channel: 5, path: 8 } as const;
export const STATS = { command: [56, 2], reply: 24 } as const;

// [kind, who, received bytes, sent bytes, received packets, sent packets]
export type Use = [string, string, number, number, number, number];

// Header, path length, path, hashes of both ends, MAC, then whole AES blocks of the time (4 B), type (1 B) and text.
export const textPacket = (textBytes: number, pathBytes: number) => 2 + pathBytes + 4 + Math.ceil((5 + textBytes) / 16) * 16;
// Header, path length, (region codes), hash of the channel, MAC, the same blocks with „name: “ before the text.
export const channelPacket = (textBytes: number, name: string, scoped: boolean) =>
  2 + (scoped ? 4 : 0) + 3 + Math.ceil((5 + Buffer.byteLength(name) + 2 + textBytes) / 16) * 16;
const ACK = 2 + 4;
export const advertPacket = (name: string) => 2 + 32 + 4 + 64 + 1 + Buffer.byteLength(name);

export class Meter {
  private self: { key: string; name: string };
  private contacts: (Known & { pathBytes: number })[] = [];
  private directory: Known[] = [];
  private channels = new Map<string, string>(); // by the hash a packet carries
  private uses = new Map<string, Use>();
  private relayed: [number, number] = [0, 0];
  private sent: number | undefined; // the radio's own count of sent packets
  private told = 0;                 // packets sent since it last said, as far as this program knows
  private lastFlood = 0;
  repeats = false;

  constructor(self: { key: string; name: string }, directory = loadDirectory()) {
    this.self = self;
    this.directory = directory;
  }

  know(contacts: (Known & { pathBytes: number })[]) {
    this.contacts = contacts;
  }

  joined(channels: { name: string; secret: string }[]) {
    this.channels = new Map(channels.map((c) => [channelHash(c.secret), c.name]));
  }

  private add(kind: string, who: string, rx: number, tx: number, packets = 1) {
    const u = this.uses.get(`${kind}\n${who}`) ?? [kind, who, 0, 0, 0, 0];
    u[2] += rx; u[3] += tx;
    u[rx ? 4 : 5] += packets;
    this.uses.set(`${kind}\n${who}`, u);
  }

  private talk(key: string): [string, string] {
    const t3 = Object.keys(T3).find((k) => k.startsWith(key));
    return t3 ? ["T3 over mesh", T3[t3]!] : ["Messages", nameOf(key, this.contacts)];
  }

  // push LOG_RX_DATA
  heard(frame: Uint8Array) {
    const bytes = frame.length - 3;
    if (bytes < 2) return;
    const p = parsePacket(frame);
    if (p.flood && p.hops) this.lastFlood = bytes;
    const mine = p.to !== undefined && this.self.key.startsWith(p.to);
    if (p.advert) this.add("Adverts", p.advert.name || p.advert.key.slice(0, 8), bytes, 0);
    else if (mine && p.payloadType === PAYLOAD.text) {
      const from = this.contacts.find((c) => c.key.startsWith(p.from!));
      this.add(...(from ? this.talk(from.key) : ["Messages", ""] as [string, string]), bytes, 0);
    } else if (p.payloadType === PAYLOAD.ack || (mine && p.payloadType === PAYLOAD.path)) this.add("Control", "", bytes, 0);
    else if (p.channel && this.channels.has(p.channel)) this.add("Messages", this.channels.get(p.channel)!, bytes, 0);
    else this.add("Heard traffic", p.heardFrom ? nameOf(p.heardFrom, [...this.contacts, ...this.directory]) : "", bytes, 0);
  }

  sentText(key: string, textBytes: number, flood: boolean) {
    const c = this.contacts.find((c) => c.key.startsWith(key));
    this.add(...this.talk(key), 0, textPacket(textBytes, flood ? 0 : c?.pathBytes ?? 0));
    this.told++;
  }

  sentChannel(channel: string, textBytes: number, scoped: boolean) {
    this.add("Messages", channel, 0, channelPacket(textBytes, this.self.name, scoped));
    this.told++;
  }

  sentAdvert() {
    this.add("Adverts", this.self.name, 0, advertPacket(this.self.name));
    this.told++;
  }

  // Its counters: what it sent beyond what was asked of it are acknowledgements, and on a radio that repeats, the
  // packets of others.
  // ponytail: such a packet is counted with the size of the last one heard from a repeater. No companion repeats on
  // the Slovak channel (2026-12); the first that does can be matched packet by packet.
  stats(frame: Uint8Array) {
    const sent = new DataView(frame.buffer, frame.byteOffset).getUint32(6, true);
    const extra = this.sent === undefined || sent < this.sent ? 0 : Math.max(0, sent - this.sent - this.told);
    this.sent = sent;
    this.told = 0;
    if (!extra) return;
    if (this.repeats) this.relayed = [this.relayed[0] + extra, this.relayed[1] + extra * (this.lastFlood || ACK)];
    else this.add("Control", "", 0, extra * ACK, extra);
  }

  take() {
    const out = { cmd: "mesh", radio: this.self.name, repeats: this.repeats, usage: [...this.uses.values()], relay: this.relayed };
    this.uses = new Map();
    this.relayed = [0, 0];
    return out;
  }
}

// Reports until stop(): the connection held open is what tells karchi-net the radio is there.
export const report = (meter: Meter, askStats: () => void) => {
  let socket: Socket | undefined;
  let n = 0;
  const tick = () => {
    if (n++ % 10 === 0) askStats();
    if (!socket) {
      const s = connect(SOCKET);
      s.unref();
      s.on("error", () => {});
      s.on("close", () => { if (socket === s) socket = undefined; });
      s.resume();
      socket = s;
    }
    socket.write(`${JSON.stringify(meter.take())}\n`);
  };
  const timer = setInterval(tick, 1000);
  timer.unref();
  tick();
  return () => { tick(); clearInterval(timer); socket?.end(); };
};

export const counted = () => existsSync(SOCKET);
