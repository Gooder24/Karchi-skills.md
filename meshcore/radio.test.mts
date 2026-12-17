// node --test meshcore/radio.test.mts
import assert from "node:assert/strict";
import { LOST_END, LOST_START, replies } from "./relacia.mts";
import { NodeLog, nameOf } from "./uzly.mts";
import { address, shortId } from "./zrkadlo.mts";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { mkdtempSync, rmSync } from "node:fs";
import { createInterface } from "node:readline";
import { connect } from "node:net";
import { GATEWAY, Meter, advertPacket, channelPacket, textPacket } from "./meter.mts";
import { PUBLIC, channelHash, onAir, openSecret, regionKey } from "./kanal.mts";
import { Hub, Store, keep, matchSlots } from "./kanaly.mts";
import { channelMessage, chunks, lockRadio, radioCopies, relayHops, u32, type ChannelMessage, type Radio, type Slot } from "./radio.mts";

const fits = (pieces: string[], size: number) => pieces.every((p) => p.length > 0 && Buffer.byteLength(p) <= size);

test("a thread list splits between lines, not inside a title", () => {
  const list = "66cd33 ▶ X270 Mesh Access via Exter\ndfd261 ✓ Drafty správ pre žiakov\nc313ef ✓ Porovnanie promptovania s \n5e6e4f ✓ Firemné zdieľanie a správa\n2ac59f ✓ Obsah úložiska a odstránen";
  const pieces = chunks(list, 140);
  assert.equal(pieces.join(""), list);
  assert.ok(fits(pieces, 140));
  assert.ok(pieces[0]!.endsWith("\n"));
});

test("prose splits at a space", () => {
  const text = "slovo ".repeat(80);
  const pieces = chunks(text, 140);
  assert.equal(pieces.join(""), text);
  assert.ok(fits(pieces, 140));
  assert.ok(pieces.slice(0, -1).every((p) => p.endsWith(" ")));
});

test("text without spaces still fits and never splits a UTF-8 character", () => {
  for (const text of ["ž".repeat(200), "a".repeat(400), "👍".repeat(90)]) {
    const pieces = chunks(text, 140);
    assert.equal(pieces.join(""), text);
    assert.ok(fits(pieces, 140));
  }
});

test("a short text is one piece", () => {
  assert.deepEqual(chunks("? | ls", 160), ["? | ls"]);
});

// /dev/null stands in for the radio's tty: the lock is named after the device, it never opens it.
test("of eight programs that want the radio at once, exactly one gets it", async () => {
  const tries = await Promise.allSettled(Array.from({ length: 8 }, () => lockRadio("/dev/null")));
  const won = tries.filter((t) => t.status === "fulfilled");
  assert.equal(won.length, 1);
  assert.ok(tries.every((t) => t.status === "fulfilled" || /používa iný program/.test(String(t.reason))));
  (won[0] as PromiseFulfilledResult<() => void>).value();
  await new Promise((r) => setTimeout(r, 50));
  (await lockRadio("/dev/null"))();
});

test("a program that only listens lets the radio go to the one that asks, and does not take it from anybody", async () => {
  let asked = 0;
  const free = await lockRadio("/dev/null", () => { asked++; free(); });
  const mine = await lockRadio("/dev/null");
  assert.equal(asked, 1);
  await assert.rejects(lockRadio("/dev/null", () => {}), /používa iný program/);
  mine();
});

test("a holder killed by SIGTERM or SIGKILL leaves the radio free", async () => {
  for (const signal of ["SIGTERM", "SIGKILL"] as const) {
    const child = spawn(process.execPath, ["--input-type=module", "-e",
      `const { lockRadio } = await import(${JSON.stringify(new URL("./radio.mts", import.meta.url).href)});
       await lockRadio("/dev/null"); console.log("locked"); setInterval(() => {}, 1000);`], { stdio: ["ignore", "pipe", "inherit"] });
    await once(child.stdout!, "data");
    await assert.rejects(lockRadio("/dev/null"), /používa iný program/);
    child.kill(signal);
    await once(child, "exit");
    (await lockRadio("/dev/null"))();
  }
});

// LOG_RX_DATA push: [0x88, snr*4, rssi, header, (4 transport bytes), path length, path…, payload…]
test("a flood packet passed on by repeaters counts its hops, whatever the hash size", () => {
  assert.equal(relayHops(Uint8Array.from([0x88, 40, 200, 0x11, 0x42, 1, 2, 3, 4, 9])), 2); // flood, 2 hops of 2 B
  assert.equal(relayHops(Uint8Array.from([0x88, 40, 200, 0x10, 7, 7, 7, 7, 0x01, 5, 9])), 1); // transport flood
  assert.equal(relayHops(Uint8Array.from([0x88, 40, 200, 0x11, 0x00, 9])), 0); // straight from a radio in range
  assert.equal(relayHops(Uint8Array.from([0x88, 40, 200, 0x12, 0x03, 1, 2, 3, 9])), 0); // direct: the path is the way ahead
});

// An advert's payload: public key 32, timestamp 4, signature 64, flags (type in bits 0-3, 0x80 a name follows), name.
const advert = (key: string, name: string, hops: string[]) => {
  const payload = [...Buffer.from(key, "hex"), 0, 0, 0, 0, ...new Array(64).fill(0), 0x82, ...Buffer.from(name)];
  return Uint8Array.from([0x88, 20, -90 & 0xff, 0x11, hops.length | (1 << 6), ...hops.flatMap((h) => [...Buffer.from(h, "hex")]), ...payload]);
};
const K = (b: string) => b.repeat(32);

test("a node is named by its advert, by the map from its path hash, and an echo of our advert marks who heard us", () => {
  const known = [{ key: `ccdd${"0".repeat(60)}`, name: "SK-ZA-Vlky", type: 2 }];
  const log = new NodeLog(() => known, () => K("0b"));
  const direct = log.add(advert(K("ab"), "SK-ZA-Test", []));
  assert.equal(direct.heardFrom, K("ab"));
  assert.equal(direct.snr, 5);
  assert.equal(direct.rssi, -90);
  const relayed = log.add(advert(K("ef"), "someone", ["aabb", "ccdd"]));
  assert.deepEqual(relayed.path, ["aabb", "ccdd"]);
  log.add(advert(K("0b"), "0B01CDBE", ["ccdd"]));
  const byId = new Map(log.list().map((n) => [n.id, n]));
  assert.equal(byId.get(K("ab"))?.name, "SK-ZA-Test");
  assert.equal(byId.get("ccdd")?.name, "SK-ZA-Vlky");
  assert.equal(byId.get("ccdd")?.count, 2);
  assert.ok(byId.get("ccdd")?.heardMe);
  assert.equal(log.packets, 3);
  assert.equal(nameOf("aa", [{ key: K("aa"), name: "A", type: 2 }, { key: `aa${K("bb").slice(2)}`, name: "B", type: 2 }]), "A?");
});

