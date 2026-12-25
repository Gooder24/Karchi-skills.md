// The x270 side of T3 over the mesh: the asus gateway (mesh-t3) through this machine's radio, and whether asus is
// in reach over the tailnet. Used by `mesh t3`, `mesh chat`, `mesh app` and `mesh auto`.
import { spawnSync } from "node:child_process";
import { connect } from "node:net";
import { existsSync } from "node:fs";
import { FILE, Store, keep } from "./kanaly.mts";
import { GATEWAY } from "./meter.mts";
import { MAX_TEXT, PUSH, Radio, commandParts, radioCopies, type Message } from "./radio.mts";

export { GATEWAY };
// The Tailscale address of a machine by its Tailscale name; addresses are not written in this public repo.
const tailnetIp = (name: string) =>
  spawnSync("tailscale", ["ip", "-4", name], { encoding: "utf8", timeout: 10_000 }).stdout?.trim().split("\n")[0] || name;
// T3 reaches asus by ssh, so its ssh port says whether asus is in reach (MESH_AUTO_PROBE=host:port).
export const PROBE = process.env.MESH_AUTO_PROBE ?? `${tailnetIp("asus-vivobook-x1504v")}:22`;

// onText gets every piece of the gateway's replies as it comes (every piece of a reply but the first starts with »): the pieces of one reply joined give its text, a
// status line ends with a line break, the reply's last piece with ■. send() sends one command and resolves to an
// error message, or undefined once every part was delivered.
export const openGateway = async (onText: (text: string, m: Message) => void, onError?: (e: Error) => void) => {
  const radio = await Radio.open();
  let gw, self, others = (_m: Message) => {};
  try {
    self = await radio.start();
    const contacts = await radio.contacts();
    gw = contacts.find((c) => c.key === GATEWAY);
    if (!gw) throw new Error("this radio does not know the asus gateway (mesh contacts; asus runs mesh advert)");
    // What other people write meanwhile is for the Mesh tab, where this machine has one (mesh auto made its store).
    if (existsSync(FILE)) others = keep(radio, new Store(), () => contacts);
    (await radio.drain()).forEach((m) => others(m)); // older ones are not answers to this session's commands
  } catch (e) {
    radio.close(); // frees the radio's lock, so the next try can take it
    throw e;
  }
  let showing = Promise.resolve();
  // A piece the gateway's radio sent twice (its ack lost) comes with the same timestamp: shown once.
  const isCopy = radioCopies();
  const show = () => (showing = showing.then(async () => {
    for (const m of await radio.drain()) {
      if (!gw.key.startsWith(m.from)) others(m);
      else if (!isCopy(m.from, m.timestamp, m.text)) onText(m.text, m);
    }
  }).catch((e: Error) => onError?.(e))); // a radio that went away is also reported by onClose
  // The reply can start before the radio confirms the command's delivery, so listen before sending.
  radio.onPush((f) => { if (f[0] === PUSH.msgWaiting) void show(); });
  let sending = Promise.resolve<string | undefined>(undefined);
  let lastAt = 0;
  const send = (command: string) => (sending = sending.then(async () => {
    try {
      // One message carries 160 B; a longer command goes as marked parts (radio.mts commandParts).
      const parts = commandParts(command);
      for (const [i, p] of parts.entries()) {
        // never the second of the message before, or the gateway would take a repeated command („áno“, v) for a copy
        const at = lastAt = Math.max(Math.floor(Date.now() / 1000), lastAt + 1);
        const r = await radio.sendText(gw.key, p, 0, at);
        // „príjem nepotvrdil“: the whole command went out but asus did not confirm (it may still have it). A part before
        // the last: the rest never went, so asus cannot act on it.
        if (!r.delivered) return i === parts.length - 1 ? `${gw.name} príjem nepotvrdil` : `${gw.name} nedostal časť ${i + 1}/${parts.length}`;
      }
      void show();
      return undefined;
    } catch (e) {
      return e instanceof Error ? e.message : String(e);
    }
  }));
  return { radio, send, self, gateway: gw };
};
export type Gateway = Awaited<ReturnType<typeof openGateway>>;

export const reachable = (target = PROBE) =>
  new Promise<boolean>((resolve) => {
    const i = target.lastIndexOf(":");
    const s = connect({ host: target.slice(0, i), port: Number(target.slice(i + 1)), timeout: 3000 });
    const end = (ok: boolean) => { s.destroy(); resolve(ok); };
    s.once("connect", () => end(true));
    s.once("timeout", () => end(false));
    s.once("error", () => end(false));
  });
