#!/usr/bin/env python3
"""Výkaz práce pre eSYST (duálne štúdium, plat): ~/Work/dual/1.plat/<mesiac>.xlsx na x270.

  vykaz                 zapíše dokončené dni, ktoré ešte zapísané nie sú (vykaz.timer cez deň)
  vykaz ukaz DÁTUM      čo by za deň zapísal teraz (ako znova), nič nemení
  vykaz zapis DÁTUM     zapíše jeden deň (aj už zapísaný: pridá len sedenia, ktoré v súbore ešte nie sú)
  vykaz znova DÁTUM     deň nanovo: svoje nezmenené riadky toho dňa nahradí novým výpočtom (jeho riadky ostanú)
  vykaz vrat [MESIAC]   vráti súbor mesiaca do stavu pred posledným zápisom (záloha)
  vykaz stav            zapísané dni, posledné zálohy, stav zberu okien
  vykaz export [RRRR-MM] zo súboru mesiaca vyrobí „Karol Ľupták – <mesiac> <rok>.xlsx“ pre ekonomiku (čas podľa
                        vlákien a riadkov a na základe čoho); robí to aj po každom zápise
                        (riadok, ktorý v ňom vymaže, ostane vynechaný aj v ďalších verziách)
  vykaz vymazane [RRRR-MM] [vrat]  čo v ňom vymazal; vrat to zaráta znova
  vykaz poslat          posledný deň mesiaca (vykaz-poslat.timer) o 20:00 pošle súbor z exportu
                        na ekonomika@esyst.sk cez Weft (predmet „Karol Ľupták“, bez textu); POSLAT_Z = None vypne

Riadok súboru je jedno sedenie: popis | "D.M.RRRR H:MM-H:MM" | "H.MM h" (hodiny.minúty); čas, ktorý nie je na
celú minútu, má aj sekundy ("13:40:30", "1.05.30 h", vždy po pol minúte). Posledný riadok "H.MM h | spolu".
Sedenia skladá z jeho správ v eSYST vláknach T3 na všetkých strojoch (t3-esyst.py) a z času, keď mal na x270
aktívny Outlook, Teams, eSYST vlákno T3 alebo pracovný súbor (okna.py). Čas vo vlastnom vlákne uprostred
sedenia odráta: B je od-do, C čistý čas. Čas na utorkovej praxi (dochadzka) a čas, ktorý už v súbore je, vynechá. Popis napíše Haiku; sedenie, ktoré nie je práca pre eSYST,
vynechá. Pred každou zmenou zálohuje súbor do ~/.local/share/vykaz/zalohy/.
"""
import itertools, json, os, re, shlex, shutil, subprocess, sys, tempfile
from collections import Counter
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import openpyxl
from openpyxl.cell.rich_text import CellRichText, TextBlock
from openpyxl.cell.text import InlineFont
from openpyxl.styles import Alignment, Font, PatternFill

TZ = ZoneInfo("Europe/Bratislava")
HERE = Path(__file__).resolve().parent
PLAT = Path.home() / "Work/dual/1.plat"
DATA = Path.home() / ".local/share/vykaz"
STAV, ZALOHY, OKNA = DATA / "zapisane.json", DATA / "zalohy", DATA / "okna"
DOCH = Path.home() / "Work/dual/dochadzka/zaznamy"
START = date(2026, 11, 1)  # earlier months were filled by hand
STROJE = ["asus", "dell", "e540"]  # T3 on other machines; x270's own T3 is read locally
CLAUDE = next((p for p in [Path.home() / ".local/share/mise/installs/claude/latest/claude",
                           Path.home() / ".local/bin/claude"] if p.exists()), "claude")
OPENCODE = next((p for p in [Path.home() / ".local/share/mise/installs/opencode/latest/opencode",
                             Path.home() / ".local/bin/opencode"] if p.exists()), None)
CODEX = next((p for p in [Path.home() / ".local/share/mise/installs/codex/latest/bin/codex",
                          Path.home() / ".local/bin/codex"] if p.exists()), None)
CODEX_DOMY = [Path.home() / ".codex-t3code/infowork", Path.home() / ".codex-t3code/moj"]
MESIACE = {1: "januar", 2: "februar", 3: "marec", 4: "april", 5: "maj", 6: "jun", 7: "jul", 8: "august",
           9: "September", 10: "oktober", 11: "november", 12: "december"}
# Work is the time he spends in a thread: reading the agent's answer, thinking, typing. Before one of his
# messages that is the time since the answer was ready or since his last message anywhere, at most what reading
# and writing it can take; the agent working afterwards is not his work. Focused windows on x270 count as they are.
CITANIE = 1000   # characters of the agent's answer he reads in a minute
PISANIE = 40     # characters he writes (and thinks over) in a minute
NAD_SPRAVOU = 1, 10  # minutes before one message: at least, at most
PO_SPRAVE = 1    # minutes after sending it
OKNO_MAX = 20    # one focused Outlook/Teams/T3 interval counts at most this long (he may have walked away)
MEDZERA = 2      # events closer than this are one sitting
OSOBNE_MOST = 15  # minutes in his own (non-eSYST) threads that still keep one sitting together; they are subtracted
MIN_SEDENIE = 0.5  # minutes: shorter sittings (their time without his own threads) are dropped (Karchi 24. 11.)
# Projects that are eSYST work as a whole: their messages and threads count without asking the model, so the same
# day always comes out the same. Other projects (Obhajoba práce, No project) are judged message by message.
FIREMNE = ("SPOTREX", "eSYST", "Hurbanova", "eSYSTAK", "enex", "Vaultgarden")  # not partsheet: his choir songbook (23. 11.)
KROK = 30        # seconds: start, end and duration are rounded to the nearest half minute
PRAVIDLA = 7     # raise when the counting changes: days written by older rules are counted again (auto)
ZOBUDENY = range(7, 23)  # the timer writes only by day: no model runs while he sleeps
EKONOMIKA = "ekonomika@esyst.sk"  # Andrea Hanková, ekonomika eSYST
PREDMET = "Karol Ľupták"  # the whole mail: this subject and the file, no text (Karchi 24. 11.)
POSLAT_Z = "administrativa@esyst.sk"  # Outlook in Weft; he said it may go (29. 11.); None = do not send, only tell him
ODOSLANE = DATA / "odoslane.json"
TYPY, PODKLADY = DATA / "typy.json", DATA / "podklady"  # row -> work type; per day: what the time was counted from
NAZVY = {1: "január", 2: "február", 3: "marec", 4: "apríl", 5: "máj", 6: "jún", 7: "júl", 8: "august",
         9: "september", 10: "október", 11: "november", 12: "december"}
WEFT = next((p for p in [Path.home() / ".local/bin/weft"] if p.exists()), "weft")  # systemd PATH lacks ~/.local/bin


def subor(d):
    return PLAT / f"{MESIACE[d.month]}.xlsx"


def stav():
    return json.loads(STAV.read_text()) if STAV.exists() else {}


def uloz_stav(s):
    DATA.mkdir(parents=True, exist_ok=True)
    STAV.write_text(json.dumps(s, ensure_ascii=False, indent=1) + "\n")


def hm(t):
    return f"{t.hour}:{t.minute:02d}"


def hms(t):
    """'13:40', or '13:40:30' when it is not a whole minute."""
    return hm(t) + (f":{t.second:02d}" if t.second else "")


def trvanie(sekundy):
    """'1.05 h', or '1.05.30 h' with the seconds when it is not whole minutes."""
    h, m, s = sekundy // 3600, sekundy // 60 % 60, sekundy % 60
    return f"{h}.{m:02d}" + (f".{s:02d}" if s else "") + " h"


def sekundy_bunky(v):
    """'1.3h', '2.09h', '2.30 h', '1.05.30 h' or 1.3 -> seconds; after the dot minutes (1.3 = 1:30), then seconds."""
    m = re.match(r"\s*(\d+)(?:[.,](\d{1,2})(?:[.:](\d{1,2}))?)?", str(v or ""))
    if not m:
        return 0
    return int(m[1]) * 3600 + int((m[2] or "0").ljust(2, "0")) * 60 + int(m[3] or 0)


# --- sources ----------------------------------------------------------------

def t3_spravy(d):
    src = (HERE / "t3-esyst.py").read_text()
    out = []
    jobs = [("x270", [sys.executable, "-I", str(HERE / "t3-esyst.py"), str(d), str(d)], None)]
    jobs += [(m, ["ssh", "-o", "ConnectTimeout=10", "-o", "BatchMode=yes", m, "python3", "-", str(d), str(d)], src)
             for m in STROJE]
    procs = [(m, subprocess.Popen(cmd, stdin=subprocess.PIPE if s else subprocess.DEVNULL, stdout=subprocess.PIPE,
                                  stderr=subprocess.PIPE, text=True)) for m, cmd, s in jobs]
    chyby = []
    for (m, p), (_, _, s) in zip(procs, jobs):
        try:
            so, se = p.communicate(s, timeout=120)
            rows = json.loads(so)
        except (ValueError, subprocess.TimeoutExpired):
            p.kill()
            chyby.append(m)
            continue
        for r in rows:
            t = datetime.fromisoformat(r["ts"].replace("Z", "+00:00")).astimezone(TZ)
            if t.date() in (d, d - timedelta(days=1)):  # the evening before only bounds work after midnight
                out.append({"t": t, "stroj": m, **r})
    return sorted(out, key=lambda r: r["t"]), chyby


def okna(d):
    """Focus intervals of Outlook, Teams, Weft chats with work people, T3 threads and work files that day:
    [(start, end, druh, titul)]."""
    def citaj(x):
        f = OKNA / f"{x}.tsv"
        rows = []
        for line in (f.read_text().splitlines() if f.exists() else []):
            p = line.split("\t")
            if len(p) >= 2:
                rows.append((datetime.fromtimestamp(int(p[0]), TZ), p[1], p[2] if len(p) > 2 else ""))
        return rows
    # a focus that runs over midnight: the day before's last line starts it, the next day's first line ends it
    rows = citaj(d - timedelta(days=1))[-1:] + citaj(d) + citaj(d + timedelta(days=1))[:1]
    zac = datetime.combine(d, datetime.min.time(), TZ)
    kon = zac + timedelta(days=1)
    out = []
    for (t, k, title), nxt in zip(rows, rows[1:] + [None]):
        if k == "-":
            continue
        end = min(nxt[0] if nxt else t, t + timedelta(minutes=OKNO_MAX), kon)
        t = max(t, zac)
        if end > t:  # even a few seconds: the sitting minimum decides what counts
            out.append((t, end, k, title))
    return out