test("the gateway's reply pieces join until ■, a run status stands alone", () => {
  const r = replies();
  const one = (text: string, now?: number) => { const out = r(text, now); assert.ok(out.length <= 1, JSON.stringify(out)); return out[0]; };
  assert.deepEqual(one("▶ 03598d beží\n"), { kind: "running", short: "03598d", machine: "asus", raw: "▶ 03598d beží", body: "", status: "running" });
  assert.equal(one("03598d ✓: prvá časť\n"), undefined); // a piece of a reply may end with a line break too
  const done = one("»druhá [+2, v 03598d] ■");
  assert.equal(done?.short, "03598d");
  assert.equal(done?.status, "completed");
  assert.equal(done?.body, "prvá časť\ndruhá [+2, v 03598d]");
  assert.equal(one("? | ls [proj] ■")?.short, undefined);
  assert.equal(one("530c90 failed: boom ■")?.status, "failed");
  // a thread of another machine
  assert.equal(one("▶ 9f2c1a@dell beží\n")?.machine, "dell");
  const dell = one("9f2c1a@dell ? čaká: otázka ■");
  assert.deepEqual([dell?.short, dell?.machine, dell?.status, dell?.body], ["9f2c1a", "dell", "waiting-input", "otázka"]);
});

test("a reply whose last piece got lost does not swallow the next one", () => {
  const r = replies();
  assert.deepEqual(r("67bf6f@dell ✓: začiatok, "), []);
  // a continuation may begin with what looks like another reply's start: » says it belongs here
  assert.deepEqual(r("»d3b9d0@e540 ✓: citovaný riadok, "), []);
  const [lost, next] = r("d3b9d0@e540 ✓: celá odpoveď ■");
  assert.deepEqual([lost?.short, lost?.machine, lost?.status, lost?.body], ["67bf6f", "dell", undefined, `začiatok, d3b9d0@e540 ✓: citovaný riadok,${LOST_END}`]);
  assert.deepEqual([next?.short, next?.machine, next?.body], ["d3b9d0", "e540", "celá odpoveď"]);
  // a reply without a thread, a run status
  r("530c90 ✓: a");
  assert.deepEqual(r("nič ďalšie ■").map((x) => [x.short, x.body]), [["530c90", `a${LOST_END}`], [undefined, "nič ďalšie"]]);
  r("530c90 ✓: a");
  assert.deepEqual(r("▶ 530c90 beží\n").map((x) => x.kind), ["reply", "running"]);
  // a continuation whose start got lost has no thread
  assert.deepEqual(r("»koniec ■").map((x) => [x.short, x.body]), [[undefined, `${LOST_START}koniec`]]);
  // silence: flush gives the unfinished reply after GAP, not before
  r("530c90 ✓: a", 0);
  assert.deepEqual(r.flush(60_000), []);
  assert.deepEqual(r.flush(4 * 60_000).map((x) => x.body), [`a${LOST_END}`]);
  assert.deepEqual(r.flush(10 * 60_000), []);
});

test("the rest of a long reply (v) is marked as the continuation of the reply before it", () => {
  const add = replies();
  const [first] = add("5895c3 ✓: začiatok dlhej odpovede [+4, v 5895c3] ■");
  assert.equal(first?.cont, false);
  assert.equal(first?.status, "completed");
  const [rest] = add("5895c3@dell +: a jej pokračovanie ■");
  assert.deepEqual([rest?.short, rest?.machine, rest?.cont, rest?.body, rest?.status], ["5895c3", "dell", true, "a jej pokračovanie", undefined]);
});

test("a thread of another machine than asus goes over the radio as <short id>@<machine>", () => {
  assert.equal(address({ id: "530c904b-251f-449e-b4a1-000000000000" }), "530c90"); // a copy from before machines
  assert.equal(address({ id: "530c904b-251f-449e-b4a1-000000000000", machine: "asus" }), "530c90");
  assert.equal(address({ id: "mcp:launch:fa423c0a13f6", machine: "e540" }), "fa423c@e540");
});

test("every kind of T3 thread id gives a distinct 6-digit short id", () => {
  assert.equal(shortId("530c904b-251f-449e-b4a1-000000000000"), "530c90");
  assert.equal(shortId("mcp:03598d51-0000-4000-8000-000000000000"), "03598d");
  assert.equal(shortId("mcp:launch:fa423c0a13f64cdbea1b00255dc5fcf0c13075e99c63b35c676b2e0ca31886a5"), "fa423c");
  assert.equal(shortId("thread:project:mcp%3A06a8821f-ef97-443a-b049-6194029e0efb:407ebd95-4bc3-47cd-94f1-5705d34a4b20"), "407ebd");
  assert.equal(shortId("mesh:03598d"), "03598d");
});

// Without a radio, the way a window is when asus's gateway or another program holds it; a home of its own, since the
// session writes its copy of the threads there.
test("without a radio a new thread says why it did not go, and a long reply whose rest does not come says so", async () => {
  const home = mkdtempSync(join(tmpdir(), "mesh-test-"));
  const child = spawn(process.execPath, ["--input-type=module", "-e",
    `const { Relacia } = await import(${JSON.stringify(new URL("./relacia.mts", import.meta.url).href)});
     const r = new Relacia(() => {});
     r.autoMore = true;
     const newError = await r.newThread("scratch", "ahoj");
     const nothingWaits = r["pendingNew"].length === 0; // its reply would otherwise be taken for the next new thread's
     r["pendingNew"].push({ project: "", text: "otázka, ktorá prešla" });
     r["onReply"]({ kind: "reply", short: "abc123", machine: "asus", raw: "", body: "prvá časť [+5, v abc123]", status: "completed" });
     await new Promise((done) => setTimeout(done, 50));
     const lost = Object.keys(r.mirror.threads).find((id) => id.startsWith("mesh:"));
     r.fetching.set(lost, Date.now() - 61_000); r.waiting.set(lost, Date.now() - 61_000); r["asked"].set(lost, { what: "v", at: Date.now() - 61_000 }); r["dropStale"]();
     await r.ask(lost, "s"); // undelivered: the reply still has to start over
     const restLost = r.restLost.has(lost) && !r.waiting.has(lost) && !r.fetching.has(lost);
     r["sendRaw"] = async () => undefined; // from here every command reaches asus
     await r.ask(lost, "s");
     r["asked"].get(lost).at -= 61_000; r["dropStale"](); // and its reply is lost
     const replayLost = r.restLost.has(lost) && !r.waiting.has(lost);
     const { LOST_END } = await import(${JSON.stringify(new URL("./relacia.mts", import.meta.url).href)});
     r["onReply"]({ kind: "reply", short: "abc123", machine: "asus", raw: "", body: "začiatok odznova" + LOST_END, status: "completed" });
     const cutStillLost = r.restLost.has(lost); // the replay's end got lost too
     r["onReply"]({ kind: "reply", short: "abc123", machine: "asus", raw: "", body: "celá odpoveď odznova", status: "completed" });
     const whole = !r.restLost.has(lost);
     const stub = Object.values(r.mirror.threads).find((t) => t.messages.some((m) => m.text.startsWith("prvá časť")));
     console.log(JSON.stringify({ newError, nothingWaits, stub: !!stub, fetching: r.fetching.size, restLost, replayLost, cutStillLost, whole }));`],
    { env: { ...process.env, HOME: home }, stdio: ["ignore", "pipe", "inherit"] });
  let out = "";
  child.stdout!.on("data", (d: Buffer) => { out += d; });
  await once(child, "exit");
  rmSync(home, { recursive: true });
  assert.deepEqual(JSON.parse(out), { newError: "rádio nie je pripojené", nothingWaits: true, stub: true, fetching: 0, restLost: true, replayLost: true, cutStillLost: true, whole: true });
});

