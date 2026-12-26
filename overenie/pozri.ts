#!/usr/bin/env bun
// pozri: look at a change the way Karchi first looks at it, before saying it works (skill overenie).
//
//   pozri web <url> [--mobil] [--okno 1366x768] [--cakaj 15] [-o DIR]
//   pozri x270 [-o DIR]
//
// web: opens the page in the system Chromium at his window size (or a phone with --mobil), waits until the network
//   is quiet, and saves shot.png, text.txt (what the page says) and chyby.txt (console errors, failed requests).
// x270: a screenshot of his live screen and the list of open windows, without touching anything on it.
// Files go to DIR, default ./overenie/pozri/<time>-<what>/. Open shot.png with Read before you reply: a screenshot
// nobody looked at proves nothing. Exit 0 looked, 1 the page or screen could not be reached, 2 wrong usage.
import { lstatSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";

const args = process.argv.slice(2);
const usage = () => {
  console.error("pozri web <url> [--mobil] [--okno 1366x768] [--cakaj 15] [-o DIR] | pozri x270 [-o DIR]");
  process.exit(2);
};
const flag = (name: string) => {
  const i = args.indexOf(name);
  if (i < 0) return undefined;
  const v = args[i + 1];
  if (v === undefined) usage();
  args.splice(i, 2);
  return v;
};
const out0 = flag("-o");
const okno = flag("--okno") ?? "1366x768";
const cakaj = Number(flag("--cakaj") ?? "15");
const mobil = args.includes("--mobil");
const [mode, target] = args.filter((a) => a !== "--mobil");
if (!/^\d+x\d+$/.test(okno) || !(cakaj > 0)) usage();

const stamp = new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
const outDir = (what: string) => {
  if (out0) {
    mkdirSync(out0, { recursive: true });
    return out0;
  }
  const base = join("overenie", "pozri", `${stamp}-${what.replace(/[^a-z0-9]+/gi, "-").slice(0, 40)}`);
  mkdirSync(join("overenie", "pozri"), { recursive: true });
  // Two runs of the same thing in the same second get -2, -3: mkdir without recursive fails if the dir exists.
  for (let n = 1; ; n++) {
    const d = n === 1 ? base : `${base}-${n}`;
    try {
      mkdirSync(d);
      return d;
    } catch (e) {
      if (!(e instanceof Error && "code" in e && e.code === "EEXIST")) throw e;
    }
  }
};

if (mode === "x270") await x270();
else if (mode === "web" && target) {
  // localhost:3000 parses too, as a URL with the scheme "localhost:"
  if (!/^(https?|file):\/\//i.test(target) || !URL.canParse(target)) {
    console.error(`pozri: „${target}“ nie je celá adresa, napíš ju s https:// alebo http://`);
    process.exit(2);
  }
  await web(target);
} else usage();

async function x270() {
  const dir = outDir("x270");
  // Own names per run, so two runs at once (the two verifiers) do not take each other's files.
  const id = `pozri-${stamp}-${process.pid}`;
  const file = `${id}.png`;
  const list = `/tmp/${id}-okna.txt`;
  // On x270 itself (hostname karchi) there is no ssh alias x270: the same commands run here.
  const here = hostname() === "karchi";
  const muxOpts = (() => {
    const base = process.env.XDG_RUNTIME_DIR;
    const uid = process.getuid?.();
    if (!base && uid === undefined) return [] as string[];
    const cmDir = base ? `${base}/ssh-cm` : `${tmpdir()}/ssh-cm-${uid}`;
    try {
      mkdirSync(cmDir, { recursive: true, mode: 0o700 });
      const st = lstatSync(cmDir);
      if (!st.isDirectory() || (uid !== undefined && st.uid !== uid) || (st.mode & 0o077) !== 0) return [] as string[];
    } catch {
      return [] as string[];
    }
    return [
      "-o", "ControlMaster=auto", "-o", `ControlPath=${cmDir}/%C`, "-o", "ControlPersist=60",
      "-o", "ServerAliveInterval=5", "-o", "ServerAliveCountMax=2",
    ];
  })();
  const sshOpts = ["-o", "BatchMode=yes", "-o", "ConnectTimeout=10", ...muxOpts];
  const ssh = (cmd: string, timeout = 30_000) =>
    Bun.spawnSync(here ? ["bash", "-c", cmd] : ["ssh", ...sshOpts, "x270", cmd], { timeout });
  const take = (from: string, to: string, timeout: number) =>
    Bun.spawnSync(here ? ["cp", from, to] : ["scp", "-q", ...sshOpts, `x270:${from}`, to], { timeout });
  // dms writes the file and touches nothing on the screen (--no-notify, --no-clipboard); the copy on x270 is removed.
  // With the display off (DPMS) dms waits forever, so then only the windows are listed (exit 3), and `timeout`
  // keeps a stuck dms from outliving pozri (exit 4).
  const remote = `export XDG_RUNTIME_DIR=/run/user/$(id -u) WAYLAND_DISPLAY=wayland-1
export HYPRLAND_INSTANCE_SIGNATURE=$(ls -t "$XDG_RUNTIME_DIR/hypr" | head -1)
hyprctl clients -j | jq -r '.[] | "\\(.workspace.name)\\t\\(.class)\\t\\(.title)"' > ${list}
hyprctl activewindow -j | jq -r '"aktívne: \\(.class) – \\(.title)"' >> ${list}
hyprctl monitors -j | jq -e 'any(.[]; .dpmsStatus)' > /dev/null || exit 3
timeout -k 5 30 dms screenshot all --no-clipboard --no-notify -d /tmp --filename ${file} || { rm -f /tmp/${file}; exit 4; }`;
  const shot = ssh(remote, 90_000);
  const code = shot.exitCode;
  if (code !== 0 && code !== 3 && code !== 4) {
    ssh(`rm -f /tmp/${file} ${list}`);
    console.error(`x270 neodpovedá cez ssh (stroj x270 povie, či je hore): ${shot.stderr.toString().trim()}`);
    process.exit(1);
  }
  const okna = join(dir, "okna.txt");
  take(list, okna, 30_000);
  const copy = code === 0 ? take(`/tmp/${file}`, join(dir, "shot.png"), 60_000) : undefined;
  ssh(`rm -f /tmp/${file} ${list}`);
  if (code === 3) {
    console.error(`x270 je hore, ale displej má vypnutý (Karchi sa naň teraz nepozerá), screenshot nie je. okná: ${okna}`);
    process.exit(1);
  }
  if (code === 4) {
    console.error(`dms screenshot na x270 nedobehol do 30 s. okná: ${okna}`);
    process.exit(1);
  }
  if (copy?.exitCode !== 0) {
    console.error(`screenshot z x270 sa nepodarilo skopírovať: ${copy?.stderr.toString().trim()}`);
    process.exit(1);
  }
  console.log(`x270: ${join(dir, "shot.png")}\nokná: ${join(dir, "okna.txt")}\nTeraz si shot.png otvor (Read) a porovnaj s tým, čo má Karchi vidieť.`);
}

// The DevTools events pozri reads, by method; anything else is ignored.
type Events = {
  "Page.lifecycleEvent": { name: string; loaderId: string };
  "Network.requestWillBeSent": { requestId: string; request: { url: string } };
  "Network.responseReceived": { type: string; response: { status: number; url: string } };
  "Network.loadingFailed": { requestId: string; errorText: string; canceled?: boolean };
  "Runtime.exceptionThrown": { exceptionDetails: { text: string; exception?: { description?: string } } };
  "Runtime.consoleAPICalled": { type: string; args: { value?: unknown; description?: string }[] };
  "Log.entryAdded": { entry: { level: string; text: string; url?: string } };
};
type Event = { [K in keyof Events]: { method: K; params: Events[K] } }[keyof Events];
type Reply = { id: number; result?: unknown; error?: { message: string } };

async function web(url: string) {
  const dir = outDir(new URL(url).host + new URL(url).pathname);
  const [w, h] = okno.split("x").map(Number);
  const profile = mkdtempSync(join(tmpdir(), "pozri-"));
  const chrome = Bun.spawn(
    ["/usr/bin/chromium", "--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`,
      "--no-first-run", "--hide-scrollbars", "--ignore-certificate-errors",
      // Without it Chromium on a box without a keyring waits 25 s on D-Bus before its first request (asus, 7. 12.).
      "--password-store=basic", `--window-size=${w},${h}`, "about:blank"],
    { stdout: "ignore", stderr: "pipe" },
  );
  let browserWs = "";
  // Browser.close ends every Chromium process; only then is the profile free to delete.
  const stop = async (code: number): Promise<never> => {
    if (browserWs) {
      const b = new WebSocket(browserWs);
      b.addEventListener("open", () => b.send(JSON.stringify({ id: 1, method: "Browser.close" })));
    }
    const closed = await Promise.race([chrome.exited.then(() => true), Bun.sleep(5000).then(() => false)]);
    if (!closed) { chrome.kill(); await chrome.exited; }
    rmSync(profile, { recursive: true, force: true });
    process.exit(code);
  };
  try {
    await drive();
  } catch (e) {
    console.error(`pozri: ${e instanceof Error ? e.message : String(e)}`);
    await stop(1);
  }

  async function drive() {
  // Chromium prints its DevTools address on stderr once it listens.
  let port = "";
  const reader = chrome.stderr.getReader();
  for (let buf = ""; !port; ) {
    const { value, done } = await reader.read();
    if (done) { console.error("chromium sa nespustil"); await stop(1); }
    buf += new TextDecoder().decode(value);
    const m = buf.match(/DevTools listening on (ws:\/\/[^:]+:(\d+)\/\S+)/);
    if (m) [browserWs, port] = [m[1], m[2]];
  }
  reader.releaseLock();
  const pages = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()) as { type: string; webSocketDebuggerUrl: string }[];
  const ws = new WebSocket(pages.find((p) => p.type === "page")!.webSocketDebuggerUrl);
  await new Promise((ok) => ws.addEventListener("open", ok, { once: true }));

  let next = 0;
  const waiting = new Map<number, (r: Reply) => void>();
  const events: Event[] = [];
  let onEvent = (_: Event) => {};
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(String(e.data)) as Reply | Event;
    if ("id" in m) waiting.get(m.id)?.(m);
    else { events.push(m); onEvent(m); }
  });
  const send = <T = unknown>(method: string, params: object = {}) =>
    new Promise<T>((ok, fail) => {
      const id = ++next;
      waiting.set(id, (r) => (r.error ? fail(new Error(`${method}: ${r.error.message}`)) : ok(r.result as T)));
      ws.send(JSON.stringify({ id, method, params }));
    });

  for (const d of ["Page", "Runtime", "Log", "Network"]) await send(`${d}.enable`);
  await send("Page.setLifecycleEventsEnabled", { enabled: true });
  if (mobil) {
    await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 3, mobile: true });
    await send("Emulation.setTouchEmulationEnabled", { enabled: true });
    await send("Network.setUserAgentOverride", {
      userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
    });
  } else await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: false });

  // about:blank reports its own networkIdle too: wait for the one of this navigation's loader.
  let loader = "";
  let idle = () => {};
  onEvent = (m) => {
    if (m.method === "Page.lifecycleEvent" && m.params.name === "networkIdle" && m.params.loaderId === loader) idle();
  };
  const nav = await send<{ errorText?: string; loaderId?: string }>("Page.navigate", { url });
  if (nav.errorText) { console.error(`${url}: ${nav.errorText}`); await stop(1); }
  loader = nav.loaderId ?? "";
  const settled = events.some((m) => m.method === "Page.lifecycleEvent" && m.params.name === "networkIdle" && m.params.loaderId === loader) ||
    (await new Promise<boolean>((ok) => {
      const timer = setTimeout(() => ok(false), cakaj * 1000);
      idle = () => { clearTimeout(timer); ok(true); };
    }));

  const urls = new Map<string, string>();
  let doc: { status: number } | undefined;
  const problems: string[] = [];
  for (const m of events) {
    switch (m.method) {
      case "Network.requestWillBeSent": urls.set(m.params.requestId, m.params.request.url); break;
      case "Network.responseReceived":
        if (m.params.type === "Document") doc ??= m.params.response;
        if (m.params.response.status >= 400) problems.push(`HTTP ${m.params.response.status}: ${m.params.response.url}`);
        break;
      case "Network.loadingFailed":
        if (!m.params.canceled) problems.push(`nenačítané (${m.params.errorText}): ${urls.get(m.params.requestId) ?? m.params.requestId}`);
        break;
      case "Runtime.exceptionThrown":
        problems.push(`výnimka: ${m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text}`);
        break;
      case "Runtime.consoleAPICalled":
        if (m.params.type === "error") problems.push(`console.error: ${m.params.args.map((a) => String(a.value ?? a.description ?? "")).join(" ")}`);
        break;
      case "Log.entryAdded":
        if (m.params.entry.level === "error") problems.push(`log: ${m.params.entry.text} ${m.params.entry.url ?? ""}`);
        break;
    }
  }
  const shot = await send<{ data: string }>("Page.captureScreenshot", { format: "png" });
  writeFileSync(join(dir, "shot.png"), Buffer.from(shot.data, "base64"));
  const read = await send<{ result: { value: string } }>("Runtime.evaluate", {
    expression: "JSON.stringify({ title: document.title, text: document.body ? document.body.innerText : '' })",
    returnByValue: true,
  });
  const page = JSON.parse(read.result.value) as { title: string; text: string };
  writeFileSync(join(dir, "text.txt"), page.text);
  writeFileSync(join(dir, "chyby.txt"), problems.join("\n") + (problems.length ? "\n" : ""));

  console.log([
    `${url} → HTTP ${doc?.status ?? "?"}, „${page.title}“, ${mobil ? "mobil 390x844" : okno}${settled ? "" : `, sieť sa neutíšila do ${cakaj} s`}`,
    `screenshot: ${join(dir, "shot.png")}`,
    `text: ${join(dir, "text.txt")} (${page.text.length} znakov)`,
    `chyby: ${problems.length}${problems.length ? ` → ${join(dir, "chyby.txt")}\n  ${problems.slice(0, 5).join("\n  ")}` : ""}`,
    "Teraz si shot.png otvor (Read) a porovnaj s tým, čo má Karchi vidieť.",
  ].join("\n"));
  await stop(doc && doc.status >= 400 ? 1 : 0);
  }
}
