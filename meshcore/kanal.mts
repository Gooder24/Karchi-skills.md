// MeshCore channels: the keys, the Slovak network's list and what a channel's packet looks like on the air.
import { createCipheriv, createHash } from "node:crypto";

const sha = (data: string | Buffer) => createHash("sha256").update(data).digest();

// A channel with # is open: its key comes from its name, so whoever knows the name is in. Also how a region's key is made.
export const openSecret = (name: string) => sha(name).subarray(0, 16).toString("hex");
export const regionKey = (region: string) => openSecret(`#${region}`);
export const channelHash = (secret: string) => sha(Buffer.from(secret, "hex")).subarray(0, 1).toString("hex");

export const PUBLIC = { name: "Public", secret: Buffer.from("izOH6cXN6mrJ5e26oRXNcg==", "base64").toString("hex") };

// `region`: the repeaters that pass it on. The list is the Slovak network's (mesh.om3kff.sk/channels.html); #skauting with
// region sk is what Vzdušný skauting recommends (program.mustangy.sk/projekty/meshcore).
export const CATALOGUE = [
  { name: "Public", region: "", about: "Everybody in reach, in English" },
  { name: "#skauting", region: "sk", about: "Scouts, Vzdušný skauting" },
  { name: "#slovakia", region: "sk", about: "All of Slovakia" },
  { name: "#zilina", region: "sk-za", about: "Žilina" },
  { name: "#stred", region: "sk-stred", about: "Central Slovakia" },
  { name: "#zapad", region: "sk-zapad", about: "Western Slovakia" },
  { name: "#vychod", region: "sk-vychod", about: "Eastern Slovakia" },
  { name: "#bratislava", region: "sk-ba", about: "Bratislava" },
  { name: "#kosice", region: "sk-ke", about: "Košice" },
  { name: "#nitra", region: "sk-nr", about: "Nitra" },
  { name: "#poprad", region: "sk-pp", about: "Poprad" },
  { name: "#presov", region: "sk-po", about: "Prešov" },
  { name: "#prievidza", region: "sk-pd", about: "Prievidza" },
  { name: "#turiec", region: "sk-mt", about: "Turiec, Martin" },
  { name: "#zvolen", region: "sk-zv", about: "Zvolen" },
  { name: "#hamradio", region: "", about: "Radio amateurs" },
  { name: "#alerts", region: "", about: "Warnings" },
  { name: "#cs", region: "cs", about: "Czechia and Slovakia" },
  { name: "#hungary", region: "hu", about: "Hungary" },
  { name: "#austria", region: "at", about: "Austria" },
];
export const FIRST = ["Public", "#skauting", "#slovakia", "#zilina"];

// The encrypted part of a channel message (after the channel's hash and the MAC), the same in every copy of the packet:
// a repeater heard sending it passed this very message on. AES-128 in single blocks, filled up with zeros.
export const onAir = (secret: string, sender: string, text: string, at: number) => {
  const plain = Buffer.concat([Buffer.alloc(5), Buffer.from(`${sender}: ${text}`)]);
  plain.writeUInt32LE(at);
  const cipher = createCipheriv("aes-128-ecb", Buffer.from(secret, "hex"), null).setAutoPadding(false);
  return Buffer.concat([cipher.update(Buffer.concat([plain, Buffer.alloc(-plain.length & 15)])), cipher.final()]).toString("hex");
};