test("the window shows a long reply as one message, and the same reply fetched again in place of an incomplete one", async () => {
  const { joined, LOST_END } = await import("./relacia.mts");
  const radio = (text: string, cont?: true) => ({ role: "assistant" as const, text, via: "mesh" as const, ...(cont ? { cont } : {}) });
  const again = (text: string) => ({ ...radio(text), again: true as const }); // the reply an s asked for
  assert.deepEqual(joined([radio("prvý riadok\n [+2, v abc123]"), radio("druhý riadok", true)]).map((m) => m.text), ["prvý riadok\ndruhý riadok"]);
  assert.deepEqual(joined([radio("Odpoveď začína" + LOST_END), again("Odpoveď začína a končí")]).map((m) => m.text), ["Odpoveď začína a končí"]);
  assert.deepEqual(joined([radio("Odpoveď začína\n [+3, v abc123]"), again("Odpoveď začína znova")]).map((m) => m.text), ["Odpoveď začína znova"]);
  // fetched again after a message was typed: in its old place, above that message
  assert.deepEqual(joined([radio("Odpoveď začína" + LOST_END), { role: "user", text: "nová otázka" }, again("Odpoveď začína a končí")]).map((m) => m.text),
    ["Odpoveď začína a končí", "nová otázka"]);
  // an incomplete reply and then a different one: both stay
  assert.deepEqual(joined([radio("Prvá" + LOST_END), again("Iná odpoveď")]).length, 2);
  // a new answer that only begins the same way was not asked for again: it stays below its question
  assert.deepEqual(joined([radio("Odpoveď začína" + LOST_END), { role: "user", text: "otázka" }, radio("Odpoveď začína inak")]).length, 3);
  assert.deepEqual(joined([radio("hotová odpoveď"), radio("ďalšia odpoveď")]).length, 2);
  // a message typed while the rest was still coming stays after the whole reply
  const typed = joined([radio("začiatok\n [+1, v abc123]"), { role: "user", text: "otázka" }, radio("koniec", true)]);
  assert.deepEqual(typed.map((m) => m.text), ["začiatok\nkoniec", "otázka"]);
});

test("a reply that comes before the radio confirms its command does not leave the thread waiting", async () => {
  const home = mkdtempSync(join(tmpdir(), "mesh-test-"));
  const child = spawn(process.execPath, ["--input-type=module", "-e",
    `const { Relacia } = await import(${JSON.stringify(new URL("./relacia.mts", import.meta.url).href)});
     const r = new Relacia(() => {});
     let n = 0; r["newReq"] = () => String(++n); // numbers 1, 2, … here
     r["pendingNew"].push({ project: "", text: "otázka" });
     r["onReply"]({ kind: "reply", short: "abc123", machine: "asus", raw: "", body: "odpoveď", status: "completed" });
     const id = Object.keys(r.mirror.threads).find((k) => k.startsWith("mesh:"));
     r["sendRaw"] = async () => { await new Promise((done) => setTimeout(done, 20)); return undefined; };
     const asking = r.ask(id, "s");
     await new Promise((done) => setTimeout(done, 5));
     r["onReply"]({ kind: "reply", short: "abc123", machine: "asus", raw: "", body: "odpoveď znova", status: "completed" });
     await asking;
     const early = r.waiting.has(id);
     r.restLost.clear(); r["lost"](id, true);
     const reopened = new Relacia(() => {}).restLost.has(id); // a window opened again still knows the part is missing
     r["onReply"]({ kind: "reply", short: "abc123", machine: "asus", raw: "", body: "zvyšok predošlej", status: "completed", cont: true });
     r["sendRaw"] = async () => { r["onReply"]({ kind: "reply", short: "abc123", machine: "asus", raw: "", body: "ešte zvyšok", status: "completed", cont: true }); return undefined; };
     await r.write(id, "nová otázka"); // the rest of the reply before comes while it is sent
     r["onReply"]({ kind: "reply", short: "abc123", machine: "asus", raw: "", body: "a ešte po doručení", status: "completed", cont: true });
     r["asked"].set(id, { what: "v", at: Date.now() - 61_000 }); r["dropStale"](); // a lost part does not end the wait for the answer
     const newWaits = r.waiting.has(id);
     r["onReply"]({ kind: "reply", short: "abc123", machine: "asus", raw: "", body: "neskorá časť", status: "completed", cont: true });
     const lateClears = !r.restLost.has(id); // it only came late
     // Posledná odpoveď while the rest is being fetched, and its reply lost: nothing stays "on its way"
     r.fetching.set(id, Date.now()); r["asked"].set(id, { what: "v", at: Date.now() });
     r["sendRaw"] = async () => undefined;
     await r.ask(id, "s");
     r["asked"].get(id).at -= 61_000; r["dropStale"]();
     const notStuck = !r.fetching.has(id);
     // Posledná odpoveď while a v's part is still on its way: that part does not start fetching again
     r.autoMore = true;
     r.fetching.set(id, Date.now()); r["asked"].set(id, { what: "v", at: Date.now() });
     await r.ask(id, "s");
     r["onReply"]({ kind: "reply", short: "abc123", machine: "asus", raw: "", body: "časť na ceste [+2, v abc123]", status: "completed", cont: true });
     const sStays = r["asked"].get(id)?.what === "s" && !r.fetching.has(id);
     r.autoMore = false;
     r["sendRaw"] = async () => undefined;
     // the earlier reply again while the agent works on the new message, back before the radio confirms the s
     r["sendRaw"] = async () => { r["onReply"]({ kind: "reply", short: "abc123", machine: "asus", raw: "", body: "odpoveď znova", status: "running" }); return undefined; };
     await r.ask(id, "s");
     let stillWaits = r.waiting.has(id);
     // an s and right after it a message: the s's reply comes while the message is being sent
     r["onReply"]({ kind: "reply", short: "abc123", machine: "asus", raw: "", body: "odpoveď na tú otázku", status: "completed" });
     r["sendRaw"] = async () => undefined;
     await r.ask(id, "s");
     r["sendRaw"] = async () => { r["onReply"]({ kind: "reply", short: "abc123", machine: "asus", raw: "", body: "odpoveď na s", status: "completed" }); return undefined; };
     await r.write(id, "ďalšia otázka");
     stillWaits &&= r.waiting.has(id);
     r["onReply"]({ kind: "reply", short: "abc123", machine: "asus", raw: "", body: "odpoveď na novú otázku", status: "completed" });
     // what a new thread sends: ~model only when it is not the default, a picked model leaves the text alone
     const sent = [];
     r["sendRaw"] = async (c) => { sent.push(c); return undefined; };
     await r.newThread("weft", "~/weft padá", "haiku"); await r.newThread("scratch", "ahoj", "opus"); await r.newThread("", "~sol ahoj");
     await r.newThread("scratch", "pokračuj", "sol", "0e1543@dell");
     // a thread that goes on from one on dell runs on dell: its first reply makes a stub there
     r["pendingNew"].splice(0); r["pendingNew"].push({ project: "Weft", text: "pokračuj", machine: "dell" });
     r["onReply"]({ kind: "reply", short: "def456", machine: "dell", raw: "", body: "beží na delli", status: "completed" });
     const stub = r.mirror.threads["mesh:def456@dell"];
     sent.push(stub && stub.machine === "dell" ? "stub on dell" : "no stub");
     // once the copy brings the real thread, the list shows it once
     r.mirror.threads["mcp:def45600-0000"] = { ...stub, id: "mcp:def45600-0000", messages: [] };
     sent.push(r.threads().filter((t) => t.id.includes("def456")).map((t) => t.id).join(","));
     // the copy brings the new thread before its first reply: the reply goes to it and it is the one opened
     const { addMessage } = await import(${JSON.stringify(new URL("./zrkadlo.mts", import.meta.url).href)});
     await r.newThread("scratch", "skôr v kópii ako odpoveď", "opus");
     r.mirror = addMessage("mcp:77777700-0000", { role: "user", text: "skôr v kópii ako odpoveď" }, { machine: "asus", title: "skôr v kópii", project: "", status: "running" });
     r["onReply"]({ kind: "reply", short: "777777", machine: "asus", req: "5", raw: "", body: "prvá odpoveď", status: "completed" });
     sent.push(r.newRequest?.thread === "mcp:77777700-0000" && !r["pendingNew"].some((p) => p.text === "skôr v kópii ako odpoveď") && !r.mirror.threads["mesh:777777"] ? "claimed" : "not claimed");
     // an older thread whose stub the copy replaced answers while a new one waits: the new one keeps waiting
     r.mirror = addMessage("mesh:888888", { role: "user", text: "staré cez rádio" }, { machine: "asus", title: "staré", project: "", status: "running" });
     await r.newThread("scratch", "nové čaká", "opus");
     const { saveMirror } = await import(${JSON.stringify(new URL("./zrkadlo.mts", import.meta.url).href)});
     const copy = r.mirror; delete copy.threads["mesh:888888"];
     copy.threads["mcp:88888800-0000"] = { id: "mcp:88888800-0000", machine: "asus", project: "", title: "staré", status: "completed", waiting: false, settled: false, updatedAt: new Date().toISOString(), messages: [] };
     saveMirror(copy); r.mirror = copy;
     r["onReply"]({ kind: "reply", short: "888888", machine: "asus", raw: "", body: "odpoveď starému", status: "completed" });
     sent.push(r["pendingNew"].some((p) => p.text === "nové čaká") && r.newRequest.state === "doručené" ? "old not claimed" : "old claimed");
     r.dropNew(r.newRequest.req);
     sent.push(r["pendingNew"].find((p) => p.text === "nové čaká")?.dropped ? "let go" : "still waits");
     // a new thread the gateway could not start: its message waits no more and the window is told why
     r["pendingNew"].push({ project: "", text: "staršie, ešte bez odpovede", machine: "asus", req: "x1" }, { project: "", text: "nepôjde", machine: "dell", req: "x2" });
     r.newRequest = { req: "x2", text: "nepôjde", project: "", machine: "dell", state: "doručené" };
     r["onReply"]({ kind: "reply", raw: "new%x2: ! dell: ssh: connect to host dell port 22: Connection timed out", body: "" });
     sent.push(r["pendingNew"].filter((p) => !p.dropped).map((p) => p.text).join() === "staršie, ešte bez odpovede" && r.newRequest.state === "odmietnuté" && r.newRequest.maybe === false && /dell/.test(r.newRequest.error ?? "") ? "error back" : "error lost");
     console.log(JSON.stringify({ waiting: early, reopened, newWaits, lateClears, notStuck, sStays, stillWaits, answered: !r.waiting.has(id), sent }));`],
    { env: { ...process.env, HOME: home }, stdio: ["ignore", "pipe", "inherit"] });
  let out = "";
  child.stdout!.on("data", (d: Buffer) => { out += d; });
  await once(child, "exit");
  rmSync(home, { recursive: true });
  assert.deepEqual(JSON.parse(out), { waiting: false, reopened: true, newWaits: true, lateClears: true, notStuck: true, sStays: true, stillWaits: true, answered: true, sent: ["new weft ~haiku %1 ~/weft padá", "new scratch %2 ahoj", "new ~sol %3 ahoj", "new ~sol ^0e1543@dell %4 pokračuj", "stub on dell", "mcp:def45600-0000", "new scratch %5 skôr v kópii ako odpoveď", "claimed", "new scratch %6 nové čaká", "old not claimed", "let go", "error back"] });
});

