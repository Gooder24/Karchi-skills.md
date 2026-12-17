// Nodes (uzly) the radio hears: who sent each packet it caught, by name when the node is known.
// Names come from the radio's contacts and from map.meshcore.io (Slovakia and around, refreshed weekly while online
// into ~/.cache/meshcore/uzly.json).
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { cstr, hex } from "./radio.mts";

const DIRECTORY = join(homedir(), ".cache/meshcore/uzly.json");
const MAP = "https://map.meshcore.io/api/v1/nodes?binary=0&short=1";
// Slovakia with a margin (Czech, Polish, Hungarian and Austrian repeaters near the border pass packets on too).
const AREA = { lat: [47.6, 49.7], lon: [16.7, 22.7] };

// lat, lon and the time of its last advert are there for nodes from the map.
export type Known = { key: string; name: string; type: number; lat?: number; lon?: number; last?: number };

const PAYLOAD_ADVERT = 4, PAYLOAD_CHANNEL = 5;
export const NODE_TYPE = ["?", "človek", "repeater", "room", "senzor"] as const;

// A packet from push LOG_RX_DATA: [0x88, snr*4, rssi, raw]. Raw: header (route type bits 0-1, payload type bits
// 2-5), 4 transport bytes for route types 0 and 3, path length (hops bits 0-5, hash size - 1 bits 6-7), the path
// (one hash per repeater that passed a flood packet on, the first is the one that heard the sender), the payload.
// An advert's payload starts with the sender's public key; its app data ends with the name.
export const parsePacket = (frame: Uint8Array) => {
  const snr = new Int8Array(frame.buffer, frame.byteOffset)[1]! / 4;
  const rssi = new Int8Array(frame.buffer, frame.byteOffset)[2]!;
  const raw = frame.subarray(3);
  const route = raw[0]! & 3;
  const payloadType = (raw[0]! >> 2) & 15;
  let at = 1 + (route === 0 || route === 3 ? 4 : 0);
  const hops = raw[at]! & 63, hashSize = ((raw[at]! >> 6) & 3) + 1;
  at++;
  const path = Array.from({ length: hops }, (_, i) => hex(raw.subarray(at + i * hashSize, at + (i + 1) * hashSize)));
  const payload = raw.subarray(at + hops * hashSize);
  const flood = route <= 1;
  let advert: { key: string; type: number; name: string } | undefined;
  if (payloadType === PAYLOAD_ADVERT && payload.length >= 101) {
    const flags = payload[100]!;
    let a = 101 + (flags & 0x10 ? 8 : 0) + (flags & 0x20 ? 2 : 0) + (flags & 0x40 ? 2 : 0);
    advert = { key: hex(payload.subarray(0, 32)), type: flags & 15, name: flags & 0x80 ? cstr(payload.subarray(a)) : "" };
  }
  // Who sent what the radio heard: the last repeater of a flood path, or the sender itself when nobody passed it on
  // (known only for an advert). A direct packet's path is the route still ahead, so its sender is unknown.
  const heardFrom = flood && hops ? path.at(-1) : advert && (!flood || hops === 0) ? advert.key : undefined;
  // A message, request, response or returned path starts with one byte of the key of each end: to whom, from whom.
  const ends = [0, 1, 2, 8].includes(payloadType) && payload.length > 1;
  // A message on a channel starts with one byte of its key's hash.
  const channel = payloadType === PAYLOAD_CHANNEL && payload.length > 3 ? hex(payload.subarray(0, 1)) : undefined;
  return { snr, rssi, flood, hops, path, payloadType, payload, channel, advert, heardFrom, ...(ends ? { to: hex(payload.subarray(0, 1)), from: hex(payload.subarray(1, 2)) } : {}) };
};

// A repeater's answer to Radio.discover(), from push `control`: [0x8e, snr*4, rssi, path length, 0x92, the snr*4 it heard
// the question with, tag, public key]. Anything else is undefined.
export const discovered = (frame: Uint8Array) => {
  const signed = new Int8Array(frame.buffer, frame.byteOffset);
  if (frame[4] !== 0x92 || frame.length < 42) return;
  const tag = Buffer.from(frame.subarray(6, 10)).readUInt32LE();
  return { key: hex(frame.subarray(10, 42)), snr: signed[1]! / 4, heardMe: signed[5]! / 4, tag };
};