def prax(d):
    """Tuesday practice intervals from dochadzka, which are not paid work."""
    f = DOCH / f"{d}.json"
    if not f.exists():
        return []
    z = json.loads(f.read_text())
    c = lambda s: datetime.combine(d, datetime.strptime(s, "%H:%M").time(), TZ)
    if z.get("useky"):
        return [(c(a), c(b)) for a, b in z["useky"]]
    if "od" in z and "do" in z:
        return [(c(z["od"]), c(z["do"]))]
    return []


CAS = re.compile(r"\s*(\d+)\.(\d+)\.(\d{4})\s+(\d+):(\d+)(?::(\d+))?\s*-\s*(\d+):(\d+)(?::(\d+))?")


def interval(cas, d):
    """'19.11.2026 13:40-13:50' or '19.11.2026 13:40:30-13:50' -> (start, end) when it is day d, else None."""
    m = CAS.match(str(cas or ""))
    if not (m and date(int(m[3]), int(m[2]), int(m[1])) == d):
        return None
    a = datetime(d.year, d.month, d.day, int(m[4]), int(m[5]), int(m[6] or 0), tzinfo=TZ)
    b = datetime(d.year, d.month, d.day, int(m[7]), int(m[8]), int(m[9] or 0), tzinfo=TZ)
    return a, b if b > a else b + timedelta(days=1)


def v_subore(ws, d):
    """Intervals already in the sheet for day d (his own rows and earlier writes)."""
    return [iv for r in ws.iter_rows(min_col=2, max_col=2) if (iv := interval(r[0].value, d))]


# --- sittings ---------------------------------------------------------------

def odober(iv, dier):
    """iv minus each interval in dier."""
    for a, b in dier:
        nove = []
        for s, e, x in iv:
            if e <= a or s >= b:
                nove.append((s, e, x))
                continue
            if s < a:
                nove.append((s, a, x))
            if e > b:
                nove.append((b, e, x))
        iv = nove
    return iv


def pred_spravou(r, vsetky):
    """When the work on message r began: reading and writing it, not before the answer it replies to or his
    previous message anywhere (on any machine)."""
    t = r["t"]
    m = NAD_SPRAVOU[0] + r.get("odpoved", 0) / CITANIE + r.get("dlzka", len(r["text"])) / PISANIE
    od = t - timedelta(minutes=min(NAD_SPRAVOU[1], m))
    hore = [x["t"] for x in vsetky if x["t"] < t]
    if r.get("pripravene"):
        hore.append(datetime.fromisoformat(r["pripravene"].replace("Z", "+00:00")).astimezone(TZ))
    hore = [h for h in hore if h < t]
    return max([od] + hore)