test("a new thread over the radio may name its model: new [proj] [~model] text", async () => {
  const { parseNew, startFlags, modelLabel } = await import("./modely.mts");
  const projects = { scratch: 1, weft: 1 };
  assert.deepEqual(parseNew("weft ~haiku ahoj svet", projects, "scratch"), { project: "weft", model: (await import("./modely.mts")).MODELS[2], from: undefined, req: undefined, body: "ahoj svet" });
  // ^address: the thread a new one goes on from
  assert.deepEqual(parseNew("weft ~sol ^0e1543@dell pokračuj", projects, "scratch").from, "0e1543@dell");
  assert.equal(parseNew("^0e1543 pokračuj", projects, "scratch").body, "pokračuj");
  assert.equal(parseNew("~sol ahoj", projects, "scratch").model?.model, "gpt-6.2-sol");
  // without ~model the gateway starts the window's default, so its label is true
  assert.deepEqual(parseNew("ahoj ~haiku", projects, "scratch"), { project: "scratch", model: (await import("./modely.mts")).MODELS[0], from: undefined, req: undefined, body: "ahoj ~haiku" });
  // %req is the last token: what follows is text, also when it looks like a token
  assert.deepEqual([parseNew("weft ~sol %1a ~haiku je slovo", projects, "scratch")].map((n) => [n.model?.alias, n.req, n.body]), [["sol", "1a", "~haiku je slovo"]]);
  assert.equal(parseNew("^1234567 text", projects, "scratch").from, undefined); // a token ends at a space
  assert.equal(parseNew("~gpt9 %q1 ahoj", projects, "scratch").req, "q1"); // a refusal knows its request too
  assert.match(parseNew("~gpt9 ahoj", projects, "scratch").error ?? "", /neznámy model ~gpt9/);
  assert.deepEqual(startFlags(parseNew("~neon x", projects, "scratch").model!),
    ["--provider", "antigravity_m_j", "--model", "gemini-4-neon", "--option", "thought_level=high"]);
  // as T3's composer names them
  assert.equal(modelLabel({ instanceId: "claudeAgent", model: "claude-opus-5-5", options: [{ id: "effort", value: "xhigh" }] }), "Opus 5.5 Xhigh");
  assert.equal(modelLabel({ instanceId: "codex", model: "gpt-6.1-sol", options: [{ id: "reasoningEffort", value: "high" }] }), "Sol 6.1 High");
  assert.equal(modelLabel({ instanceId: "opencode", model: "opencode/deepseek-v4.1-flash-free", options: [{ id: "variant", value: "t3:default" }] }), "Deepseek V4.1 Flash Free");
  assert.equal(modelLabel({ instanceId: "opencode", model: "opencode-go/kimi-k3.1-pro" }), "Kimi K3.1 Pro");
  assert.equal(modelLabel({ instanceId: "antigravity_m_j", model: "gemini-4-neon-medium" }), "Gemini 4 Neon Medium");
});