// On the modem every megabyte costs his credit: no copies of threads (3 MB) and no list of nodes (60 MB) then.
export const onModem = () => {
  try { return /\bdev (ww|ppp)/.test(execFileSync("ip", ["route", "get", "1.1.1.1"], { encoding: "utf8" })); } catch { return false; }
};

export const loadDirectory = (): Known[] => {
  try { return JSON.parse(readFileSync(DIRECTORY, "utf8")) as Known[]; } catch { return []; }
};

// map.meshcore.io sends every node in the world (60 MB); only Slovakia's repeaters and rooms are kept.
export const refreshDirectory = async (maxAgeDays = 7) => {
  if (loadDirectory()[0]?.lat && Date.now() - statSync(DIRECTORY).mtimeMs < maxAgeDays * 86400_000) return false;
  const r = await fetch(MAP, { signal: AbortSignal.timeout(120_000) });
  if (!r.ok) throw new Error(`map.meshcore.io: HTTP ${r.status}`);
  const all = (await r.json()) as { public_key: string; type: number; adv_name: string; adv_lat: number; adv_lon: number; last_advert: string }[];
  const near = all.filter((n) => n.type >= 2 && n.adv_lat > AREA.lat[0] && n.adv_lat < AREA.lat[1] && n.adv_lon > AREA.lon[0] && n.adv_lon < AREA.lon[1]);
  mkdirSync(join(homedir(), ".cache/meshcore"), { recursive: true });
  writeFileSync(DIRECTORY, JSON.stringify(near.map((n): Known => ({ key: n.public_key, name: n.adv_name, type: n.type, lat: n.adv_lat, lon: n.adv_lon, last: Math.floor(Date.parse(n.last_advert) / 1000) }))));
  return true;
};

// A hash (or a whole key) to a name: the radio's contacts first, then the map. A 1-byte hash often fits several
// nodes: then the first with "?".
export const nameOf = (hash: string, known: Known[]) => {
  const hits = known.filter((k) => k.key.startsWith(hash));
  if (!hits.length) return hash;
  return hits.length === 1 || hash.length >= 64 ? hits[0]!.name : `${hits[0]!.name}?`;
};

// Everything heard in this session, by node.
export type Heard = { id: string; name: string; snr: number; rssi: number; last: number; count: number; heardMe?: number };
export class NodeLog {
  nodes = new Map<string, Heard>();
  packets = 0;
  private known: () => Known[];
  private selfKey: () => string | undefined;
  constructor(known: () => Known[], selfKey: () => string | undefined) {
    this.known = known;
    this.selfKey = selfKey;
  }

  add(frame: Uint8Array) {
    const p = parsePacket(frame);
    const now = Date.now();
    this.packets++;
    if (p.heardFrom) {
      const n = this.nodes.get(p.heardFrom) ?? { id: p.heardFrom, name: "", snr: 0, rssi: 0, last: 0, count: 0 };
      n.name = p.advert && p.advert.key === p.heardFrom && p.advert.name ? p.advert.name : nameOf(p.heardFrom, this.known());
      Object.assign(n, { snr: p.snr, rssi: p.rssi, last: now, count: n.count + 1 });
      this.nodes.set(p.heardFrom, n);
    }
    // This radio's own flood advert coming back: the first repeater on its path heard this radio directly.
    const self = this.selfKey();
    if (p.advert && self && p.advert.key === self && p.hops) {
      const id = p.path[0]!;
      const n = this.nodes.get(id) ?? { id, name: nameOf(id, this.known()), snr: p.snr, rssi: p.rssi, last: now, count: 0 };
      n.heardMe = now;
      this.nodes.set(id, n);
    }
    return p;
  }

  // A message from a known radio that came straight, not through a repeater: its raw packet does not name the sender.
  direct(key: string, name: string, snr: number) {
    const n = this.nodes.get(key) ?? { id: key, name, snr, rssi: 0, last: 0, count: 0 };
    Object.assign(n, { name, snr, last: Date.now(), count: n.count + 1 });
    this.nodes.set(key, n);
  }

  list() {
    return [...this.nodes.values()].sort((a, b) => b.last - a.last);
  }
}