def zaokruhli(t):
    """Nearest half minute (KROK)."""
    h = t.replace(minute=0, second=0, microsecond=0)
    return h + timedelta(seconds=KROK * int(((t - h).total_seconds() + KROK / 2) // KROK))


def prekryv(a, b, ivs):
    """Seconds of the intervals ivs inside a..b."""
    return sum(max(0.0, (min(b, e) - max(a, s)).total_seconds()) for s, e in ivs)


def sedenia(d, spravy, okn, vynechat, vsetky=None, osobne=()):
    """Sittings from his eSYST messages and focused work windows. osobne: when one of his own threads had focus;
    that time keeps a sitting together (up to OSOBNE_MOST) but is subtracted from it ("sek")."""
    vsetky = spravy if vsetky is None else vsetky
    iv = [(pred_spravou(r, vsetky), r["t"] + timedelta(minutes=PO_SPRAVE), ("sprava", r)) for r in spravy]
    iv += [(s, e, ("okno", (k, title))) for s, e, k, title in okn]
    iv.sort(key=lambda x: x[0])
    spojene = []
    for s, e, x in iv:
        if spojene:
            medzera = (s - spojene[-1]["do"]).total_seconds()
            vlastne = prekryv(spojene[-1]["do"], s, osobne)
            if medzera - vlastne <= MEDZERA * 60 and vlastne <= OSOBNE_MOST * 60:
                spojene[-1]["do"] = max(spojene[-1]["do"], e)
                spojene[-1]["veci"].append(x)
                continue
        spojene.append({"od": s, "do": e, "veci": [x]})
    out = []
    for sd in spojene:
        if (sd["do"] - sd["od"]).total_seconds() - prekryv(sd["od"], sd["do"], osobne) < MIN_SEDENIE * 60:
            continue  # before rounding, so a quick reply never grows past the minimum by rounding
        # round to the nearest half minute, then cut out practice and what the sheet already has
        a, b = zaokruhli(sd["od"]), zaokruhli(sd["do"])
        a = max(a, datetime.combine(d, datetime.min.time(), TZ))
        b = min(b, datetime.combine(d + timedelta(days=1), datetime.min.time(), TZ))
        for s, e, _ in odober([(a, b, None)], vynechat):
            sek = (e - s).total_seconds() - prekryv(s, e, osobne)
            sek = KROK * int((sek + KROK / 2) // KROK)
            if sek < MIN_SEDENIE * 60:
                continue  # what is left of it beside rows already in the sheet
            out.append({"od": s, "do": e, "sek": sek, "veci": sd["veci"]})
    return out


def podklad(sd):
    lines = []
    for kind, x in sd["veci"]:
        if kind == "sprava":
            lines.append(f"{hm(x['t'])} [{x['projekt']} / {x['vlakno']}] {x['text'][:220]}")
        else:
            k, title = x
            lines.append(f"(okno {k}: {title[:80]})")
    return lines[:40]


PRIKLADY = """Implementovanie účtovacej jednotky do spotrexu
Prihlasovanie na VPN a CRS 40
Pripájanie na CRS 40 do KBF
Automatizovanie Spotrexu, pripravovanie na škálovanie, MQTT konfigurácia
Odpovedanie na nočné úlohy
Spotrex finálne úpravy pred zajtrajšou ponukou a deployom
Balancovanie hardwaru a správneho modelu pre firemné AI
Vytváranie softvérového prototypu na VPS pre testovanie"""


def ciel():
    """The "Čo sa ráta" section of predpoklady.md: what counts as eSYST work, as he can correct it."""
    t = (HERE / "predpoklady.md").read_text()
    return t.split("## Čo sa ráta", 1)[1].split("\n## ", 1)[0].strip()


def _parsuj_odpovede(text, n):
    got = {}
    for line in (text or "").splitlines():
        m = re.match(r"\s*(\d+)\s*[:.)]\s*(\S.*)", line)
        if m:
            got[int(m[1])] = m[2].strip().rstrip(".")
    return [got[i] for i in range(1, n + 1)] if all(got.get(i) for i in range(1, n + 1)) else None


def _je_chyba_prihlasenia(text):
    """True only when Claude really failed authentication, ignoring its routine sign-in expiry warning,
    weekly/rate limits, and temporary network/DNS errors."""
    bez_varovania = "\n".join(
        l for l in (text or "").splitlines()
        if not re.search(r"Warning:\s*this sign-in ends between", l, re.I)
    )
    if re.search(r"weekly limit|usage limit|rate limit|EAI_AGAIN|Can't reach|ETIMEDOUT|ENOTFOUND", bez_varovania, re.I):
        return False
    return bool(re.search(r"not logged in|please log ?in|authentication|invalid api key|setup-token|claude auth login", bez_varovania, re.I))


def _zalozny_model(prompt, n):
    """Fallback CLIs when Claude Haiku hits its weekly limit or fails: OpenCode free, then Codex (eSYST, then personal)."""
    chyby = []
    if OPENCODE:
        try:
            r = subprocess.run([str(OPENCODE), "run", "-m", "opencode/deepseek-v4.1-flash-free", prompt],
                               capture_output=True, text=True, timeout=180)
            ans = _parsuj_odpovede(r.stdout, n) if r.returncode == 0 else None
            if ans:
                return ans, chyby
            chyby.append(f"opencode({r.returncode}): {(r.stderr or r.stdout).strip()[:120]}")
        except (OSError, subprocess.TimeoutExpired) as e:
            chyby.append(f"opencode: {e}")
    if CODEX:
        for dom in CODEX_DOMY:
            if not dom.is_dir():
                continue
            tmp = None
            try:
                with tempfile.NamedTemporaryFile(prefix="vykaz-codex-", suffix=".txt", delete=False) as tf:
                    tmp = Path(tf.name)
                env = dict(os.environ, CODEX_HOME=str(dom))
                r = subprocess.run(
                    [str(CODEX), "exec", "--skip-git-repo-check", "-c", "model_reasoning_effort=low",
                     "-s", "read-only", "-o", str(tmp), prompt],
                    env=env, capture_output=True, text=True, timeout=180)
                text = tmp.read_text() if tmp.exists() else ""
                ans = _parsuj_odpovede(text, n) if r.returncode == 0 else None
                if ans:
                    return ans, chyby
                chyby.append(f"codex/{dom.name}({r.returncode}): {(r.stderr or r.stdout).strip()[:120]}")
            except (OSError, subprocess.TimeoutExpired) as e:
                chyby.append(f"codex/{dom.name}: {e}")
            finally:
                if tmp:
                    tmp.unlink(missing_ok=True)
    return None, chyby


def haiku(prompt, n):
    """Numbered answers 1..n from Haiku, falling back to OpenCode/Codex on failure (e.g. weekly limit);
    any gap, empty answer or error across all models stops the run before anything is written."""
    claude_out = ""
    claude_err = ""
    claude_rc = 1
    try:
        r = subprocess.run([str(CLAUDE), "-p", "--model", "claude-haiku-5-5", prompt],
                           capture_output=True, text=True, timeout=300)
        claude_rc, claude_out, claude_err = r.returncode, r.stdout, r.stderr
        ans = _parsuj_odpovede(claude_out, n) if claude_rc == 0 else None
        if ans:
            return ans
    except (OSError, subprocess.TimeoutExpired) as e:
        claude_err = str(e)
    ans, zalohy_chyby = _zalozny_model(prompt, n)
    if ans:
        return ans
    if _je_chyba_prihlasenia(claude_out + "\n" + claude_err):
        notify("Výkaz nezapisuje: Claude na x270 nie je prihlásený (claude setup-token)")
    extra = f" | fallback: {'; '.join(zalohy_chyby)}" if zalohy_chyby else ""
    sys.exit(f"Haiku zlyhal ({claude_rc}): {claude_out[:240]} {claude_err[:240]}{extra}")


def firemne(d, spravy, vlakna=()):
    """His messages that are eSYST work, judged one by one, so that an unrelated thread in between does not make
    one long paid sitting out of them; and which of the T3 threads he had focused on x270 ("project / thread")
    are eSYST work. Returns (messages, set of thread titles)."""
    isto = [r for r in spravy if r["projekt"].startswith(FIREMNE)]
    spravy = [r for r in spravy if not r["projekt"].startswith(FIREMNE)]
    isto_v = {v for v in vlakna if v.startswith(FIREMNE)}
    vlakna = sorted(set(vlakna) - isto_v)
    if not spravy and not vlakna:
        return isto, isto_v
    zoznam = [f"{hm(r['t'])} [{r['projekt']} / {r['vlakno']}] {r['text'][:220]}" for r in spravy]
    zoznam += [f"(otvorené vlákno, bez správy) [{v}]" for v in vlakna]
    n = len(zoznam)
    prompt = f"""Karol pracuje popri škole pre firmu eSYST s.r.o. a vedie si výkaz odpracovaných hodín. Pri každej jeho správe AI agentovi z {d.day}.{d.month}.{d.year} a pri každom vlákne, ktoré mal otvorené, rozhodni, či je to práca pre eSYST.

{ciel()}

Odpovedz presne {n} riadkami v tvare „ČÍSLO: A“ (práca pre eSYST) alebo „ČÍSLO: N“ (nie), ničím iným. Krátka správa bez obsahu („ok“, „pokračuj“, „/compact“) patrí k vláknu, v ktorom je.

""" + "\n".join(f"{i + 1}: {z}" for i, z in enumerate(zoznam))
    ano = [a.upper().startswith("A") for a in haiku(prompt, n)]
    ano_s = [r for r, a in zip(spravy, ano) if a]
    return sorted(isto + ano_s, key=lambda r: r["t"]), isto_v | {v for v, a in zip(vlakna, ano[len(spravy):]) if a}


def popisy(d, sed):
    """One line per sitting from Haiku, '' for a sitting that is not eSYST work."""
    if not sed:
        return []
    bloky = "\n\n".join(f"SEDENIE {i + 1} ({hm(s['od'])}-{hm(s['do'])}):\n" + "\n".join(podklad(s))
                        for i, s in enumerate(sed))
    prompt = f"""Karol pracuje popri škole (duálne štúdium) pre firmu eSYST s.r.o. v Žiline a vedie si výkaz odpracovaných hodín za plat. Za deň {d.day}.{d.month}.{d.year} máš sedenia: jeho správy AI agentom v T3 Code (čas, [projekt / vlákno], text) a okná, ktoré mal otvorené (Outlook, Teams, vlákna T3).

{ciel()}

Pre každé sedenie napíš jeden riadok do stĺpca popisu: podstatné mená zo slovies, po slovensky, vecne, najviac 12 slov, bez bodky na konci, v štýle týchto starších riadkov:
{PRIKLADY}

Všetko v sedeniach už je firemná práca (osobné vlákna sú vynechané), takže každé sedenie dostane popis. Odpovedz presne {len(sed)} riadkami v tvare „ČÍSLO: text“ a ničím iným.

{bloky}"""
    return ["" if t.upper().startswith("NIC") else t for t in haiku(prompt, len(sed))]


def navrh(d, ws, zmazane=()):
    """zmazane: times of rows vykaz wrote and he deleted; that time is not proposed again."""
    spravy, chyby = t3_spravy(d)
    zm = [iv for c in zmazane if (iv := interval(c, d))]
    vynechat = (v_subore(ws, d) if ws is not None else []) + zm + prax(d)
    # a message inside a row already in the sheet (his, or one he edited) is counted there, and one inside a row he
    # deleted is work he rejected: neither adds time around it, even where newer rules would start it earlier
    okn = okna(d)
    prace, vlakna = firemne(d, [r for r in spravy if r["t"].date() == d and r.get("esyst", True)],
                            [t for _, _, k, t in okn if k == "t3"])
    uloz_podklad(d, prace, okn, vlakna, chyby, spravy)
    dna_spravy = [r for r in prace if not any(a <= r["t"] <= b for a, b in vynechat)]
    # a focused thread that is not eSYST work is his own: subtracted from the sitting around it
    osobne = [(s, e) for s, e, k, t in okn if k == "t3" and t not in vlakna]
    praca = [o for o in okn if o[2] != "t3" or o[3] in vlakna]
    sed = sedenia(d, dna_spravy, praca, vynechat, spravy, osobne)
    txt = popisy(d, sed)
    rows = [(t, s) for t, s in zip(txt, sed) if t]
    return [{"popis": t, "cas": f"{d.day}.{d.month}.{d.year} {hms(s['od'])}-{hms(s['do'])}",
             "sek": int(s["sek"])} for t, s in rows], chyby, len(sed)


def uloz_podklad(d, prace, okn, vlakna, chyby, vsetky):
    """What the day's work time was counted from, for the podklady file: his eSYST messages (no text) and the
    work windows. Kept when asus and x270 answered; a sleeping dell/e540 is noted ("chyby") and asked again
    before sending (podklad_dna obnov)."""
    p = {"spravy": [{"t": r["t"].isoformat(), "projekt": r["projekt"], "vlakno": r["vlakno"], "stroj": r.get("stroj", ""),
                     "od": pred_spravou(r, vsetky).isoformat()} for r in prace if r["t"].date() == d],
         "okna": [[a.isoformat(), b.isoformat(), k, t] for a, b, k, t in okn if k != "t3" or t in vlakna],
         "chyby": chyby}
    if "asus" not in chyby and "x270" not in chyby:
        PODKLADY.mkdir(parents=True, exist_ok=True)
        (PODKLADY / f"{d}.json").write_text(json.dumps(p, ensure_ascii=False, indent=1) + "\n")
    return p


def podklad_dna(d, obnov=False):
    f = PODKLADY / f"{d}.json"
    if f.exists() and not (obnov and json.loads(f.read_text())["chyby"]):
        p = json.loads(f.read_text())
        if any("stroj" not in x or "od" not in x for x in p["spravy"]):  # kept before these were (28./29. 11.): add them
            spravy, chyby = t3_spravy(d)
            kde = {(x["t"].isoformat(), x["vlakno"]): x for x in spravy}
            for x in p["spravy"]:
                if (y := kde.get((x["t"], x["vlakno"]))):
                    x["stroj"], x["od"] = y.get("stroj", ""), pred_spravou(y, spravy).isoformat()
                else:
                    x.setdefault("stroj", "")
            if not chyby:
                f.write_text(json.dumps(p, ensure_ascii=False, indent=1) + "\n")
        return p
    spravy, chyby = t3_spravy(d)
    okn = okna(d)
    prace, vlakna = firemne(d, [r for r in spravy if r["t"].date() == d and r.get("esyst", True)],
                            [t for _, _, k, t in okn if k == "t3"])
    return uloz_podklad(d, prace, okn, vlakna, chyby, spravy)


# --- the files for ekonomika -------------------------------------------------

def typy():
    """[(name, what belongs there)] from the "Typy práce" section of predpoklady.md, in the file's order."""
    t = (HERE / "predpoklady.md").read_text().split("## Typy práce", 1)[1].split("\n## ", 1)[0]
    return [(m[1], m[2].strip()) for m in re.finditer(r"^- \*\*(.+?)\*\*:\s*(.*)$", t, re.M)]


def zarad(riadky):
    """Work type of each row {key ("cas popis"): popis}; Haiku decides new ones once, typy.json remembers them.
    A row without a description goes to the last type."""
    mena = [n for n, _ in typy()]
    pamat = json.loads(TYPY.read_text()) if TYPY.exists() else {}
    nove = sorted(k for k, popis in riadky.items() if popis and pamat.get(k) not in mena)
    if nove:
        zoznam = "\n".join(f"{i}. {n}: {o}" for i, (n, o) in enumerate(typy(), 1))
        prompt = f"""Riadky výkazu práce pre firmu eSYST zaraď do typov práce:
{zoznam}

Odpovedz presne {len(nove)} riadkami v tvare „ČÍSLO RIADKU: ČÍSLO TYPU“ a ničím iným.

""" + "\n".join(f"{i + 1}: {riadky[k]}" for i, k in enumerate(nove))
        for k, a in zip(nove, haiku(prompt, len(nove))):
            m = re.match(r"\d+", a)
            pamat[k] = mena[int(m[0]) - 1] if m and 1 <= int(m[0]) <= len(mena) else mena[-1]
        DATA.mkdir(parents=True, exist_ok=True)
        TYPY.write_text(json.dumps(pamat, ensure_ascii=False, indent=1) + "\n")
    return {k: pamat[k] if pamat.get(k) in mena else mena[-1] for k in riadky}


DRUHY = {"outlook": "Outlook", "teams": "Teams", "weft": "Weft", "subor": "súbor", "t3": "vlákno T3"}


def v_riadku(t, iv, zaciatky, konce=()):
    """Message time t belongs to the row iv (zaciatky, konce: where the day's rows start and end). One right at its
    end belongs to the row that starts there; the half minute before its start (a is rounded) only when no row
    ends there."""
    a, b = iv
    return (a <= t or a not in konce and a - timedelta(seconds=KROK) <= t) and (t < b or t == b and b not in zaciatky)


def sprava_po(iv, p, zaciatky):
    """For a row cut short by the next one (it ends where another starts): the message right after it, when the
    work on it began by the row's end plus MEDZERA, so it was the same sitting ("od"; without it the latest it
    can have begun, NAD_SPRAVOU[0] before it); None when a machine is missing (its message may be the one)."""
    b = iv[1]
    if b not in zaciatky or p.get("chyby"):
        return None
    # only the first one after it can be of its sitting: a later one's work began after that one was sent
    x = next((x for x in sorted(p["spravy"], key=lambda x: x["t"]) if b <= datetime.fromisoformat(x["t"])), None)
    if not x:
        return None
    t = datetime.fromisoformat(x["t"])
    od = datetime.fromisoformat(x["od"]) if x.get("od") else t - timedelta(minutes=NAD_SPRAVOU[0])
    return x if od <= b + timedelta(minutes=MEDZERA) else None


def vdaka_po(iv, sek, p, zaciatky=(), konce=()):
    """The message after a cut-short row (sprava_po) when its thread got time from the row because of it (not from
    a focused window or an earlier message); both sheets list it only then."""
    x = sprava_po(iv, p, zaciatky) if iv and p else None
    if not x:
        return None
    z = ("t3", x["projekt"], x["vlakno"])
    return x if rozdel(iv, sek, p, zaciatky, konce).get(z, 0) > rozdel(iv, sek, p, zaciatky, konce, bez_po=True).get(z, 0) else None


def preco(iv, p, svoj, zaciatky=(), konce=(), sek=None, vynechat=()):
    """Lines saying what a row's time was counted from: his messages in eSYST threads and the work windows.
    svoj: vykaz wrote the row (else he wrote it by hand); zaciatky: when the day's other rows start; sek: the row's
    seconds in the sheet (its from-to when not given); vynechat: sources he deleted from the file."""
    if not svoj:
        return ["zapísal Karol ručne"]
    if not iv or not p:
        return ["podklad sa teraz nedal načítať"]
    a, b = iv
    vl = {}
    for r in p["spravy"]:
        t = datetime.fromisoformat(r["t"])
        if v_riadku(t, iv, zaciatky, konce) and ("t3", r["projekt"], r["vlakno"]) not in vynechat:
            vl.setdefault(f"{r['projekt']} / {r['vlakno']}", []).append(hm(t))
    pod = rozdel(iv, sek or int((b - a).total_seconds()), p, zaciatky, konce)
    vlakna = {(x["projekt"], x["vlakno"]) for x in p["spravy"]}
    r = vdaka_po(iv, sek or int((b - a).total_seconds()), p, zaciatky, konce)
    if not vl and r and ("t3", r["projekt"], r["vlakno"]) not in vynechat:
        # a row cut short by the next one in the sheet: (part of) its time came from the message that row was made from
        vl[f"{r['projekt']} / {r['vlakno']}"] = [hm(datetime.fromisoformat(r["t"])) + " (čas pred touto správou)"]
    out = [f"správy vo vlákne T3 {k}: {', '.join(v)}" for k, v in vl.items()]
    ok, sucet = {}, Counter()  # (kind, title) -> its focus intervals inside the row (nearly touching ones merged
    # for reading), and its real focused seconds
    for s_, e_, k, t in p["okna"]:
        s, e = max(datetime.fromisoformat(s_), a), min(datetime.fromisoformat(e_), b)
        if e > s and pod.get(zz := zdroj_okna(k, t, vlakna)) and zz not in vynechat:  # only a window the row's time went to
            cist = ocisti(t)
            kt = (k, "" if k in ("teams", "outlook") else cist)  # all Teams / all Outlook together, as in the sheet
            meno = f" {nazov_okna(cist)}" if not kt[1] and cist else ""
            iv_ = ok.setdefault(kt, [])
            sucet[kt] += (e - s).total_seconds()
            if iv_ and iv_[-1][2] == meno and (s - iv_[-1][1]).total_seconds() < 60:
                iv_[-1][1] = max(iv_[-1][1], e)
            else:
                iv_.append([s, e, meno])
    for (k, t), ivs in sorted(ok.items(), key=lambda x: x[1][0][0]):
        sek = int(sucet[(k, t)])
        if sek < 30:  # under 30 s does not count (Karchi 28. 11.)
            continue
        out.append(f"okno {DRUHY.get(k, k)}{f' „{t}“' if t else ''} {dlzka(sek)}: " + ", ".join(f"{hms(s)}-{hms(e)}{m}" for s, e, m in ivs))
    if not out and p.get("chyby"):
        return [f"podklad je na počítači {', '.join(p['chyby'])}, ktorý teraz neodpovedal"]
    return out or ["bez podkladu"]


# the machine as T3 names it under a thread
T3_MENO = {"x270": "karchi", "asus": "asus-vivobook-x1504v", "dell": "dell-latitude-e5440", "e540": "thinkpad-e540"}
KAROL = ("karol",)
STROJE_VLAKIEN = DATA / "stroje.json"
NAJDI = """import json, os, sqlite3, sys
c = sqlite3.connect("file:" + os.path.expanduser("~/.t3/userdata/statev2.sqlite") + "?mode=ro", uri=True)
print(json.dumps([t for t in json.load(sys.stdin) if c.execute(
    "select 1 from orchestration_v2_projection_threads where title = ?", (t,)).fetchone()]))"""


def stroje_vlakien(tituly, znova=False):
    """{thread title: machine} for threads he only had open (no message, so t3_spravy does not say where they
    live); asked on each machine once, remembered in stroje.json ("" = found nowhere)."""
    pamat = json.loads(STROJE_VLAKIEN.read_text()) if STROJE_VLAKIEN.exists() else {}
    pamat = {t: m for t, m in pamat.items() if not (znova and t in tituly and not m)}
    nove = sorted(set(tituly) - set(pamat))
    if nove:
        zlyhal = False
        for m in ["x270"] + STROJE:
            cmd = [sys.executable, "-I", "-c", NAJDI] if m == "x270" else \
                ["ssh", "-o", "ConnectTimeout=10", "-o", "BatchMode=yes", m, "python3", "-c", shlex.quote(NAJDI)]
            try:
                r = subprocess.run(cmd, input=json.dumps(nove), capture_output=True, text=True, timeout=60)
                for t in json.loads(r.stdout):
                    pamat.setdefault(t, m)
            except (ValueError, OSError, subprocess.TimeoutExpired):
                zlyhal = True  # asleep: what it did not find is asked again next time
        for t in nove if not zlyhal else ():
            pamat.setdefault(t, "")
        DATA.mkdir(parents=True, exist_ok=True)
        STROJE_VLAKIEN.write_text(json.dumps(pamat, ensure_ascii=False, indent=1) + "\n")
    return {t: pamat.get(t, "") for t in tituly}


def od_vykazu(d, cas, popis, c, poznamka, zvysne):
    """vykaz wrote this row and he left it as it was written (same duration, no note); else the row is his. Read
    like odober_svoje: rows in file order, each row it wrote once matches once (zvysne: {day: Counter} per file),
    so his exact copy of it stays his."""
    kluc = f"{cas} {popis}"
    if not d or poznamka or not CAS.fullmatch(cas.strip()):  # "T Teams"+"Call" is not "T"+"Teams Call"
        return False
    z = zvysne.setdefault(d, Counter(svoje_riadky(d)))
    v = stav().get("dni", {}).get(str(d))
    iv = interval(cas, d)
    cakane = (v.get("trvania", {}) if isinstance(v, dict) else {}).get(kluc) or (
        trvanie(int((iv[1] - iv[0]).total_seconds())) if iv else None)
    if z[kluc] <= 0 or str(c or "").strip() != cakane:
        return False
    z[kluc] -= 1
    return True


def zdroj_okna(k, t, vlakna):
    """The source a focused window counts for: a T3 thread ("t3", projekt, vlakno) or a window ("okno", druh,
    titul without the browser; all Teams and all Outlook are one source each). None for a thread whose title was still the cut first message
    when it had focus ("…..."), which T3 renamed later: its seconds go to the message he wrote."""
    if k == "t3" and " / " in t:
        z = ("t3", *t.split(" / ", 1))
        return z if z[1:] in vlakna or not t.endswith("...") else None
    return ("okno", k, "" if k in ("teams", "outlook") else ocisti(t))  # all Teams / all Outlook: one card (28. 11.)


def ocisti(t):
    """A window title without the unread count, the browser and "Microsoft Teams"."""
    return re.sub(r"(\s+[-–|]\s+(Helium|Chromium|Google Chrome|Mozilla Firefox|Microsoft Teams))+$", "", re.sub(r"^\(\d+\)\s+", "", t))


def spoj(useky):
    """From-to spans sorted, touching ones joined (a gap between them is another card's time)."""
    out = []
    for s, e in sorted(useky):
        if out and s <= out[-1][1]:
            out[-1][1] = max(out[-1][1], e)
        else:
            out.append([s, e])
    return out


def rozdel(iv, sek, p, zaciatky=(), konce=(), bez_po=False, useky=False):
    """Which thread or window each second of an agent's row went to: the focused work window, else the message he
    was working towards (the next one in the row, else the last one in it, else for a row cut short by the next one
    the message right after it), else what the second before went to, else the next window in the row. Scaled to the row's seconds (his own threads are out of them).
    Returns {source: seconds}, source ("t3", projekt, vlakno) / ("okno", druh, titul) / ("bez", why); with useky
    also {source: [from, to] spans of the row it got} (the from-to the accountant reads)."""
    if not iv or not p:
        z = ("bez", "podklad sa nedal načítať")
        return ({z: sek}, {z: [list(iv)] if iv else []}) if useky else {z: sek}
    a, b = iv
    sp = sorted((datetime.fromisoformat(x["t"]), ("t3", x["projekt"], x["vlakno"])) for x in p["spravy"])
    vlakna = {(x["projekt"], x["vlakno"]) for x in p["spravy"]}
    ok = [(datetime.fromisoformat(s_), datetime.fromisoformat(e_), z) for s_, e_, k, t in p["okna"]
          if (z := zdroj_okna(k, t, vlakna))]
    fokus = Counter()
    for s_, e_, z in ok:
        fokus[z] += max(0, (min(e_, b) - max(s_, a)).total_seconds())
    ok = [x for x in ok if fokus[x[2]] >= 30]  # open under 30 s in the row is no podklad (Karchi 28. 11.): as if it was not there
    po = [("t3", x["projekt"], x["vlakno"]) for x in [None if bez_po else sprava_po(iv, p, zaciatky)] if x]
    bez = ("bez", f"podklad je na počítači {', '.join(p['chyby'])}, ktorý neodpovedal" if p.get("chyby") else "bez podkladu")
    surove, behy, z = Counter(), {}, None
    for i in range(int((b - a).total_seconds())):
        t = a + timedelta(seconds=i)
        z = next((z for s_, e_, z in ok if s_ <= t < e_), None) \
            or next((z for u, z in sp if t <= u and v_riadku(u, iv, zaciatky, konce)), None) \
            or next((z for u, z in reversed(sp) if u < t and v_riadku(u, iv, zaciatky, konce)), None) \
            or (po[0] if po else None) \
            or z \
            or next((z for s_, e_, z in sorted(ok) if t < s_ < b), None) \
            or bez
        surove[z] += 1
        r = behy.setdefault(z, [])
        if r and r[-1][1] == t:
            r[-1][1] = t + timedelta(seconds=1)
        else:
            r.append([t, t + timedelta(seconds=1)])
    spolu = sum(surove.values()) or 1
    out = {z: sek * n // spolu for z, n in surove.items()}
    for z, _ in sorted(surove.items(), key=lambda x: -(sek * x[1] % spolu))[:sek - sum(out.values())]:
        out[z] += 1  # the rounding remainder, so the sources add up to the row exactly
    kam = {}
    while male := sorted((z for z, n in out.items() if z[0] != "bez" and n < 30), key=out.get):
        n = out.pop(male[0])  # nothing under 30 s counts on its own (Karchi 28. 11.): it joins the row's main source
        inde = [y for y in out if y[0] != "bez"]
        ciel = kam[male[0]] = max(inde, key=out.get) if inde else ("bez", "kratšie ako 30 s")
        out[ciel] = out.get(ciel, 0) + n
    if not useky:
        return out
    us = {}
    for z, r in behy.items():
        while z in kam:
            z = kam[z]
        us.setdefault(z, []).extend(r)
    return out, {z: spoj(r) for z, r in us.items()}


def dlzka(sek):
    """'1 h 5 min 30 s' (only the parts that are not zero; '0 s' for nothing)."""
    h, m, s = sek // 3600, sek // 60 % 60, sek % 60
    return " ".join(f"{n} {j}" for n, j in ((h, "h"), (m, "min"), (s, "s")) if n) or "0 s"


def nazov_okna(t):
    """Short name of a Teams chat or an Outlook folder for the merged Teams / Outlook card."""
    return re.sub(r"^Chat \| ", "", t.split(" – ")[0])


def okna_text(okna):
    """'8:17-8:30, 8:31-8:40 Ján, 9:00-9:05 Pošta': a chat's name once after its run of times."""
    return ", ".join(" ".join([", ".join(x[0] or f"{hms(x[2])}-{hms(x[3])}" for x in g), m]).strip() for m, g in
                     ((m, list(g)) for m, g in itertools.groupby(okna, key=lambda x: x[1])))


# durations are Excel times, so his edits recount the sums by themselves (Karchi 29. 11.): "45 s", "5 min 30 s", "2 h 9 min 0 s"
FORMAT = '[<0.000694][s]" s";[<0.041666][m]" min "s" s";[h]" h "m" min "s" s"'
VYMAZANE = DATA / "vymazane.json"  # {"YYYY-MM": [keys of rows he deleted in the file for ekonomika]}


def kluc(z, d, popis=""):
    """A day row of "Podľa vlákien" as it is remembered when he deletes it: source and date (a row without date:
    its description, so another row without date is not deleted with it)."""
    return "|".join(map(kpopis, z)) + "|" + (d.isoformat() if d else "-" + kpopis(popis))


def kpopis(t):
    """Text inside a key, escaped without loss: no | (it would read as another row's length) and no line break
    (keys of a cell are joined by one); two different texts never give the same key."""
    return str(t).replace("\\", "\\\\").replace("|", "\\p").replace("\n", "\\n")


def cas_bunka(c, sek):
    c.value, c.number_format = sek / 86400, FORMAT


def vymazane(mesiac, cesta, cist=True):
    """The keys of rows he deleted (or whose time he cleared) in the file for ekonomika: they stay out of it, also
    when it is made again (Karchi 29. 11.). The file lists every key it was made with in its hidden sheet "kľúče",
    so a copy he saves later than a newer export still says only what he deleted. Returns (keys, the file's mtime)."""
    zm = set((json.loads(VYMAZANE.read_text()) if VYMAZANE.exists() else {}).get(f"{mesiac:%Y-%m}", []))
    if not cesta.exists():
        return zm, None
    mtime = cesta.stat().st_mtime_ns
    if not cist:
        return zm, mtime
    wb = openpyxl.load_workbook(cesta)
    if "kľúče" not in wb.sheetnames:  # made before deletions were kept
        return zm, mtime
    ostali = {}  # key -> its row's time columns that still hold a time
    for n, (cc, kc) in STLPCE.items():
        if n in wb.sheetnames:
            ws = wb[n]
            for r in range(1, ws.max_row + 1):
                for k in str(ws.cell(r, kc).value or "").split("\n"):
                    if k:
                        ostali.setdefault(k, set()).update(c for c in cc if ws.cell(r, c).value not in (None, ""))
    for k, stlpce in ((*r, None)[:2] for r in wb["kľúče"].iter_rows(values_only=True)):  # 29. 11.: no columns yet
        if not k or ("Podľa riadkov" if str(k).startswith("riadok|") else "Podľa vlákien") not in wb.sheetnames:
            continue  # a sheet he removed whole is not read as all of it deleted
        treba = {int(c) for c in str(stlpce or "").split(",") if c}
        # any time he cleared deletes the row (a file from 29. 11. has no columns listed: all of them)
        if not ostali.get(str(k)) or not treba <= ostali[str(k)]:
            zm.add(str(k))
    return zm, mtime


def priprav_vymazane(mesiac, zm):
    """The list with the month's keys zm, written whole to a temp file that os.replace puts in place (a full disk
    leaves the old list); None when nothing changes."""
    vsetko = json.loads(VYMAZANE.read_text()) if VYMAZANE.exists() else {}
    if sorted(zm) == vsetko.get(f"{mesiac:%Y-%m}", []):
        return None
    vsetko[f"{mesiac:%Y-%m}"] = sorted(zm)
    DATA.mkdir(parents=True, exist_ok=True)
    tmp = VYMAZANE.with_name(f".{VYMAZANE.name}.tmp")
    try:
        tmp.write_text(json.dumps(vsetko, ensure_ascii=False, indent=1) + "\n")
    except BaseException:
        tmp.unlink(missing_ok=True)
        raise
    return tmp


def uloz_vymazane(mesiac, zm):
    if tmp := priprav_vymazane(mesiac, zm):
        os.replace(tmp, VYMAZANE)


STLPCE = {"Podľa vlákien": ((6,), 9), "Podľa riadkov": ((2, 3), 7)}  # sheet: (its time columns, its hidden key column)


def podla_vlakien(ws, nazov, riadky, cache, zaciatky, podiely, useky, vymaz=(), obnov=False):
    """The sheet he reads first (Karchi 28. 11.): each thread on the left as T3 shows it (all Teams chats one card,
    all Outlook one card), then the days, from when to when its time is, when he wrote and what he had open. First
    what is not counted (no podklad, his row without time or description), then his own rows, then the rest.
    Returns the keys of its day rows."""
    bloky = {}  # source -> {date: {"sek", "od_do", "spravy", "okna", "riadky"}}
    stroj = {}
    for (d, iv, popis, cas, sek, svoj), pod, us in zip(riadky, podiely, useky):
        p = cache.get(d) or {}
        for x in p.get("spravy", []):
            stroj.setdefault((x["projekt"], x["vlakno"]), T3_MENO.get(x.get("stroj"), x.get("stroj") or ""))
        zac, kon = zaciatky.get(d, ((), ()))
        za = vdaka_po(iv, sek, p, zac, kon) if p and iv and svoj else None
        nula = {z for x in (p.get("spravy", []) if p and iv and svoj else [])
                if v_riadku(datetime.fromisoformat(x["t"]), iv, zac, kon)
                and kluc(z := ("t3", x["projekt"], x["vlakno"]), d, popis) not in vymaz} - set(pod)
        for z, n in [*pod.items(), *((z, 0) for z in sorted(nula))]:  # a thread he wrote in whose time went elsewhere: 0 s
            den = bloky.setdefault(z, {}).setdefault(d, {"sek": 0, "od_do": [], "spravy": [], "okna": [], "riadky": [], "kluce": set()})
            den["kluce"].add(kluc(z, d, popis))
            den["sek"] += n
            den["od_do"] += us.get(z, []) if iv else [cas or "bez času"]
            if (popis or "(bez popisu)") not in den["riadky"]:
                den["riadky"].append(popis or "(bez popisu)")
            if not p or not iv:
                continue
            a, b = iv
            if z[0] == "t3":
                den["spravy"] = list(dict.fromkeys(den["spravy"] + [  # one minute once
                    hm(t) for x in p["spravy"] if (x["projekt"], x["vlakno"]) == z[1:]
                    and (v_riadku(t := datetime.fromisoformat(x["t"]), iv, zac, kon) or x is za)]))
            for s_, e_, k, t in p["okna"]:
                zz = zdroj_okna(k, t, {(x["projekt"], x["vlakno"]) for x in p["spravy"]})
                s, e = max(datetime.fromisoformat(s_), a), min(datetime.fromisoformat(e_), b)
                if zz == z and e > s:
                    meno = nazov_okna(ocisti(t)) if not z[2] else ""
                    o = den["okna"]
                    if o and o[-1][1] == meno and len(o[-1]) == 4 and (s - o[-1][3]).total_seconds() < 60:
                        o[-1] = (o[-1][0], meno, o[-1][2], max(o[-1][3], e))  # nearly touching: one span, as in Podľa riadkov
                    else:
                        o.append(("", meno, s, e))
    nezname = [z[2] for z in bloky if z[0] == "t3" and not stroj.get(z[1:])]
    if nezname:
        najdene = stroje_vlakien(nezname, obnov)
        stroj.update({z[1:]: T3_MENO.get(najdene[z[2]], najdene[z[2]]) for z in bloky if z[0] == "t3" and not stroj.get(z[1:])})
    maly, titulok = InlineFont(rFont="Calibri", sz=9, color="9A9AA0"), InlineFont(rFont="Calibri", b=True, color="FFFFFF")
    karta, moje, jeho, sive = (PatternFill("solid", fgColor=c) for c in ("1E1E22", "DDEBF7", "FCE4D6", "E7E6E6"))
    ws.append([f"{nazov}: čas podľa vlákien a okien"])
    ws[1][0].font = Font(bold=True)
    ws.append(["nezarátané: bez podkladu alebo bez vysvetlenia"])
    ws.append(["zapísal si sám"])
    ws.append(["započítal výkaz zo správ a okien"])
    ws["A2"].fill, ws["A3"].fill, ws["A4"].fill = sive, jeho, moje
    ws.append(["Čas je podiel z riadku výkazu v časoch Od – do: sekundy, keď bolo okno otvorené, inak čas pred správou, "
               "ku ktorej smeroval. Nič kratšie ako 30 s sa nezaráta (pridá sa k hlavnej veci riadku). Odpočet tvojich "
               "osobných vlákien a zaokrúhlenie riadku na pol minúty sa delí pomerne, preto sa Čas nemusí rovnať Od – do. "
               "Vymazaný riadok sa hneď odráta zo súčtov tohto hárku; výkaz ho už nezaráta ani v ďalších verziách a "
               "hárok Podľa riadkov s ním zosúladí pri ďalšom vyrobení (pred odoslaním vždy)."])
    ws.append(["Vlákno", "Dátum", "Od – do", "Písal správy", "Mal otvorené", "Čas", "Riadok vo výkaze"])
    for c in ws[ws.max_row]:
        c.font = Font(bold=True)
    prvy_den = ws.max_row + 1
    kluce = []

    def prve(z):
        return min((d or date.min) for d in bloky[z])
    for z in sorted(bloky, key=lambda z: (z[0] != "bez", z != KAROL, prve(z), z)):
        if z == KAROL:
            hore, titul, dole, farba = "Karol", "Zapísal si sám (tvoje hodiny)", "", jeho
        elif z[0] == "t3":
            hore, titul, dole, farba = z[1] or "No project", z[2], stroj.get(z[1:], ""), moje
        elif z[0] == "okno":
            hore, titul, dole, farba = DRUHY.get(z[1], z[1]), z[2] or {"teams": "Všetky chaty a kalendár", "outlook": "Všetka pošta"}.get(z[1], ""), "karchi", moje
        else:
            hore, titul, dole, farba = "Nezarátané", z[1], "", sive
        prvy = ws.max_row + 1
        for d in sorted(bloky[z], key=lambda d: d or date.min):
            x = bloky[z][d]
            od_do = [u for u in x["od_do"] if isinstance(u, str)] + [
                f"{hms(s)}-{hms(e)}" for s, e in spoj(u for u in x["od_do"] if not isinstance(u, str))]
            ws.append([None, f"{d.day}.{d.month}.{d.year}" if d else "bez dátumu", ", ".join(od_do) or None,
                       ", ".join(x["spravy"]) or None, okna_text(x["okna"]) or None, None, "\n".join(x["riadky"]),
                       "nezarátané" if z[0] == "bez" else "zarátané", "\n".join(sorted(x["kluce"]))])
            cas_bunka(ws.cell(ws.max_row, 6), x["sek"])
            kluce += [(k, "6") for k in sorted(x["kluce"])]
        ws.append([None, "Spolu", None, None, None, f"=SUM(F{prvy}:F{ws.max_row})"])
        ws.cell(ws.max_row, 6).number_format = FORMAT
        for c in ws[ws.max_row]:
            c.font = Font(bold=True)
        for row in ws.iter_rows(min_row=prvy, max_row=ws.max_row, min_col=2, max_col=7):
            for c in row:
                c.fill = farba
                c.alignment = Alignment(wrap_text=True, vertical="top")
        ws.merge_cells(start_row=prvy, end_row=ws.max_row, start_column=1, end_column=1)
        k = ws.cell(prvy, 1)
        k.value = CellRichText(TextBlock(maly, f"▢ {hore}\n"), TextBlock(titulok if farba == moje else InlineFont(rFont="Calibri", b=True), titul),
                               *([TextBlock(maly, f"\n▢ {dole}")] if dole else []))
        k.fill = karta if farba == moje else farba
        k.alignment = Alignment(wrap_text=True, vertical="top")
        # explicit heights: a wrapped cell or a card taller than its rows would be cut off
        vysky = [15 * max([1] + [sum(-(-len(l) // w) or 1 for l in str(ws.cell(i, col).value or "").split("\n"))
                                 for col, w in ((3, 22), (4, 22), (5, 28), (7, 40))]) for i in range(prvy, ws.max_row + 1)]
        karta_v = 12 + 15 * -(-len(titul) // 34) + (12 if dole else 0)
        vysky[0] += max(0, karta_v - sum(vysky))
        for i, v in enumerate(vysky):
            ws.row_dimensions[prvy + i].height = v
    posl = ws.max_row
    ws.append([])
    ws.append(["Nezarátané", None, None, None, None, f'=SUMIF(H{prvy_den}:H{posl},"nezarátané",F{prvy_den}:F{posl})'])
    ws.append(["Spolu (zarátané)", None, None, None, None, f'=SUMIF(H{prvy_den}:H{posl},"zarátané",F{prvy_den}:F{posl})'])
    for r in (ws.max_row - 1, ws.max_row):
        ws.cell(r, 6).number_format = FORMAT
    ws[ws.max_row][0].font = ws[ws.max_row][5].font = Font(bold=True)
    for col, w in zip("ABCDEFG", (36, 11, 24, 22, 34, 20, 50)):  # F: a bold "100 h 59 min 59 s" fits
        ws.column_dimensions[col].width = w
    ws.column_dimensions["H"].hidden = ws.column_dimensions["I"].hidden = True
    return kluce


def export(mesiac, obnov=False, vratit=False):
    """The file that goes to ekonomika, made from the month's file (which stays his working copy): by thread and
    by row, what every time was counted from; what has no podklad or explanation is first and not counted, what he
    deleted in it stays out. Returns [its path]. obnov: ask the machines that were asleep before again (for the
    file that goes out); vratit: count everything he deleted again (vykaz vymazane … vrat); kept only once the file is made."""
    f = subor(mesiac)
    zdroj = f.stat().st_mtime_ns  # the file carries it: an edit made while this runs leaves it older, so auto() redoes it
    ws = openpyxl.load_workbook(f).active
    riadky = []  # (date or None, interval or None, popis, cas, seconds, vykaz wrote it and he left it as it was)
    zvysne = {}
    for r in range(1, ws.max_row + 1):
        a, b, c, dd = (ws.cell(r, i).value for i in (1, 2, 3, 4))
        if str(dd or "").strip() == "spolu":
            break
        if not sekundy_bunky(c):
            continue
        m = CAS.match(str(b or ""))
        d = date(int(m[3]), int(m[2]), int(m[1])) if m else None
        riadky.append((d, interval(b, d) if d else None, str(a or "").strip(), str(b or "").strip(), sekundy_bunky(c),
                       od_vykazu(d, str(b or ""), str(a or ""), c,  # the cells as they are, as odober_svoje reads them
                                 any(ws.cell(r, i).value is not None for i in (4, 5, 6)), zvysne)))
    riadky.sort(key=lambda x: (x[0] or date.min, x[1][0] if x[1] else datetime.min.replace(tzinfo=TZ)))
    typ = zarad({f"{x[3]} {x[2]}": x[2] for x in riadky})
    nazov = f"Karol Ľupták – {NAZVY[mesiac.month]} {mesiac.year}"
    cesta = PLAT / f"{nazov}.xlsx"
    vymaz, precitany = vymazane(mesiac, cesta, cist=not vratit)
    if vratit:
        vymaz = set()
    cache = {}
    for d in {x[0] for x in riadky if x[0]}:
        try:
            cache[d] = podklad_dna(d, obnov)
        except SystemExit:  # Haiku down: the day's rows are not counted until it answers
            cache[d] = None
    zaciatky = {d: ({x[1][0] for x in riadky if x[0] == d and x[1]}, {x[1][1] for x in riadky if x[0] == d and x[1]})
                for d in {x[0] for x in riadky}}
    podiely, useky, vyn, ostali, kr_ = [], [], [], [], []  # per row {source: seconds} (("bez", why) not counted),
    # {source: from-to spans}, its sources he deleted, its key in "Podľa riadkov"
    pouzite = set()
    for x in riadky:
        d, iv, popis, cas, sek, svoj = x
        zaklad = f"riadok|{kpopis(cas)}|{kpopis(popis)}|{sek}" + ("" if svoj else "r")  # r: his own row
        kr, n = zaklad, 1
        while kr in pouzite:  # the same row twice (time, text, length, whose): each its own key, which one does not matter
            n += 1
            kr = f"{zaklad}#{n}"
        pouzite.add(kr)
        if kr in vymaz:
            continue
        if not svoj:
            z = KAROL if iv and popis else ("bez", "tvoj riadok bez času alebo popisu")
            pod, us = {z: sek}, {z: [list(iv)] if iv else []}
        else:
            pod, us = rozdel(iv, sek, cache.get(d), *zaciatky.get(d, ((), ())), useky=True)
        if {z: n for z, n in pod.items() if kluc(z, d, popis) not in vymaz}:  # everything of it deleted: the row is out
            ostali.append(x)
            kr_.append(kr)
            podiely.append({z: n for z, n in pod.items() if kluc(z, d, popis) not in vymaz})
            useky.append(us)
            vyn.append({z for z in pod if kluc(z, d, popis) in vymaz})
    riadky = ostali

    wb = openpyxl.Workbook()
    kluce = podla_vlakien(wb.active, nazov, riadky, cache, zaciatky, podiely, useky, vymaz, obnov)
    wb.active.title = "Podľa vlákien"
    ws2 = wb.create_sheet("Podľa riadkov")
    ws2.append([f"{nazov}: na základe čoho je čas"])
    ws2.append(["Čas zo správ agentom vo firemných vláknach T3 (čítanie odpovede, rozmýšľanie a písanie) a z času, keď "
                "bolo na počítači otvorené firemné okno; vlastná práca uprostred je odrátaná. Najprv riadky, ktoré sa "
                "nezarátali (bez podkladu alebo bez vysvetlenia). Vymazaný riadok sa hneď odráta zo súčtov tohto hárku; "
                "hárok Podľa vlákien sa s ním zosúladí pri ďalšom vyrobení (pred odoslaním vždy)."])
    ws2.append([])
    ws2.append(["Kedy", "Čas", "Nezarátané", "Typ práce", "Čo", "Na základe čoho"])
    for c in ws2[1] + ws2[4]:
        c.font = Font(bold=True)
    sive = PatternFill("solid", fgColor="E7E6E6")
    poradie = sorted(range(len(riadky)), key=lambda i: any(z[0] != "bez" for z in podiely[i]))  # stable: not counted first
    for i in poradie:
        d, iv, popis, cas, sek, svoj = riadky[i]
        nezar = sum(n for z, n in podiely[i].items() if z[0] == "bez")
        zar = sum(podiely[i].values()) - nezar
        dovod = preco(iv, cache.get(d), svoj, *zaciatky.get(d, ((), ())), sek, vyn[i])
        if nezar:  # the whole row: only why; part of it: what it was counted from, and why the rest is not
            dovod = [d_ for d_ in dovod if zar] + [
                f"nezarátané {dlzka(nezar)}: " + ", ".join(z[1] for z in podiely[i] if z[0] == "bez")]
        ws2.append([cas or "bez času", None, None, typ[f"{cas} {popis}"], popis, "\n".join(dovod), kr_[i]])
        for col, n in ((2, zar), (3, nezar)):  # empty when none: clearing the other one is a deletion
            if n:
                cas_bunka(ws2.cell(ws2.max_row, col), n)
        kluce.append((kr_[i], ",".join(str(c) for c, n in ((2, zar), (3, nezar)) if n)))
        if not zar:
            for c in ws2[ws2.max_row][:6]:
                c.fill = sive
    posl = ws2.max_row
    ws2.append([])
    ws2.append(["Nezarátané", f"=SUM(C5:C{posl})"])
    ws2.append(["Spolu (zarátané)", f"=SUM(B5:B{posl})"])
    for r in (ws2.max_row - 1, ws2.max_row):
        ws2.cell(r, 2).number_format = FORMAT
    ws2[ws2.max_row][0].font = ws2[ws2.max_row][1].font = Font(bold=True)
    for col, w in zip("ABCDEF", (26, 20, 20, 20, 50, 90)):
        ws2.column_dimensions[col].width = w
    ws2.column_dimensions["G"].hidden = True
    for row in ws2.iter_rows(min_row=5):
        for c in row:
            c.alignment = Alignment(wrap_text=True, vertical="top")
    ws3 = wb.create_sheet("kľúče")  # what this file was made with, for the next export (vymazane)
    ws3.sheet_state = "hidden"
    for k, stlpce in kluce:  # the key, and which of its row's time cells were filled
        ws3.append([k, stlpce])
    # both files are written whole first, then only renamed: a failure before leaves his file and the list as they were
    tmp, jtmp = cesta.with_name(f".{cesta.name}.tmp"), None
    try:
        wb.save(tmp)
        os.utime(tmp, ns=(zdroj, zdroj))
        jtmp = priprav_vymazane(mesiac, vymaz)
        if (cesta.stat().st_mtime_ns if cesta.exists() else None) != precitany:
            raise RuntimeError(f"{cesta.name} sa menil počas prípravy")  # saved meanwhile: his deletions are read next time
        # the list first: its keys are rows already gone from his file; for vrat the file first, so a failure
        # leaves the deletions in force and vrat is run again
        for a, b in [(tmp, cesta), (jtmp, VYMAZANE)][::1 if vratit else -1]:
            if a:
                os.replace(a, b)
    finally:
        tmp.unlink(missing_ok=True)
        if jtmp:
            jtmp.unlink(missing_ok=True)
    return [cesta]


def vymazane_vypis(mesiac, vratit=False):
    """What he deleted in the file for ekonomika; vratit: count it all again (the file is made again)."""
    zm = sorted(vymazane(mesiac, PLAT / f"Karol Ľupták – {NAZVY[mesiac.month]} {mesiac.year}.xlsx")[0])
    if vratit:
        print(*export(mesiac, vratit=True), sep="\n")
        print(f"vrátené ({len(zm)}):", *zm, sep="\n  ")
    else:
        print(f"vymazané ({len(zm)}):", *zm, sep="\n  ")


# --- the sheet --------------------------------------------------------------

def otvoreny(f):
    return any((f.parent / n).exists() for n in (f".~lock.{f.name}#", f"~${f.name}"))


def nacitaj(f):
    if f.exists():
        return openpyxl.load_workbook(f)
    # a new month: the same plain layout as november.xlsx
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.column_dimensions["A"].width, ws.column_dimensions["B"].width = 95, 22
    return wb


def zapis_riadky(f, wb, nove):
    """Insert rows in date order before the "spolu" row and recount spolu."""
    ws = wb.active
    spolu = next((r[0].row for r in ws.iter_rows(min_col=4, max_col=4) if str(r[0].value or "").strip() == "spolu"), None)
    koniec = (spolu or ws.max_row + 1) - 1
    navyse = [ws.cell(spolu, c).value for c in (5, 6)] if spolu else [None, None]  # his notes next to spolu
    riadky = []
    for r in range(1, koniec + 1):
        vals = [ws.cell(r, c).value for c in range(1, 7)]
        if any(v is not None for v in vals):
            riadky.append(vals)
    kluc, out = None, []
    for v in riadky:  # rows without a date stay right after the row they followed
        m = re.match(r"\s*(\d+)\.(\d+)\.(\d{4})\s+(\d+):(\d+)", str(v[1] or ""))
        k = (date(int(m[3]), int(m[2]), int(m[1])), int(m[4]), int(m[5])) if m else kluc or (date.min, 0, 0)
        kluc = k
        out.append((k, len(out), v))
    for n in nove:
        m = re.match(r"(\d+)\.(\d+)\.(\d{4})\s+(\d+):(\d+)", n["cas"])
        k = (date(int(m[3]), int(m[2]), int(m[1])), int(m[4]), int(m[5]))
        out.append((k, len(out), [n["popis"], n["cas"], trvanie(n["sek"]), None, None, None]))
    out.sort(key=lambda x: (x[0], x[1]))
    for r in range(1, max(ws.max_row, len(out) + 2) + 1):
        for c in range(1, 7):
            ws.cell(r, c).value = None
    for i, (_, _, v) in enumerate(out, 1):
        for c, x in enumerate(v, 1):
            ws.cell(i, c).value = x
    # spolu keeps its old place when the rows still fit above it (row 9 in his files)
    rs = max(spolu or 0, len(out) + 1)
    celkom = sum(sekundy_bunky(v[2]) for _, _, v in out)
    ws.cell(rs, 3).value, ws.cell(rs, 4).value = trvanie(celkom), "spolu"
    ws.cell(rs, 5).value, ws.cell(rs, 6).value = navyse
    tmp = f.with_name(f".{f.name}.tmp")
    wb.save(tmp)
    os.replace(tmp, f)
    return celkom


def zaloha(f):
    if not f.exists():
        return None
    ZALOHY.mkdir(parents=True, exist_ok=True)
    z = ZALOHY / f"{f.stem}-{datetime.now():%Y%m%d-%H%M%S-%f}.xlsx"
    shutil.copy2(f, z)
    return z


def notify(text):
    # like dochadzka: straight to the notification daemon, notify-send breaks under T3's LD_LIBRARY_PATH
    try:
        subprocess.run(["gdbus", "call", "--session", "--dest", "org.freedesktop.Notifications", "--object-path",
                        "/org/freedesktop/Notifications", "--method", "org.freedesktop.Notifications.Notify",
                        "Výkaz", "0", "", "Výkaz eSYST", text, "[]", "{}", "0"], check=False, capture_output=True)
    except OSError:
        pass
    print(text)


def novy_den(v):
    """Not written yet (vrat may leave only the rows he deleted)."""
    return v is None or (isinstance(v, dict) and "riadky" not in v)


def spolu_sedi(ws):
    """The "spolu" row holds the sum of the rows above it (or there is none yet)."""
    rs = next((r for r in range(1, ws.max_row + 1) if str(ws.cell(r, 4).value or "").strip() == "spolu"), None)
    if rs is None:
        return True
    return sekundy_bunky(ws.cell(rs, 3).value) == sum(sekundy_bunky(ws.cell(r, 3).value) for r in range(1, rs))


def svoje_riadky(d):
    v = stav().get("dni", {}).get(str(d))
    return list(v.get("riadky", []) if isinstance(v, dict) else v or [])


def odober_svoje(ws, d):
    """Clear the rows vykaz wrote for day d exactly as it wrote them (text, time, duration, no note in D-F);
    a row he wrote or touched in any way stays. Returns the keys cleared."""
    svoje, prec = Counter(svoje_riadky(d)), []
    v = stav().get("dni", {}).get(str(d))
    zapisane = v.get("trvania", {}) if isinstance(v, dict) else {}
    for r in range(1, ws.max_row + 1):
        a, b, c = (ws.cell(r, i).value for i in (1, 2, 3))
        iv = interval(b, d) if CAS.fullmatch(str(b or "").strip()) else None
        if not (a and iv and svoje[f"{b} {a}"] > 0) or any(ws.cell(r, i).value is not None for i in (4, 5, 6)):
            continue
        # the duration it wrote: stored since it subtracts his own threads, else the whole time from B
        cakane = zapisane.get(f"{b} {a}") or trvanie(int((iv[1] - iv[0]).total_seconds()))
        if str(c or "").strip() != cakane:
            continue  # he corrected the duration
        for i in range(1, 7):
            ws.cell(r, i).value = None
        svoje[f"{b} {a}"] -= 1  # his copy of a row it wrote once stays
        prec.append(f"{b} {a}")
    return prec


def zapis_den(d, sucho=False, aj_bez=False, znova=False):
    f = subor(d)
    if otvoreny(f) and not sucho:
        print(f"{f.name} je otvorený, {d} zapíšem nabudúce")
        return None
    pred = f.stat().st_mtime_ns if f.exists() else None
    wb = nacitaj(f)
    # rows it wrote that are gone from the sheet he deleted: that time is not his work, never propose it again
    # (a row whose time is still there is his edit, not a deletion)
    casy = {str(wb.active.cell(r, 2).value).strip() for r in range(1, wb.active.max_row + 1)}
    stary = stav().get("dni", {}).get(str(d))
    zmazane = list(stary.get("zmazane", [])) if isinstance(stary, dict) else []
    zmazane += [c for c in (" ".join(k.split(" ", 2)[:2]) for k in svoje_riadky(d)) if c not in casy]
    spolu_ok = spolu_sedi(wb.active)
    zmazane = sorted(set(zmazane))
    prec = odober_svoje(wb.active, d) if znova or sucho else []  # ukaz shows what znova would write
    nove, chyby, n = navrh(d, wb.active, zmazane)
    if sucho:
        for r in nove:
            print(f"{r['cas']:30} {trvanie(r['sek']):11} {r['popis']}")
        print(f"({n} sedení, {len(nove)} firemných{'; nedostupné: ' + ', '.join(chyby) if chyby else ''})")
        return nove
    if "asus" in chyby or "x270" in chyby or (chyby and not aj_bez):
        # a sleeping machine would lose its part of the day: try again next run
        print(f"{d}: nedostupné {', '.join(chyby)}, skúsim nabudúce")
        return None
    if otvoreny(f) or (f.stat().st_mtime_ns if f.exists() else None) != pred:
        # he opened or saved the file while the model was writing: never write over his edit
        print(f"{f.name} sa medzitým otvoril alebo zmenil, {d} zapíšem nabudúce")
        return None
    s = stav()
    kluce = [r["cas"] + " " + r["popis"] for r in nove]
    trvania = {k: trvanie(r["sek"]) for k, r in zip(kluce, nove)}
    z = None
    stare_t = stary.get("trvania", {}) if isinstance(stary, dict) else {}
    bolo = {}  # the durations of the rows it just cleared, as it wrote them
    for k in prec:
        iv = interval(k, d)
        bolo[k] = stare_t.get(k) or trvanie(int((iv[1] - iv[0]).total_seconds()))
    if sorted(kluce) == sorted(prec) and all(bolo[k] == t for k, t in trvania.items()) and spolu_ok:
        nove = []  # znova came to the same rows and durations: the file stays as it is
    elif nove or prec or not spolu_ok:
        z = zaloha(f)
        celkom = zapis_riadky(f, wb, nove)
        print(f"{d}: {'-' + str(len(prec)) + ' starých, ' if prec else ''}+{len(nove)} riadkov, "
              f"spolu {trvanie(celkom)} (záloha {z})")
    if znova or novy_den(stary):
        # its rows now are what it just wrote; a row it could not replace because he changed it is his
        dni = {"riadky": kluce, "pravidla": PRAVIDLA, "trvania": trvania}
    else:
        # zapis adds to a day: the older rows stay its own and keep the rules they were counted by
        dni = {"riadky": svoje_riadky(d) + kluce,
               "pravidla": stary.get("pravidla", 1) if isinstance(stary, dict) else 1,
               "trvania": {**(stary.get("trvania", {}) if isinstance(stary, dict) else {}), **trvania}}
    dni["zaloha"] = z.name if z else (stary.get("zaloha") if isinstance(stary, dict) else None)
    if z and not novy_den(stary):
        dni["pred"] = stary if isinstance(stary, dict) else {"riadky": stary}  # for vrat
    elif not z and isinstance(stary, dict) and "pred" in stary:
        dni["pred"] = stary["pred"]  # nothing written: the last write's undo stays
    if zmazane:
        dni["zmazane"] = zmazane
    s.setdefault("dni", {})[str(d)] = dni
    uloz_stav(s)
    return nove


def cas_overeny():
    """System clock is NTP-synchronized and not reset to a pre-START BIOS date (dead CMOS battery guard)."""
    try:
        r = subprocess.run(["timedatectl", "show", "-p", "NTPSynchronized", "--value"],
                           capture_output=True, text=True, timeout=5)
        if r.returncode == 0 and r.stdout.strip() != "yes":
            return False
    except (OSError, subprocess.TimeoutExpired):
        pass
    return datetime.now(TZ).date() >= START


def auto():
    if not cas_overeny():
        print("Čas nie je synchronizovaný (NTP) alebo je neplatný, výkaz nič nezapisuje.")
        return
    if datetime.now(TZ).hour not in ZOBUDENY:
        return
    hotove = stav().get("dni", {})
    odoslane = json.loads(ODOSLANE.read_text()) if ODOSLANE.exists() else {}
    d, today = START, datetime.now(TZ).date()
    pridane = 0
    while d < today and datetime.now(TZ).hour in ZOBUDENY:
        v = hotove.get(str(d))
        stare = not novy_den(v) and f"{d:%Y-%m}" not in odoslane and (not isinstance(v, dict) or v.get("pravidla", 1) != PRAVIDLA)
        if novy_den(v) or stare:
            # after two days dell or e540 asleep is left out, so the day gets written; without asus
            # (most of his threads) or the network nothing is written and the next run tries again
            # counting a written day again waits for every machine, so no machine's rows get lost
            r = zapis_den(d, aj_bez=not stare and d < today - timedelta(days=2), znova=stare)
            if r is None and stare:
                d += timedelta(days=1)
                continue  # an older day that cannot be counted again now does not hold up the new ones
            if r is None:
                break
            pridane += len(r)
        d += timedelta(days=1)
    if pridane:  # no notification (Karchi 28. 11.: only what he has to act on)
        print(f"Výkaz: pridal som {pridane} riadkov do {subor(today - timedelta(days=1)).name}")
    # the files for ekonomika follow the month's file: made again whenever it is newer (a write, rows taken out,
    # his own edit, or an export that failed last time)
    m = START
    while m <= today:
        f, nazov = subor(m), f"Karol Ľupták – {NAZVY[m.month]} {m.year}"
        oba = [PLAT / f"{nazov}.xlsx"]
        if f.exists() and any(not h.exists() or h.stat().st_mtime_ns < f.stat().st_mtime_ns for h in oba):
            try:
                export(m)
            except (SystemExit, Exception) as e:
                print(f"súbor pre ekonomiku ({MESIACE[m.month]}) sa teraz nedal vyrobiť: {e}")
        m = (m.replace(day=28) + timedelta(days=4)).replace(day=1)


def vrat(mesiac=None):
    """Back to the file before the last write; that write's days count as not written again."""
    f = PLAT / f"{mesiac}.xlsx" if mesiac else subor(datetime.now(TZ).date() - timedelta(days=1))
    z = sorted(p for p in ZALOHY.glob(f"{f.stem}-2*.xlsx"))
    if not z:
        sys.exit(f"žiadna záloha {f.name}")
    src = z[-1]
    ZALOHY.mkdir(parents=True, exist_ok=True)
    shutil.copy2(f, ZALOHY / f"pred-vratenim-{f.stem}-{datetime.now():%Y%m%d-%H%M%S-%f}.xlsx")
    shutil.copy2(src, f)
    s = stav()
    for k, v in list(s.get("dni", {}).items()):
        zal = v.get("zaloha") if isinstance(v, dict) else None
        if not (zal and zal.startswith(f"{f.stem}-2") and zal >= src.name):  # only this month's writes
            continue
        # the day as it was before that write; rows he deleted stay deleted
        pred = dict(v.get("pred") or {})
        zm = sorted(set(pred.get("zmazane", [])) | set(v.get("zmazane", [])))
        if zm:
            pred["zmazane"] = zm
        if pred:
            s["dni"][k] = pred
        else:
            del s["dni"][k]
    src.rename(src.with_name("vratene-" + src.name))  # the next vrat goes one write further back
    uloz_stav(s)
    print(f"{f} <- {src}")


def stav_vypis():
    s = stav().get("dni", {})
    for d, v in sorted(s.items())[-14:]:
        rows = v.get("riadky", []) if isinstance(v, dict) else v
        print(d, f"{len(rows)} riadkov")
        for r in rows:
            print("   ", r)
    print("zálohy:", *[p.name for p in sorted(ZALOHY.glob("*.xlsx"))[-5:]])
    dnes = OKNA / f"{date.today()}.tsv"
    print("okná dnes:", sum(1 for _ in open(dnes)) if dnes.exists() else 0, "zmien")
    subprocess.run(["systemctl", "--user", "--no-pager", "status", "vykaz-okna.service", "vykaz.timer"],
                   check=False)


def posledny_den(d):
    return (d.replace(day=28) + timedelta(days=4)).replace(day=1) - timedelta(days=1)


def poslat(teraz=None):
    """Last day of the month from 20:00: the export file goes to ekonomika (once); a notification only when he has to act.
    A laptop that slept through 20:00 sends it when it wakes, until noon of the 1st."""
    if teraz is None and not cas_overeny():
        print("Čas nie je synchronizovaný (NTP) alebo je neplatný, výkaz nič neposiela.")
        return
    teraz = teraz or datetime.now(TZ)
    d = teraz.date()
    mesiac = d if d == posledny_den(d) else (d - timedelta(days=1) if d.day == 1 and teraz.hour < 12 else None)
    if mesiac is None:
        return
    f = subor(mesiac)
    odoslane = json.loads(ODOSLANE.read_text()) if ODOSLANE.exists() else {}
    kluc = f"{mesiac:%Y-%m}"
    if kluc in odoslane:
        return
    if d == mesiac and teraz.hour < 20:
        return
    nazov = f"Karol Ľupták – {NAZVY[mesiac.month]} {mesiac.year}"
    # the last day (so far), else it would be missing from the file that goes out
    try:
        zapisany = zapis_den(mesiac) is not None
    except (SystemExit, Exception):  # Haiku down, a damaged file
        zapisany = False
    if not zapisany:
        notify(f"Výkaz {MESIACE[mesiac.month]} som neposlal: {mesiac:%-d. %-m.} sa nedal zapísať (otvorený alebo poškodený súbor, alebo "
               f"nedostupný stroj). Zavri {f.name}, zapni počítače a spusti v termináli „vykaz poslat“.")
        sys.exit(1)
    kopie = None
    try:
        kopie = Path(tempfile.mkdtemp())  # what goes out: copies, so a save while Weft uploads them changes nothing
        for _ in range(2):  # saved while they were being made: once more, so what goes out matches his file
            subory = export(mesiac, obnov=True)
            posle = [kopie / x.name for x in subory]
            for x, y in zip(subory, posle):
                shutil.copy2(x, y)
            # export dates its file as the month's file: another date is his save after it (made again, read)
            if not f.exists() or all(y.stat().st_mtime_ns == f.stat().st_mtime_ns for y in posle):
                break
        else:
            raise RuntimeError(f"{f.name} sa menil počas prípravy")
    except (SystemExit, Exception) as e:
        kopie and shutil.rmtree(kopie, ignore_errors=True)
        notify(f"Výkaz {MESIACE[mesiac.month]} som neposlal: súbor pre ekonomiku sa nedal vyrobiť ({str(e)[:120]}). "
               f"Keď to pôjde, spusti v termináli „vykaz poslat“.")
        sys.exit(1)
    if not POSLAT_Z:  # the files are complete now, he sends them himself
        kopie and shutil.rmtree(kopie, ignore_errors=True)
        notify(f"Výkaz {MESIACE[mesiac.month]} som neposlal (posielanie nie je zapnuté): pošli „{nazov}.xlsx“ "
               f"z {PLAT} na {EKONOMIKA}.")
        return
    cmd = [str(WEFT), "mail", "--yes", "--from", str(POSLAT_Z), "--subject", PREDMET]
    for y in posle:
        cmd += ["--file", str(y)]
    cmd.append(EKONOMIKA)
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=300)
    except (OSError, subprocess.TimeoutExpired) as e:
        r = subprocess.CompletedProcess(cmd, 1, "", str(e))
    kopie and shutil.rmtree(kopie, ignore_errors=True)
    if r.returncode:
        notify(f"Výkaz {MESIACE[mesiac.month]} sa nepodarilo poslať: {(r.stderr or r.stdout).strip()[:160] or f'kód {r.returncode}'}. Pošli „{nazov}.xlsx“ z {PLAT} sám na {EKONOMIKA}.")
        sys.exit(1)
    odoslane[kluc] = teraz.isoformat(timespec="minutes")
    ODOSLANE.parent.mkdir(parents=True, exist_ok=True)
    ODOSLANE.write_text(json.dumps(odoslane, indent=1) + "\n")
    print(f"Výkaz {MESIACE[mesiac.month]} odišiel na {EKONOMIKA}.")


if __name__ == "__main__":
    import fcntl
    DATA.mkdir(parents=True, exist_ok=True)
    zamok = open(DATA / ".zamok", "w")
    fcntl.flock(zamok, fcntl.LOCK_EX)  # the other one waits: both write the month's file and the export
    a = sys.argv[1:]
    if not a:
        auto()
    elif a[0] == "ukaz":
        zapis_den(date.fromisoformat(a[1]), sucho=True)
    elif a[0] == "zapis":
        zapis_den(date.fromisoformat(a[1]))
    elif a[0] == "znova":
        zapis_den(date.fromisoformat(a[1]), znova=True)
    elif a[0] == "vrat":
        vrat(*a[1:2])
    elif a[0] == "stav":
        stav_vypis()
    elif a[0] == "poslat":
        poslat()
    elif a[0] == "vymazane":  # vymazane [YYYY-MM] [vrat]: what he deleted in the file for ekonomika; vrat counts it again
        vymazane_vypis(date.fromisoformat(a[1] + "-01") if a[1:] else datetime.now(TZ).date(), a[2:3] == ["vrat"])
    elif a[0] == "export":  # export [YYYY-MM]: the two files for ekonomika, from the month's file
        print(*export(date.fromisoformat(a[1] + "-01") if a[1:] else datetime.now(TZ).date()), sep="\n")
    else:
        sys.exit(__doc__)