test("each answer finds its own new thread by the number the gateway echoes", async () => {
  const [one] = replies()("abc123%5 ✓: hotovo ■");
  const [run] = replies()("▶ abc123@dell%2a beží\n");
  assert.deepEqual([one?.short, one?.req, one?.body, run?.machine, run?.req], ["abc123", "5", "hotovo", "dell", "2a"]);
  const [late] = replies()("abc123%5 ▶: beží už 30 min; odpoveď si neskôr vypýtaj cez Posledná odpoveď (s abc123) ■");
  assert.deepEqual([late?.status, late?.body.slice(0, 14)], ["running", "beží už 30 min"]);
  const home = mkdtempSync(join(tmpdir(), "mesh-test-"));
  const child = spawn(process.execPath, ["--input-type=module", "-e",
    `const { Relacia } = await import(${JSON.stringify(new URL("./relacia.mts", import.meta.url).href)});
     const r = new Relacia(() => {});
     let n = 0; r["newReq"] = () => String(++n);
     r["sendRaw"] = async () => undefined;
     await r.newThread("scratch", "A", "opus"); // %1
     r.dropNew(r.newRequest.req); // Nečakať
     await r.newThread("scratch", "B", "opus"); // %2
     r["onReply"]({ kind: "reply", short: "aaaaaa", machine: "asus", req: "1", raw: "", body: "neskorá odpoveď A", status: "completed" });
     // A's late answer: a row of its own, but the window keeps waiting for B
     const aIgnored = r.mirror.threads["mesh:aaaaaa"]?.title === "A" && r.newRequest.text === "B" && r.newRequest.state === "doručené" && r["pendingNew"].map((p) => p.text).join() === "B";
     r["onReply"]({ kind: "reply", raw: "new%1: ! dell: neskoré odmietnutie A", body: "" });
     const bKept = r["pendingNew"].map((p) => p.text).join() === "B";
     r["onReply"]({ kind: "reply", short: "bbbbbb", machine: "asus", req: "2", raw: "", body: "odpoveď B", status: "completed" });
     // A's send fails only after Nečakať and after B went: B stays
     let fail; r["sendRaw"] = () => new Promise((done) => { fail = done; });
     const a2 = r.newThread("scratch", "A2", "opus"); r.dropNew(r.newRequest.req);
     r["sendRaw"] = async () => undefined; await r.newThread("scratch", "B2", "opus");
     fail("rádio nie je pripojené"); await a2;
     const b2Kept = r["pendingNew"].some((p) => p.text === "B2");
     // a radio reply that no longer asks him anything clears „čaká na teba“
     r.mirror.threads["mesh:bbbbbb"].waiting = true;
     r["onReply"]({ kind: "reply", short: "bbbbbb", machine: "asus", raw: "", body: "hotovo", status: "completed" });
     const answered = r.mirror.threads["mesh:bbbbbb"].waiting === false;
     // the window's view: the session's newRequest; a late end of an older request does not touch the current one
     r.seenNew(r.newRequest?.req ?? "");
     let release; r["sendRaw"] = () => new Promise((done) => { release = done; });
     const c = r.newThread("weft", "C", "sol", "bbbbbb");
     const cReq = r.newRequest.req;
     r.dropNew(cReq); const cDropped = r.newRequest.state === "zrušené";
     const cBack = { from: r.newRequest.from, model: r.newRequest.model, project: r.newRequest.project }; // what comes back
     r.seenNew(cReq);
     r["sendRaw"] = async () => undefined; await r.newThread("scratch", "D", "haiku");
     release("rádio nie je pripojené"); await c; // C's send fails late
     r["onReply"]({ kind: "reply", raw: "new%" + cReq + ": ! neskoro", body: "" }); // and is refused late
     const dWaits = r.newRequest.text === "D" && r.newRequest.state === "doručené";
     r["onReply"]({ kind: "reply", short: "dddddd", machine: "asus", req: r.newRequest.req, raw: "", body: "D beží", status: "completed" });
     const dStarted = r.newRequest.state === "založené" && r.newRequest.thread === "mesh:dddddd";
     r.dropNew(r.newRequest.req); // Nečakať too late: the thread is there, it stays
     const dKept = r.newRequest.state === "založené";
     // nothing answers for 35 minutes: the request ends and the window gets the text back
     r.seenNew(r.newRequest.req); await r.newThread("scratch", "E", "opus");
     r["pendingNew"].at(-1).at -= 36 * 60_000; r["dropStale"]();
     const eExpired = r.newRequest.text === "E" && r.newRequest.state === "odmietnuté";
     // sent but not confirmed: still waited for (marked maybe), and its answer opens it as usual
     r.seenNew(r.newRequest.req); r["sendRaw"] = async () => "CE216F02 príjem nepotvrdil";
     await r.newThread("scratch", "F", "opus"); const fReq = r.newRequest.req;
     const fMaybe = r.newRequest.state === "doručené" && r.newRequest.maybe === true;
     r["onReply"]({ kind: "reply", short: "ffffff", machine: "asus", req: fReq, raw: "", body: "F predsa beží", status: "completed" });
     const fRow = r.newRequest.state === "založené" && r.newRequest.thread === "mesh:ffffff";
     // a part before the last not confirmed: the rest never went, so nothing will answer
     r.seenNew(fReq); r["sendRaw"] = async () => "CE216F02 nedostal časť 1/2";
     await r.newThread("scratch", "G", "opus");
     const gFailed = r.newRequest.state === "nedoručené" && !r.newRequest.maybe && !r["pendingNew"].some((p) => p.text === "G");
     // settle and snooze over the radio: the copy shows it at once when asus confirms
     const sent = []; r["sendRaw"] = async (c) => { sent.push(c); return undefined; };
     await r.organize("mesh:bbbbbb", "settle");
     r["onReply"]({ kind: "reply", short: "bbbbbb", machine: "asus", raw: "", body: "settle", status: "completed" });
     await r.organize("mesh:bbbbbb", "snooze", "2026-12-20T07:00:00Z");
     r["onReply"]({ kind: "reply", short: "bbbbbb", machine: "asus", raw: "", body: "snooze 2026-12-20T07:00:00Z", status: "completed" });
     // pin and a thread's model, as T3's sidebar and model picker
     await r.organize("mesh:bbbbbb", "pin");
     r["onReply"]({ kind: "reply", short: "bbbbbb", machine: "asus", raw: "", body: "pin", status: "completed" });
     await r.organize("mesh:bbbbbb", "model", "sol");
     r["onReply"]({ kind: "reply", short: "bbbbbb", machine: "asus", raw: "", body: "model sol", status: "completed" });
     const pinModel = { pinned: r.mirror.threads["mesh:bbbbbb"].pinned, model: r.mirror.threads["mesh:bbbbbb"].model };
     // a late ✓ for the first snooze does not confirm a second one for another time
     await r.organize("mesh:bbbbbb", "snooze", "2026-12-21T07:00:00Z");
     r["onReply"]({ kind: "reply", short: "bbbbbb", machine: "asus", raw: "", body: "snooze 2026-12-20T07:00:00Z", status: "completed" });
     const staleIgnored = r.organizing("mesh:bbbbbb") === "snooze" && r.mirror.threads["mesh:bbbbbb"].snoozedUntil === "2026-12-20T07:00:00Z";
     r["onReply"]({ kind: "reply", short: "bbbbbb", machine: "asus", raw: "", body: "snooze 2026-12-21T07:00:00Z", status: "completed" });
     // a refusal that names the action is not a confirmation
     await r.organize("mesh:bbbbbb", "unsnooze");
     r["onReply"]({ kind: "reply", short: "bbbbbb", machine: "asus", raw: "", body: "unsnooze nejde", status: undefined });
     const organized = { settled: r.mirror.threads["mesh:bbbbbb"].settled, until: r.mirror.threads["mesh:bbbbbb"].snoozedUntil, commands: sent.filter((c) => / bbbbbb/.test(c)), staleIgnored, pinModel };
     console.log(JSON.stringify({ organized, aIgnored, bKept, b: r.mirror.threads["mesh:bbbbbb"]?.title, b2Kept, answered,
       cDropped, cBack, dWaits, dStarted, dKept, eExpired, fMaybe, fRow, gFailed }));`],
    { env: { ...process.env, HOME: home }, stdio: ["ignore", "pipe", "inherit"] });
  let out = "";
  child.stdout!.on("data", (d: Buffer) => { out += d; });
  await once(child, "exit");
  rmSync(home, { recursive: true });
  assert.deepEqual(JSON.parse(out), { organized: { settled: true, until: "2026-12-21T07:00:00Z", commands: ["d bbbbbb", "o bbbbbb snooze 2026-12-20T07:00:00Z", "o bbbbbb pin", "m bbbbbb sol", "o bbbbbb snooze 2026-12-21T07:00:00Z", "o bbbbbb unsnooze"], staleIgnored: true, pinModel: { pinned: true, model: "Sol 6.2 High" } }, aIgnored: true, bKept: true, b: "B", b2Kept: true, answered: true,
    cDropped: true, cBack: { from: "bbbbbb", model: "sol", project: "weft" }, dWaits: true, dStarted: true, dKept: true, eExpired: true, fMaybe: true, fRow: true, gFailed: true });
});

