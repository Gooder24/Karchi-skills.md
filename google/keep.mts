// keep.mts: headless Chromium (CDP) driver for personal Google Keep notes on asus.
// Uses isolated persistent Chromium profiles (~/.local/share/google-keep-profil/{moj,karel})
// with zero npm dependencies and 0 MB RAM when idle.
import { existsSync, mkdirSync, openSync, closeSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { AccountAlias } from "./google.mts";

export type KeepNote = {
  index: number;
  title: string;
  body: string;
  items: Array<{ text: string; checked: boolean }>;
  labels: string[];
  pinned: boolean;
};

type CdpReply = { id: number; result?: unknown; error?: { message: string } };
type CdpEvent = { method: string; params?: Record<string, unknown> };

export function keepProfileDir(alias: AccountAlias): string {
  const root = process.env.GOOGLE_KEEP_ROOT ?? join(homedir(), ".local/share/google-keep-profil");
  return join(root, alias);
}

export function keepStatusSummary(alias: AccountAlias): { exists: boolean; summary: string } {
  const dir = keepProfileDir(alias);
  const cookies = join(dir, "Default", "Cookies");
  const networkCookies = join(dir, "Default", "Network", "Cookies");
  if (!existsSync(dir)) return { exists: false, summary: "profil neexistuje (neprihlásený)" };
  if (existsSync(cookies) || existsSync(networkCookies)) {
    return { exists: true, summary: `profil na disku (${dir}); živý stav: google ${alias} keep status` };
  }
  return { exists: true, summary: `profil prázdny (${dir}), treba prihlásiť` };
}

function acquireLock(profileDir: string): () => void {
  mkdirSync(profileDir, { recursive: true, mode: 0o700 });
  const lockPath = join(profileDir, ".google-keep.lock");
  try {
    const fd = openSync(lockPath, "wx", 0o600);
    writeFileSync(fd, `${process.pid}\n`);
    closeSync(fd);
    return () => {
      try {
        unlinkSync(lockPath);
      } catch {}
    };
  } catch {
    throw new Error(`Keep profil ${profileDir} práve používa iný proces (ak ostal visieť zámok, zmaž ${lockPath})`);
  }
}

type CdpClient = {
  send: <T = unknown>(method: string, params?: Record<string, unknown>) => Promise<T>;
  evalJson: <T = unknown>(expression: string) => Promise<T>;
  close: () => Promise<void>;
};

async function launchKeepBrowser(profileDir: string): Promise<CdpClient> {
  const chromium = process.env.GOOGLE_CHROMIUM ?? Bun.which("chromium") ?? "/usr/bin/chromium";
  if (!existsSync(chromium)) {
    throw new Error(`Chýba Chromium (${chromium})`);
  }

  const proc = Bun.spawn(
    [
      chromium,
      "--headless=new",
      "--remote-debugging-port=0",
      `--user-data-dir=${profileDir}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--password-store=basic",
      "--window-size=1366,900",
      "about:blank",
    ],
    { stdout: "ignore", stderr: "pipe" },
  );

  let browserWs = "";
  let ws: WebSocket | undefined;

  const close = async () => {
    try {
      ws?.close();
    } catch {}
    if (browserWs) {
      try {
        const b = new WebSocket(browserWs);
        await new Promise<void>((resolve) => {
          const t = setTimeout(resolve, 1500);
          b.addEventListener(
            "open",
            () => {
              b.send(JSON.stringify({ id: 1, method: "Browser.close" }));
              clearTimeout(t);
              resolve();
            },
            { once: true },
          );
          b.addEventListener("error", () => {
            clearTimeout(t);
            resolve();
          }, { once: true });
        });
      } catch {}
    }
    const closed = await Promise.race([proc.exited.then(() => true), Bun.sleep(5000).then(() => false)]);
    if (!closed) {
      proc.kill();
      await proc.exited;
    }
  };

  try {
    let port = "";
    const reader = proc.stderr.getReader();
    const deadline = Date.now() + 20_000;
    try {
      for (let buf = ""; !port; ) {
        const remaining = deadline - Date.now();
        if (remaining <= 0) throw new Error("Chromium sa nespustil do 20 s");
        const chunk = await Promise.race([
          reader.read(),
          Bun.sleep(remaining).then(() => ({ value: undefined, done: true as const, timedOut: true as const })),
        ]);
        if ("timedOut" in chunk) throw new Error("Chromium sa nespustil do 20 s");
        if (chunk.done) throw new Error(`Chromium skončil predčasne: ${buf.slice(-300)}`);
        buf += new TextDecoder().decode(chunk.value);
        const m = buf.match(/DevTools listening on (ws:\/\/[^:]+:(\d+)\/\S+)/);
        if (m) [browserWs, port] = [m[1]!, m[2]!];
      }
    } finally {
      reader.releaseLock();
    }

    const pages = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()) as Array<{
      type: string;
      webSocketDebuggerUrl: string;
    }>;
    const target = pages.find((p) => p.type === "page");
    if (!target) {
      throw new Error("Chromium neotvoril žiadnu kartu");
    }

    ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise<void>((ok, fail) => {
      ws!.addEventListener("open", () => ok(), { once: true });
      ws!.addEventListener("error", () => fail(new Error("WebSocket chyba CDP")), { once: true });
    });

    let nextId = 0;
    const waiting = new Map<number, (r: CdpReply) => void>();
    ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(String(ev.data)) as CdpReply | CdpEvent;
      if ("id" in msg && typeof msg.id === "number") {
        waiting.get(msg.id)?.(msg);
        waiting.delete(msg.id);
      }
    });

    const send = <T = unknown>(method: string, params: Record<string, unknown> = {}): Promise<T> =>
      new Promise<T>((ok, fail) => {
        const id = ++nextId;
        const timer = setTimeout(() => {
          waiting.delete(id);
          fail(new Error(`CDP timeout: ${method}`));
        }, 30_000);
        waiting.set(id, (r) => {
          clearTimeout(timer);
          if (r.error) fail(new Error(`${method}: ${r.error.message}`));
          else ok(r.result as T);
        });
        ws!.send(JSON.stringify({ id, method, params }));
      });

    const evalJson = async <T = unknown>(expression: string): Promise<T> => {
      const res = await send<{ result?: { value?: string }; exceptionDetails?: { text?: string } }>("Runtime.evaluate", {
        expression: `JSON.stringify((() => { ${expression} })())`,
        returnByValue: true,
        awaitPromise: true,
      });
      if (res.exceptionDetails) {
        throw new Error(`JS chyba: ${res.exceptionDetails.text ?? "unknown"}`);
      }
      return JSON.parse(res.result?.value ?? "null") as T;
    };

    await send("Page.enable");
    await send("Runtime.enable");
    return { send, evalJson, close };
  } catch (e) {
    await close();
    throw e;
  }
}

type KeepPageState = {
  url: string;
  title: string;
  loggedIn: boolean;
  accountText: string;
  ready: boolean;
  cardCount: number;
};

async function openKeepAndWait(cdp: CdpClient, hash = ""): Promise<KeepPageState> {
  const url = hash ? `https://keep.google.com/${hash.startsWith("#") ? hash : `#${hash}`}` : "https://keep.google.com/";
  await cdp.send("Page.navigate", { url });

  const deadline = Date.now() + 25_000;
  let last: KeepPageState = { url, title: "", loggedIn: false, accountText: "", ready: false, cardCount: 0 };
  while (Date.now() < deadline) {
    await Bun.sleep(500);
    last = await cdp.evalJson<KeepPageState>(`
      const href = location.href;
      const loggedIn = href.startsWith("https://keep.google.com/");
      const acctEl = document.querySelector('a[aria-label*="@"], button[aria-label*="@"]');
      const accountText = acctEl ? (acctEl.getAttribute("aria-label") || "") : "";
      const cards = document.querySelectorAll('.IZ65Hb-n0tgWb').length;
      const takeNote = !!document.querySelector('[aria-label*="Take a note"], [aria-label*="Napíšte poznámku"], [aria-label*="Vytvoriť poznámku"], .IZ65Hb-n0tgWb, [role="main"]');
      const loading = !!document.querySelector('[role="progressbar"]');
      return {
        url: href,
        title: document.title,
        loggedIn,
        accountText,
        ready: loggedIn && takeNote && (!loading || cards > 0),
        cardCount: cards,
      };
    `);
    if (!last.loggedIn && /accounts\.google\.com|workspace\.google\.com/.test(last.url)) {
      return last;
    }
    if (last.ready && last.cardCount > 0) {
      await Bun.sleep(600);
      return last;
    }
    if (last.ready && Date.now() > deadline - 16_000) {
      // Allow empty Keep accounts to finish loading instead of waiting full timeout.
      return last;
    }
  }
  return last;
}

async function scrapeNotes(cdp: CdpClient, maxNotes: number): Promise<KeepNote[]> {
  // Scroll gently a few times if user has many notes so virtualized/lazy cards render.
  for (let step = 0; step < 5; step++) {
    const count = await cdp.evalJson<number>(`return document.querySelectorAll('.IZ65Hb-n0tgWb').length;`);
    if (count >= maxNotes) break;
    await cdp.evalJson<boolean>(`window.scrollBy(0, 1200); return true;`);
    await Bun.sleep(450);
  }
  await cdp.evalJson<boolean>(`window.scrollTo(0, 0); return true;`);

  return await cdp.evalJson<KeepNote[]>(`
    const cards = Array.from(document.querySelectorAll('.IZ65Hb-n0tgWb'));
    const notes = [];
    for (const card of cards) {
      // Skip the "Take a note..." composer card at the top
      if (card.closest('.h1U9Be-xhiy4') || card.querySelector('[aria-label*="Take a note"], [aria-label*="Napíšte poznámku"]')) continue;
      if (card.offsetParent === null) continue;
      const titleEl = card.querySelector('.r4nke-YPqjbf');
      const bodyEl = card.querySelector('.h1U9Be-YPqjbf');
      const title = (titleEl?.innerText || "").trim();
      const body = (bodyEl?.innerText || "").trim();
      const itemEls = Array.from(card.querySelectorAll('.CmABtb'));
      const items = itemEls
        .map((row) => {
          const text = (row.querySelector('.IZ65Hb-YPqjbf, [role="textbox"]')?.innerText || row.innerText || "").trim();
          const cb = row.querySelector('[role="checkbox"]');
          const checked = cb ? cb.getAttribute("aria-checked") === "true" : false;
          return { text, checked };
        })
        .filter((it) => it.text.length > 0);
      const labelEls = Array.from(card.querySelectorAll('.Q0hgme-XPtOyb, [role="button"][aria-label*="label"], [role="button"][aria-label*="štítok"]'));
      const labels = Array.from(new Set(labelEls.map((el) => (el.innerText || "").trim()).filter((t) => t && t.length < 60)));
      const pinned = !!card.querySelector('[aria-label*="Unpin"], [aria-label*="Odopnúť"]');
      if (!title && !body && items.length === 0) continue;
      notes.push({
        index: notes.length + 1,
        title,
        body: items.length > 0 ? "" : body,
        items,
        labels,
        pinned,
      });
    }
    return notes.slice(0, ${Math.max(1, maxNotes)});
  `);
}

function formatNote(n: KeepNote): string {
  const lines: string[] = [];
  const head = [
    `#${n.index}`,
    n.pinned ? "[pripnutá]" : "",
    n.title || "(bez názvu)",
    n.labels.length ? `[${n.labels.join(", ")}]` : "",
  ]
    .filter(Boolean)
    .join(" ");
  lines.push(head);
  if (n.body) {
    for (const line of n.body.split("\n")) lines.push(`  ${line}`);
  }
  for (const it of n.items) {
    lines.push(`  [${it.checked ? "x" : " "}] ${it.text}`);
  }
  return lines.join("\n");
}

function parseFlag(args: string[], name: string): string | undefined {
  const idx = args.indexOf(name);
  if (idx >= 0) {
    const val = args[idx + 1];
    args.splice(idx, val !== undefined ? 2 : 1);
    return val;
  }
  const pref = `${name}=`;
  const eqIdx = args.findIndex((a) => a.startsWith(pref));
  if (eqIdx >= 0) {
    const val = args[eqIdx]!.slice(pref.length);
    args.splice(eqIdx, 1);
    return val;
  }
  return undefined;
}

function takeBool(args: string[], name: string): boolean {
  const idx = args.indexOf(name);
  if (idx < 0) return false;
  args.splice(idx, 1);
  return true;
}

function keepUsage(): never {
  console.error(`Použitie:
  google <moj|karel> keep status [--json]
  google <moj|karel> keep list [--archived] [--label ŠTÍTOK] [-n 50] [--json]
  google <moj|karel> keep search <TEXT> [-n 50] [--json]
  google <moj|karel> keep get <INDEX_ALEBO_TEXT> [--json]
  google <moj|karel> keep add [--title "Názov"] --text "Obsah"`);
  process.exit(2);
}

export async function runKeep(alias: AccountAlias, expectedEmail: string, rawArgs: string[]): Promise<number> {
  const args = [...rawArgs];
  const cmd = args.shift();
  if (!cmd || cmd === "-h" || cmd === "--help") keepUsage();

  const json = takeBool(args, "--json");
  const profileDir = keepProfileDir(alias);
  const unlock = acquireLock(profileDir);

  let cdp: CdpClient | undefined;
  try {
    cdp = await launchKeepBrowser(profileDir);

    if (cmd === "status") {
      const state = await openKeepAndWait(cdp);
      const notes = state.loggedIn ? await scrapeNotes(cdp, 200) : [];
      const res = {
        alias,
        expectedEmail,
        loggedIn: state.loggedIn,
        account: state.accountText,
        noteCount: notes.length,
        url: state.url,
      };
      if (json) console.log(JSON.stringify(res, null, 2));
      else if (state.loggedIn) {
        console.log(`${alias} (${expectedEmail}): prihlásený (${state.accountText || "účet nerozpoznaný"}), poznámok: ${notes.length}`);
      } else {
        console.log(`${alias} (${expectedEmail}): neprihlásený (presmerované na ${state.url})`);
      }
      return state.loggedIn ? 0 : 1;
    }

    if (cmd === "list" || cmd === "search" || cmd === "get") {
      const archived = takeBool(args, "--archived");
      const label = parseFlag(args, "--label");
      const limit = Number(parseFlag(args, "-n") ?? "50");
      const query = args.join(" ").trim();
      if ((cmd === "search" || cmd === "get") && !query) keepUsage();

      const hash = archived
        ? "#archive"
        : label
          ? `#label/${encodeURIComponent(label)}`
          : cmd === "search"
            ? `#search/text=${encodeURIComponent(query)}`
            : "";

      const state = await openKeepAndWait(cdp, hash);
      if (!state.loggedIn) {
        console.error(`google ${alias} keep: profil nie je prihlásený (presmerované na ${state.url})`);
        return 1;
      }

      let notes = await scrapeNotes(cdp, Number.isFinite(limit) && limit > 0 ? limit : 50);
      if (cmd === "get") {
        const idx = /^\d+$/.test(query) ? Number(query) : -1;
        const q = query.toLowerCase();
        notes =
          idx > 0
            ? notes.filter((n) => n.index === idx)
            : notes.filter(
                (n) =>
                  n.title.toLowerCase().includes(q) ||
                  n.body.toLowerCase().includes(q) ||
                  n.items.some((i) => i.text.toLowerCase().includes(q)),
              );
      }

      if (json) {
        console.log(JSON.stringify(notes, null, 2));
      } else if (notes.length === 0) {
        console.log("Žiadne poznámky.");
      } else {
        console.log(notes.map(formatNote).join("\n\n"));
      }
      return 0;
    }

    if (cmd === "add") {
      const title = parseFlag(args, "--title") ?? "";
      const textFlag = parseFlag(args, "--text");
      const text = textFlag ?? args.join(" ").trim();
      if (!title && !text) keepUsage();

      const state = await openKeepAndWait(cdp);
      if (!state.loggedIn) {
        console.error(`google ${alias} keep: profil nie je prihlásený (presmerované na ${state.url})`);
        return 1;
      }

      const created = await cdp.evalJson<{ ok: boolean; error?: string }>(`
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        return (async () => {
          const trigger = document.querySelector('[aria-label*="Take a note"], [aria-label*="Napíšte poznámku"], [aria-label*="Vytvoriť poznámku"]');
          if (!trigger) return { ok: false, error: "nenašlo sa pole na novú poznámku" };
          trigger.click();
          await sleep(400);
          const composer = document.querySelector('.h1U9Be-xhiy4');
          if (!composer) return { ok: false, error: "editor novej poznámky sa neotvoril" };
          const titleBox = composer.querySelector('.r4nke-YPqjbf');
          const bodyBox = composer.querySelector('.h1U9Be-YPqjbf');
          const t = ${JSON.stringify(title)};
          const b = ${JSON.stringify(text)};
          if (t && titleBox) {
            titleBox.focus();
            document.execCommand("insertText", false, t);
            await sleep(150);
          }
          if (b && bodyBox) {
            bodyBox.focus();
            document.execCommand("insertText", false, b);
            await sleep(150);
          }
          const closeBtn = Array.from(composer.querySelectorAll('[role="button"], button')).find((el) =>
            /^(Close|Zavrieť)$/i.test((el.innerText || el.getAttribute("aria-label") || "").trim())
          );
          if (closeBtn) closeBtn.click();
          else document.body.click();
          await sleep(1200);
          return { ok: true };
        })();
      `);

      if (!created.ok) {
        console.error(`google ${alias} keep add: ${created.error ?? "nepodarilo sa uložiť poznámku"}`);
        return 1;
      }
      if (json) console.log(JSON.stringify({ ok: true, alias, title, text }));
      else console.log(`Pridaná poznámka do Keep (${alias}): ${title || text.slice(0, 60)}`);
      return 0;
    }

    keepUsage();
  } finally {
    if (cdp) await cdp.close();
    unlock();
  }
}
