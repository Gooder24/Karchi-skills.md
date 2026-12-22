"""Highest CPU and RAM of each machine in the last 24 hours, kept as one maximum per minute.

In memory, with a copy on disk every five minutes and when the collector stops, so a restart does not forget the day.
"""
import json
from pathlib import Path
import threading
import time

DAY, SAVE_EVERY = 86400, 300


class Peaks:
    def __init__(self, path, now=None):
        self.path, self.lock, self.hosts = Path(path), threading.Lock(), {}
        self.saved = now or time.time()
        try:
            for host, rows in json.loads(self.path.read_text()).items():
                self.hosts[host] = {int(minute): [cpu, mem] for minute, cpu, mem in rows}
        except (OSError, ValueError, TypeError, AttributeError):
            self.hosts = {}

    def add(self, host, cpu, mem, now=None):
        now = now or time.time()
        with self.lock:
            minutes = self.hosts.setdefault(host, {})
            old = minutes.get(int(now // 60), [None, 0])
            minutes[int(now // 60)] = [cpu if old[0] is None else max(old[0], cpu if cpu is not None else 0), max(old[1], mem)]
            for minute in [m for m in minutes if m < (now - DAY) // 60]:
                del minutes[minute]
            due = now - self.saved >= SAVE_EVERY
        if due:
            self.save(now)

    def save(self, now=None):
        with self.lock:
            self.saved = now or time.time()
            text = json.dumps({h: [[m, *v] for m, v in rows.items()] for h, rows in self.hosts.items()})
            self.path.parent.mkdir(parents=True, exist_ok=True)
            temp = self.path.with_suffix('.tmp')
            temp.write_text(text)
            temp.replace(self.path)

    def of(self, host, now=None):
        """CPU in %, RAM in bytes, when each happened and since when the day is measured (epoch seconds)."""
        first = ((now or time.time()) - DAY) // 60
        with self.lock:
            rows = [(m, *v) for m, v in self.hosts.get(host, {}).items() if m >= first]
        if not rows:
            return {}
        # The latest of equal maxima: "87 % o 14:20" should name the last time it was so.
        cpu = max((r for r in rows if r[1] is not None), key=lambda r: (r[1], r[0]), default=None)
        mem = max(rows, key=lambda r: (r[2], r[0]))
        return {'cpu_peak_24h': cpu and cpu[1], 'cpu_peak_at': cpu and cpu[0] * 60,
                'mem_peak_24h': mem[2], 'mem_peak_at': mem[0] * 60, 'peak_since': min(r[0] for r in rows) * 60}