test("a snoozed thread wakes for a question or failure that came after it was snoozed, as in T3", async () => {
  const { asleep } = await import("./relacia.mts");
  const base = { id: "x", project: "", title: "", status: "completed", waiting: false, settled: false, updatedAt: "", messages: [],
    snoozedUntil: "2026-12-14T12:00:00Z", snoozedAt: "2026-12-14T08:00:00Z" };
  const now = Date.parse("2026-12-14T10:00:00Z");
  assert.equal(asleep(base, now), true);
  assert.equal(asleep({ ...base, waiting: true, questionAt: "2026-12-14T07:00:00Z" }, now), true); // asked before: later
  assert.equal(asleep({ ...base, waiting: true, questionAt: "2026-12-14T09:00:00Z" }, now), false); // a new question
  assert.equal(asleep({ ...base, status: "failed", failedAt: "2026-12-14T07:30:00Z" }, now), true);
  assert.equal(asleep({ ...base, status: "failed", failedAt: "2026-12-14T09:30:00Z" }, now), false);
  assert.equal(asleep(base, Date.parse("2026-12-14T13:00:00Z")), false); // its time is up
  // the radio writes .000Z, the copy may not: compared as times
  assert.equal(asleep({ ...base, waiting: true, snoozedAt: "2026-12-14T08:00:00.000Z", questionAt: "2026-12-14T08:00:00Z" }, now), true);
});

test("a long command comes in counted parts, and a message without a mark is always a whole command", async () => {
  const { commandParts, commandAssembler, PART_GAP } = await import("./radio.mts");
  const long = "new scratch %ab " + "slovo ".repeat(60); // ~375 B: three parts
  const parts = commandParts(long);
  assert.equal(parts.length, 3);
  assert.ok(parts[0]!.startsWith("«3") && parts[1]!.startsWith("»1") && parts[2]!.startsWith("»2") && parts.every((p) => Buffer.byteLength(p) <= 160));
  assert.deepEqual(commandParts("krátky"), ["krátky"]);
  const a = commandAssembler();
  assert.deepEqual([a("x", parts[0]!, 0), a("x", parts[1]!, 1000), a("x", parts[2]!, 2000)], [{}, {}, { run: long }]);
  // the last part lost, then a short message: it runs alone, the unfinished one is dropped
  a("x", parts[0]!, 70_000); a("x", parts[1]!, 71_000); // (a minute later: within it, the same parts are copies)
  const short = a("x", "abc123 ok", 72_000);
  assert.equal(short.run, "abc123 ok");
  assert.ok(short.dropped && long.startsWith(short.dropped));
  // a part whose start was lost, or that came after the gap, is reported, not run
  assert.deepEqual(a("x", parts[2]!, 13_000), { lost: true });
  a("x", parts[0]!, 20_000);
  assert.equal(a("x", parts[1]!, 20_000 + PART_GAP + 1).lost, true);
  // other senders do not mix
  a("x", parts[0]!, 30_000);
  assert.equal(a("y", "ls", 30_500).run, "ls");
  assert.deepEqual([a("x", parts[1]!, 31_000), a("x", parts[2]!, 32_000)], [{}, { run: long }]);
  assert.throws(() => commandParts("x".repeat(160 * 40)), /pridlhá/);
  // a message the radio sent twice carries the same timestamp: the copy is ignored, a new one with the same text runs
  const b = commandAssembler();
  assert.deepEqual([b("x", parts[0]!, 40_000, 40), b("x", parts[1]!, 41_000, 41), b("x", parts[1]!, 42_000, 41), b("x", parts[2]!, 43_000, 42)], [{}, {}, {}, { run: long }]);
  assert.deepEqual(b("x", parts[2]!, 44_000, 42), {}); // a copy of the last part after it ran: nothing runs twice
  // a copy of the first part in the middle of a command does not reset what came
  assert.deepEqual([b("x", parts[0]!, 60_000, 60), b("x", parts[1]!, 61_000, 61), b("x", parts[0]!, 61_500, 60), b("x", parts[2]!, 62_000, 62)], [{}, {}, {}, { run: long }]);
  // the copy check both sides use
  const copy = radioCopies();
  assert.deepEqual([copy("g", 7, "abc123 ✓: ok ■", 0), copy("g", 7, "abc123 ✓: ok ■", 50_000), copy("g", 8, "abc123 ✓: ok ■", 51_000),
    copy("g", 7, "abc123 ✓: ok ■", 50_000 + PART_GAP - 1), copy("g", 7, "abc123 ✓: ok ■", 200_000 + PART_GAP)], [false, true, false, true, false]);
  // `v` for the next page is the same text each time, with its own timestamp: it runs every time
  assert.deepEqual([b("y", "v 96d3ec", 200_000, 200).run, b("y", "v 96d3ec", 205_000, 205).run, b("y", "v 96d3ec", 206_000, 205).run], ["v 96d3ec", "v 96d3ec", undefined]);
  // an unfinished command nobody completes is dropped by the timer
  b("z", parts[0]!, 300_000);
  assert.deepEqual(b.expire(300_000 + PART_GAP), [{ from: "z", dropped: parts[0]!.slice(2) }]);
});

