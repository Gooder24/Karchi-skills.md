"""Heavy jobs that run on this machine right now: tazke, spevnik-audio, OCR, ffmpeg and big builds.

Reads /proc only. A job is the topmost matching process with everything it started. The names are made here from
the tool and the project folder, never from the command line, which can hold a secret.
"""
import os
from pathlib import Path
import re
import time

TICK, PAGE = os.sysconf('SC_CLK_TCK'), os.sysconf('SC_PAGE_SIZE')
TAZKE = re.compile(r'/\.cache/tazke/([^/]+)/([^/]+)')
MACHINES = {'dell-latitude-e5440': 'dell', 'thinkpad-e540': 'e540', 'karchi': 'x270'}
BUILD_SHARE = 15.0  # % of the whole machine; a smaller build is not a heavy job
AUDIO_SHARE = 5.0   # the spevnik-audio service always runs, it works only above this
OCR = {'tesseract': 'OCR', 'ocrmypdf': 'OCR', 'audiveris': 'OCR nôt'}
MEDIA = {'ffmpeg': 'ffmpeg', 'whisper': 'Whisper', 'demucs': 'demucs'}
BUILD = {'cargo': 'cargo', 'rustc': 'cargo', 'make': 'make', 'ninja': 'ninja', 'cc1plus': 'kompilácia C++', 'cc1': 'kompilácia C',
         'tsc': 'tsc', 'tsgo': 'tsc', 'vite': 'vite', 'vitest': 'testy', 'esbuild': 'esbuild', 'gradle': 'gradle', 'gradlew': 'gradle',
         'dockerd-buildkit': 'Docker build', 'buildkitd': 'Docker build', 'docker-buildx': 'Docker build', 'mkosi': 'obraz systému',
         'mkarchiso': 'obraz systému', 'mksquashfs': 'obraz systému', 'dpkg-buildpackage': 'balík deb', 'makepkg': 'balík',
         'libkrun VM': 'sandbox', 'Runner.Worker': 'CI na GitHube', 'llama-quantize': 'model'}
RUNTIMES = {'node', 'bun', 'bun.native', 'python', 'python3', 'java', 'MainThread', 'sh', 'bash'}


def processes(proc=Path('/proc')):
    """pid → what one look at /proc says about each process this user may read."""
    out = {}
    for name in os.listdir(proc):
        if not name.isdigit():
            continue
        try:
            stat = (proc / name / 'stat').read_text()
            args = (proc / name / 'cmdline').read_bytes().split(b'\0')[:4]
        except OSError:
            continue
        head, _, tail = stat.rpartition(')')
        f = tail.split()
        try:
            cwd = os.readlink(proc / name / 'cwd')
        except OSError:
            cwd = ''
        # Time of finished children counts too, so a build of many short compilers adds up.
        out[int(name)] = {'ppid': int(f[1]), 'comm': head.partition('(')[2], 'args': [a.decode(errors='replace') for a in args],
                          'cwd': cwd, 'ticks': sum(int(v) for v in f[11:15]), 'start': int(f[19]), 'rss': int(f[21]) * PAGE}
    return out


def tool(p):
    """The program a process is: its name, or for node, bun or python the script it runs."""
    first = os.path.basename(p['args'][0]) if p['args'] else ''
    names = [p['comm'], first]
    if p['comm'] in RUNTIMES or first in RUNTIMES:
        names += [os.path.basename(a) for a in p['args'][1:3] if not a.startswith('-')]
    for table, group in ((OCR, 'ocr'), (MEDIA, 'media'), (BUILD, 'build')):
        for name in names:
            if name in table:
                return group, table[name]
    return None


def project(cwd):
    name = re.search(r'/\.t3/worktrees/([^/]+)', cwd) or re.search(r'/(?:projects|\.t3/projects|\.work|scratch)/([^/]+)', cwd)
    if name:
        return None if '/.t3/scratch/' in cwd else name[1]
    parts = cwd.split('/')
    return parts[3] if len(parts) > 3 and parts[1] == 'home' and not parts[3].startswith('.') else None


def kind(p):
    """(group, name) of a process that can be the top of a heavy job, or None."""
    remote = TAZKE.search(p['cwd'])
    if remote:
        machine = MACHINES.get(remote[1], 'iný stroj')
        folder = re.sub(r'^_(?:home_[^_]+|root)_', '', remote[2])
        name = re.search(r'worktrees_([^_]+)', folder) or re.search(r'([^_]+)$', folder)
        return 'tazke', f'tazke z {machine}' + (f', {name[1]}' if name and '.t3_scratch' not in folder else '')
    if '/spevnik-audio' in p['cwd'] or any('/spevnik-audio/' in a for a in p['args'][:2]):
        return 'audio', 'spevnik-audio, prepis nahrávky'
    found = tool(p)
    if not found:
        return None
    where = project(p['cwd'])
    return found[0], found[1] + (f', {where}' if where else '')


class Jobs:
    def __init__(self, threads=None):
        self.threads, self.before = threads or os.cpu_count() or 1, {}

    def sample(self, table=None, now=None, uptime=None):
        """Running heavy jobs, the busiest first: name, CPU in % of the machine, RAM in bytes, seconds since the start."""
        table = processes() if table is None else table
        now = time.time() if now is None else now
        uptime = float(Path('/proc/uptime').read_text().split()[0]) if uptime is None else uptime
        kinds = {pid: k for pid, p in table.items() if (k := kind(p))}
        groups = {}
        for pid in table:
            top, at, seen = None, pid, set()
            while at in table and at not in seen:
                seen.add(at)
                if at in kinds:
                    top = at
                at = table[at]['ppid']
            if top is not None:
                groups.setdefault(top, []).append(pid)
        merged, before = {}, {}
        for top, members in groups.items():
            p = table[top]
            key, ticks = (top, p['start']), sum(table[m]['ticks'] for m in members)
            age = max(uptime - p['start'] / TICK, 0)
            old = self.before.get(key)
            before[key] = (now, ticks)
            seconds = now - old[0] if old else age
            cpu = 100 * max(0, ticks - (old[1] if old else 0)) / TICK / seconds / self.threads if seconds > 0.5 else 0.0
            # Several processes of one job without a common parent (make in two shells) are one row.
            row = merged.setdefault(kinds[top], {'cpu': 0.0, 'mem': 0, 'seconds': 0})
            row['cpu'] += cpu
            row['mem'] += sum(table[m]['rss'] for m in members)
            row['seconds'] = max(row['seconds'], int(age))
        self.before = before
        least = {'build': BUILD_SHARE, 'audio': AUDIO_SHARE}
        rows = [{'name': name, 'cpu': round(r['cpu'], 1), 'mem': r['mem'], 'seconds': r['seconds']}
                for (group, name), r in merged.items()
                if r['cpu'] >= least.get(group, 0) and not (r['seconds'] > 600 and r['cpu'] < 0.5)]  # a forgotten idle process
        return sorted(rows, key=lambda r: -r['cpu'])[:6]