test("what goes through the radio is sorted for the bar: T3, messages, adverts, the others' traffic, acknowledgements", () => {
  const me = { key: K("0b"), name: "0B" };
  const asus = "ce216f0242236736432e5fcdf9f91317888418154a998be677cd9263441cbaf3";
  const m = new Meter(me, [{ key: `ccdd${"0".repeat(60)}`, name: "SK-ZA-Vlky", type: 2 }]);
  m.know([{ key: asus, name: "CE216F02", type: 0, pathBytes: 4 }, { key: K("aa"), name: "Jano", type: 0, pathBytes: 0 }]);
  const packet = (type: number, hops: string[], payload: number[]) =>
    Uint8Array.from([0x88, 20, 200, (type << 2) | 1, hops.length | (1 << 6), ...hops.flatMap((h) => [...Buffer.from(h, "hex")]), ...payload]);
  const text = (to: number, from: number) => [to, from, ...new Array(18).fill(0)]; // MAC and one AES block
  m.heard(packet(2, [], text(0x0b, 0xce)));
  m.heard(packet(2, [], text(0x0b, 0xaa)));
  m.heard(packet(2, ["ccdd"], text(0x77, 0x78)));
  m.heard(packet(3, [], [1, 2, 3, 4]));
  m.heard(advert(K("ab"), "SK-ZA-Test", []));
  m.sentText(asus.slice(0, 12), 40, false);
  m.sentAdvert();
  const stats = (sent: number) => { const f = new Uint8Array(30); f[0] = 24; f[1] = 2; new DataView(f.buffer).setUint32(6, sent, true); return f; };
  m.stats(stats(100));          // the first reading only says where the counter stands
  m.sentText(asus, 1, true);
  m.stats(stats(103));          // one of the three was asked for, two are acknowledgements
  assert.deepEqual(Object.fromEntries(m.take().usage.map(([kind, who, ...n]) => [`${kind}/${who}`, n])), {
    "T3 over mesh/asus": [22, textPacket(40, 4) + textPacket(1, 0), 1, 2],
    "Messages/Jano": [22, 0, 1, 0],
    "Heard traffic/SK-ZA-Vlky": [24, 0, 1, 0],
    "Control/": [6, 12, 1, 2],
    "Adverts/SK-ZA-Test": [113, 0, 1, 0],
    "Adverts/0B": [0, advertPacket("0B"), 0, 1],
  });
  assert.equal(textPacket(40, 4), 58); // 2 + 4 + 4 + 48
  assert.deepEqual(m.take().usage, []);
  m.repeats = true;
  m.stats(stats(105));
  assert.deepEqual(m.take().relay, [2, 48]);
});

test("a channel's packet is the one the network's own apps make", () => {
  assert.equal(openSecret("#skauting"), "16361d9e96350e8677baa0d86245fc18"); // as the app of a scout shows it
  assert.equal(channelHash(PUBLIC.secret), "11");
  // text, zeros to a whole block, the same key: the length is the packet's the meter counts
  const body = onAir(PUBLIC.secret, "X", "ahoj", 1);
  assert.equal(body.length / 2, 16);
  assert.equal(channelPacket(4, "X", false), 2 + 3 + 16);
});

test("a channel message does not stop the direct ones behind it", () => {
  const text = Buffer.from("Jano: čau");
  const v3 = Uint8Array.from([17, 0xf8, 0, 0, 2, 0x43, 0, 1, 2, 0, 0, ...text]);
  assert.deepEqual(channelMessage(v3), { index: 2, snr: -2, hops: 3, timestamp: 513, text: "Jano: čau" });
  assert.deepEqual(channelMessage(Uint8Array.from([8, 2, 0xff, 0, 1, 2, 0, 0, ...text])), { index: 2, snr: null, hops: 255, timestamp: 513, text: "Jano: čau" });
});

// A radio's channel list without a radio.
const slots = (list: Slot[]) => ({ list, slots: async () => list.map((s) => ({ ...s })), setSlot: async (s: Slot) => { list[s.index] = { ...s }; } });

test("the radio and the store end with the same channels, also after one is left", async () => {
  const store = new Store(":memory:");
  const radio = slots([{ index: 0, name: "Public", secret: PUBLIC.secret }, { index: 1, name: "", secret: "0".repeat(32) }, { index: 2, name: "#moj", secret: openSecret("#moj") },
    ...[3, 4, 5].map((index) => ({ index, name: "", secret: "0".repeat(32) }))]);
  await matchSlots(radio, store);
  assert.deepEqual(radio.list.map((s) => s.name), ["Public", "#skauting", "#moj", "#slovakia", "#zilina", ""]);
  const chat = store.chats().find((c) => c.name === "#skauting")!;
  assert.deepEqual([chat.slot, chat.region], [1, "sk"]);
  store.leave(chat.id);
  await matchSlots(radio, store);
  assert.equal(radio.list[1]!.name, "");
  assert.ok(!store.chats().some((c) => c.name === "#skauting"));
});

test("unread counts others' messages after the last one read, and history stays when a channel is left", () => {
  const store = new Store(":memory:");
  const id = store.chats()[0]!.id;
  store.add({ chat: id, sender: "Jano", text: "a", stamp: 1 });
  store.read(id);
  store.add({ chat: id, sender: "Jano", text: "b", stamp: 2 });
  store.add({ chat: id, sender: "ja", text: "c", stamp: 3, mine: true, state: "sent" });
  assert.equal(store.list()[0]!.unread, 1);
  store.leave(id);
  store.join("Public");
  assert.deepEqual(store.messages(id).messages.map((m) => m.text), ["a", "b", "c"]);
  assert.deepEqual([store.messages(id, 2).more, store.messages(id, 2).messages[0]!.text], [true, "b"]);
});

// The hub with a radio of its own: what the window says, what reaches the radio, what the window sees back.
test("the window writes to a channel, and a repeater heard passing it on shows up", async () => {
  const dir = mkdtempSync(join(tmpdir(), "kanaly-"));
  const store = new Store(":memory:");
  const hub = new Hub(store, join(dir, "s"));
  const sent: [string, string, string | undefined, number][] = [];
  let push = (_f: Uint8Array) => {};
  const waiting: ChannelMessage[] = [];
  let onChannel = (_m: ChannelMessage) => {}, asked = -1;
  const news: string[] = [];
  hub.onNews = (list) => news.push(...list.map((n) => `${n.name} ${n.sender}: ${n.text}`));
  const radio = {
    ...slots([0, 1, 2, 3].map((index) => ({ index, name: "", secret: "0".repeat(32) }))),
    start: async () => ({ name: "X", key: "ab".repeat(32) }), contacts: async () => [],
    onPush: (fn: typeof push) => { push = fn; }, onChannel: (fn: typeof onChannel) => { onChannel = fn; },
    discover: async (tag: number) => { asked = tag; },
    drain: async () => { for (const m of waiting.splice(0)) onChannel(m); return []; },
    sendChannel: async (s: Slot, text: string, scope: string | undefined, at: number) => { sent.push([s.name, text, scope, at]); },
  };
  await hub.attach(radio as unknown as Radio);
  const socket = connect(join(dir, "s"));
  type Seen = { error?: string; done?: string; show?: string; map?: { here: number; near: { lat: number }; places: { id: number; lat: number }[] }; check: { by: object[] }; sent: object; open: ReturnType<Store["messages"]> | null; chats: ReturnType<Store["list"]> };
  const seen: Seen[] = [];
  let wake = () => {};
  createInterface({ input: socket }).on("line", (l) => { seen.push(JSON.parse(l) as Seen); wake(); });
  const until = async (fits: (s: Seen) => unknown) => {
    for (;;) {
      const hit = seen.findLast(fits);
      if (hit) return hit;
      await new Promise<void>((r) => (wake = r));
    }
  };
  const chat = store.chats().find((c) => c.name === "#skauting")!;
  const say = (ask: object) => socket.write(`${JSON.stringify(ask)}\n`);
  say({ cmd: "open", chat: chat.id });
  say({ cmd: "send", chat: chat.id, text: " ahoj " });
  await until((s) => s.done === "sent");
  const [name, text, scope, at] = sent[0]!;
  assert.deepEqual([name, text, scope], ["#skauting", "ahoj", regionKey("sk")]);
  // the same packet from two repeaters, one of them twice
  const body = Buffer.from(onAir(chat.secret, "X", "ahoj", at), "hex");
  for (const by of [[0xaa, 0x01], [0xbb, 0x02], [0xaa, 0x01]])
    push(Uint8Array.from([0x88, 8, 0xa0, (5 << 2) | 1, 0x41, ...by, parseInt(channelHash(chat.secret), 16), 1, 2, ...body]));
  assert.deepEqual((await until((s) => s.open?.messages[0]?.heard.length === 2)).open!.messages[0]!.heard, ["aa01", "bb02"]);
  waiting.push({ index: store.chat(chat.id)!.slot!, text: "Jano: čau: ok", snr: 5, timestamp: 9, hops: 2 });
  push(Uint8Array.from([0x83]));
  const got = (await until((s) => s.open?.messages.length === 2)).open!.messages[1]!;
  assert.deepEqual([got.sender, got.text, got.hops, got.mine], ["Jano", "čau: ok", 2, false]);
  assert.deepEqual(news, ["#skauting Jano: čau: ok"]);  // once, and nothing for his own
  assert.deepEqual(got.mine ? 0 : seen.at(-1)!.sent, { total: 1, passed: 1 });
  // asked who is in range when the radio came; an answer to another question does not count
  const answer = (tag: number) => push(Uint8Array.from([0x8e, 34, 0xa0, 0, 0x92, 0xf6, ...u32(tag), ...Array(32).fill(0xcd)]));
  answer(asked + 1);
  answer(asked);
  assert.deepEqual((await until((s) => s.check.by.length)).check.by, [{ name: "cdcdcdcd", snr: 8.5, heardMe: -2.5 }]);
  // what a place he put on the map knows: kept by a correction, gone when he moves it; without Wi-Fi it holds until he
  // connects somewhere
  const home = store.put("doma", 49.2, 18.7);
  store.measured(home, 5, [{ name: "Vlky", snr: 8, heardMe: -2 }]);
  store.measured(home, 6, []);
  assert.deepEqual([store.put("doma", 49.201, 18.701), store.here("doma"), store.here("")], [home, home, 0]);
  const hill = store.put("", 49.1, 18.6);
  assert.deepEqual([store.here(""), store.here("škola"), store.here("")], [hill, 0, 0]);
  assert.deepEqual(store.places().map(({ net, lat, last, checks, answered, by }) => [net, lat, last, checks, answered, by]), [["", 49.1, 0, 0, 0, {}], ["doma", 49.201, 6, 2, 1, { Vlky: -2 }]]);
  store.put("doma", 49.3, 18.8);
  assert.deepEqual(store.places().filter((p) => p.checks), []);
  hub.net = async () => "doma";
  say({ cmd: "here", lat: 49.25, lon: 18.75 });
  const map = (await until((s) => s.map)).map!;
  assert.deepEqual([map.here, map.near.lat, map.places.find((p) => p.id === home)!.lat], [home, 49.25, 49.25]);
  // the answers from before belong to the old place: the new one waits for its own question
  assert.deepEqual(store.places().filter((p) => p.checks), []);
  hub.show(chat.id);
  await until((s) => s.show === chat.id);
  say({ cmd: "send", chat: chat.id, text: "x".repeat(158) });
  assert.match((await until((s) => s.error)).error!, /158 bytes, one message carries 157/);
  hub.detach();
  say({ cmd: "send", chat: chat.id, text: "neskoro" });
  await until((s) => /radio|using/.test(s.error ?? "") && !/bytes/.test(s.error ?? ""));
  assert.equal(sent.length, 1);
  socket.destroy();
  rmSync(dir, { recursive: true });
});

test("what asus writes is a chat of the hub, not of a program that reads its answers itself", () => {
  const store = new Store(":memory:");
  const m = (text: string, timestamp: number) => ({ from: GATEWAY.slice(0, 12), text, timestamp, pathLen: 0, snr: 12 });
  keep({ onChannel: () => {} } as unknown as Radio, store, () => [])(m("ticho", 1));
  assert.equal(store.list().filter((c) => c.kind === "person").length, 0);
  const take = keep({ onChannel: () => {} } as unknown as Radio, store, () => [], true);
  take(m("asus: počujem ťa", 2));
  take(m("»a ďalej ■", 3));
  const chat = store.list().find((c) => c.kind === "person")!;
  assert.deepEqual([chat.name, ...store.messages(chat.id).messages.map((x) => x.text)], ["asus", "asus: počujem ťa", "a ďalej"]);
});

test("a store from before the column `put` takes a place", () => {
  const dir = mkdtempSync(join(tmpdir(), "mesh-")), file = join(dir, "mesh.db");
  const old = new DatabaseSync(file);
  old.exec("CREATE TABLE place (id INTEGER PRIMARY KEY, net TEXT NOT NULL, lat REAL NOT NULL, lon REAL NOT NULL, last INTEGER NOT NULL DEFAULT 0, checks INTEGER NOT NULL DEFAULT 0, answered INTEGER NOT NULL DEFAULT 0, by TEXT NOT NULL DEFAULT '{}')");
  old.close();
  const store = new Store(file);
  assert.equal(store.here("doma"), 0);
  assert.equal(store.put("doma", 49, 18), store.here("doma"));
  store.close();
  rmSync(dir, { recursive: true });
});

test("answers on their way while he moves his place are not counted there", async () => {
  const dir = mkdtempSync(join(tmpdir(), "mesh-")), store = new Store(":memory:"), hub = new Hub(store, join(dir, "s"));
  hub.net = async () => "doma";
  hub.takes = 0.3;
  const home = store.put("doma", 49.2, 18.7);
  let push = (_: Uint8Array) => {}, ask = (_: number) => {};
  const question = new Promise<number>((r) => (ask = r));
  await hub.attach({
    start: async () => ({ name: "X", key: "ee".repeat(32) }), contacts: async () => [],
    ...slots([0, 1, 2, 3].map((index) => ({ index, name: "", secret: "0".repeat(32) }))),
    onPush: (f: typeof push) => { push = f; }, onChannel: () => {}, discover: async (tag: number) => ask(tag), drain: async () => [],
  } as unknown as Radio);
  const socket = connect(join(dir, "s"));
  let maps = 0, wake = () => {};
  createInterface({ input: socket }).on("line", (l) => { if ((JSON.parse(l) as { map?: object }).map && ++maps === 3) wake(); });
  const third = new Promise<void>((r) => (wake = r)); // the answers to both commands, then the one after the question
  push(Uint8Array.from([0x8e, 34, 0xa0, 0, 0x92, 0xf6, ...u32(await question), ...Array(32).fill(0xcd)]));
  socket.write(`${JSON.stringify({ cmd: "map" })}\n${JSON.stringify({ cmd: "here", lat: 49.3, lon: 18.8 })}\n`);
  await third;
  assert.deepEqual(store.places().map(({ id, lat, checks }) => [id, lat, checks]), [[home, 49.3, 0]]);
  hub.detach();
  socket.destroy();
  rmSync(dir, { recursive: true });
});
