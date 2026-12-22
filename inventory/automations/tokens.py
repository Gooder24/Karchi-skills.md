"""Count AI tokens per day, model and project from this machine's Claude Code and Codex sessions.

Sent over SSH like agent.py, so it needs only the standard library. It reads the session files the tools write
themselves (~/.claude/projects, ~/.codex*/sessions) and keeps only numbers: never a prompt, an answer or a path.
~/.cache/prehlad/tokeny.sqlite remembers how far each file was read, so a run reads only what was added; the first
run reads everything. merge() below runs on the collector and joins the machines.
"""
import datetime as dt
import fcntl
import json
import os
from pathlib import Path
import re
import sqlite3
import time
from zoneinfo import ZoneInfo

HOME = Path.home()
TZ = ZoneInfo('Europe/Bratislava')
KEEP_DAYS, WINDOWS = 35, (7, 30)
NONE = 'bez projektu'

SCHEMA = '''
CREATE TABLE IF NOT EXISTS files (path TEXT PRIMARY KEY, pos INTEGER, state TEXT);
CREATE TABLE IF NOT EXISTS calls (id TEXT PRIMARY KEY, day TEXT, model TEXT, cwd TEXT, session TEXT,
                                  fresh INTEGER, cached INTEGER, output INTEGER) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS calls_day ON calls (day);
'''


def day_of(stamp, _cache={}):
    # The Bratislava day of a UTC ISO timestamp; the offset changes only on whole hours.
    hour = stamp[:13]
    if hour not in _cache:
        _cache[hour] = dt.datetime.fromisoformat(hour + ':00:00+00:00').astimezone(TZ).date().isoformat()
    return _cache[hour]


def whole(value):
    return value if isinstance(value, int) and value > 0 else 0


def claude_call(record, state):
    """One API answer of Claude Code. It is written once per content block, each time with the same id."""
    message = record.get('message')
    if record.get('type') != 'assistant' or not isinstance(message, dict):
        return None
    usage, model = message.get('usage'), message.get('model')
    if not isinstance(usage, dict) or not model or model.startswith('<') or not message.get('id'):
        return None
    return (message['id'], record['timestamp'], model, record.get('cwd') or '', record.get('sessionId') or '',
            whole(usage.get('input_tokens')) + whole(usage.get('cache_creation_input_tokens')),
            whole(usage.get('cache_read_input_tokens')), whole(usage.get('output_tokens')))


def codex_call(record, state):
    """One API answer of Codex. `state` carries what earlier lines of the file said: folder, model, session."""
    kind, payload = record.get('type'), record.get('payload')
    if not isinstance(payload, dict):
        return None
    if kind == 'session_meta':
        state.setdefault('session', payload.get('id'))
        state['cwd'] = payload.get('cwd') or ''
    elif kind == 'turn_context':
        state['model'] = payload.get('model') or state.get('model')
        state['cwd'] = payload.get('cwd') or state.get('cwd')
    elif kind == 'token_usage_record':
        state['records'] = True
        return codex_row(payload.get('response_id'), record, payload.get('usage'), state)
    elif payload.get('type') == 'token_count' and not state.get('records'):
        # Older Codex wrote only this event, and repeats it when just the rate limit changed.
        info = payload.get('info') or {}
        total = (info.get('total_token_usage') or {}).get('total_tokens')
        if total:
            return codex_row(f"{state.get('session')}:{total}", record, info.get('last_token_usage'), state)
    return None


def codex_row(key, record, usage, state):
    if not key or not isinstance(usage, dict):
        return None
    cached = whole(usage.get('cached_input_tokens'))
    return (key, record['timestamp'], state.get('model') or 'neznámy', state.get('cwd') or '', state.get('session') or '',
            max(0, whole(usage.get('input_tokens')) - cached), cached, whole(usage.get('output_tokens')))


def sources(home):
    """Every session file once, with its reader; T3's Codex accounts link to the same sessions folder."""
    seen = set()
    for root, reader, marks in (
            [(home / '.claude/projects', claude_call, (b'"usage"',))] +
            [(p, codex_call, (b'token_usage', b'turn_context', b'session_meta'))
             for base in [home / '.codex', *sorted((home / '.codex-t3code').glob('*'))]
             for p in (base / 'sessions', base / 'archived_sessions')]):
        root = Path(os.path.realpath(root))
        if root in seen or not root.is_dir():
            continue
        seen.add(root)
        for folder, _, names in os.walk(root):
            for name in names:
                if name.endswith('.jsonl'):
                    yield os.path.join(folder, name), reader, marks


def scan(db, home):
    saved = time.time()
    oldest = saved - KEEP_DAYS * 86400
    known = {path: (pos, state) for path, pos, state in db.execute('SELECT path, pos, state FROM files')}
    for path, reader, marks in sources(home):
        try:
            stat = os.stat(path)
        except OSError:
            continue
        pos, state = known.get(path, (0, '{}'))
        if stat.st_mtime < oldest or stat.st_size == pos:
            continue
        if stat.st_size < pos:
            pos, state = 0, '{}'
        state, rows = json.loads(state), []
        with open(path, 'rb') as f:
            f.seek(pos)
            for line in f:
                if not line.endswith(b'\n'):
                    break  # still being written, the next run reads it whole
                pos += len(line)
                if not any(mark in line for mark in marks):
                    continue
                try:
                    call = reader(json.loads(line), state)
                    if call:
                        rows.append((call[0], day_of(call[1]), *call[2:]))
                except (ValueError, KeyError, TypeError, AttributeError):
                    continue
        # A later block of the same answer carries its final output count.
        db.executemany('''INSERT INTO calls VALUES (?,?,?,?,?,?,?,?) ON CONFLICT (id) DO UPDATE SET
                          output = max(output, excluded.output)''', rows)
        db.execute('INSERT OR REPLACE INTO files VALUES (?,?,?)', (path, pos, json.dumps(state)))
        if time.time() - saved > 5:
            db.commit()
            saved = time.time()
    db.execute('DELETE FROM calls WHERE day < ?', (dt.date.fromtimestamp(oldest).isoformat(),))
    db.commit()


def t3_projects(home):
    """Karchi's own project names from T3, longest folder first."""
    path = home / '.t3/userdata/statev2.sqlite'
    if not path.exists():
        return []
    try:
        db = sqlite3.connect(f'file:{path}?mode=ro', uri=True, timeout=5)
        try:
            rows = db.execute('SELECT workspace_root, title FROM projection_projects').fetchall()
        finally:
            db.close()
    except sqlite3.Error:
        return []
    rows = [(root.rstrip('/'), title) for root, title in rows if root and title and title not in ('.', 'No project')]
    return sorted((r for r in rows if r[0] != str(home)), key=lambda r: -len(r[0]))


def project_of(cwd, home, projects):
    home = str(home)
    worktree = re.match(re.escape(home) + r'/\.t3/worktrees/([^/]+)', cwd)
    if worktree:
        name = worktree[1]
        return next((title for root, title in projects if os.path.basename(root) == name), name)
    for root, title in projects:
        if cwd == root or cwd.startswith(root + '/'):
            return title
    if not cwd.startswith(home + '/'):
        return NONE
    parts = [p for p in cwd[len(home) + 1:].split('/') if p]
    while parts and parts[0] in ('projects', 'Work', '.work', 'osobné', 'school'):
        parts = parts[1:]
    if parts[:2] == ['.t3', 'projects']:
        parts = parts[2:]
    return parts[0] if parts and not parts[0].startswith('.') and parts[0] not in ('scratch', 'tmp') else NONE


def summary(db, home, today=None):
    """Sums of the last 30 days, and how many different sessions each window, model and project had."""
    today = today or dt.datetime.now(TZ).date()
    first = (today - dt.timedelta(days=max(WINDOWS) - 1)).isoformat()
    projects = t3_projects(home)
    names, days, sums = {}, {}, {}
    seen = {n: {'all': set(), 'model': {}, 'project': {}} for n in WINDOWS}
    starts = {n: (today - dt.timedelta(days=n - 1)).isoformat() for n in WINDOWS}
    for day, model, cwd, session, fresh, cached, output in db.execute(
            '''SELECT day, model, cwd, session, sum(fresh), sum(cached), sum(output) FROM calls
               WHERE day >= ? AND day <= ? GROUP BY day, model, cwd, session''', (first, today.isoformat())):
        if cwd not in names:
            names[cwd] = project_of(cwd, home, projects)
        row = sums.setdefault((day, model, names[cwd]), [0, 0, 0])
        for i, value in enumerate((fresh, cached, output)):
            row[i] += value
        days.setdefault(day, set()).add(session)
        for n in WINDOWS:
            if day >= starts[n]:
                seen[n]['all'].add(session)
                seen[n]['model'].setdefault(model, set()).add(session)
                seen[n]['project'].setdefault(names[cwd], set()).add(session)
    return {
        'rows': [[*key, *value] for key, value in sorted(sums.items())],
        'sessions': {
            'day': {day: len(s) for day, s in days.items()},
            **{str(n): {'all': len(s['all']), 'model': {k: len(v) for k, v in s['model'].items()},
                        'project': {k: len(v) for k, v in s['project'].items()}} for n, s in seen.items()},
        },
    }


def merge(machines, today=None):
    """{machine: {'at', 'data': summary()}} of every machine → what /stroje draws for each window."""
    today = today or dt.datetime.now(TZ).date()
    dates = [(today - dt.timedelta(days=i)).isoformat() for i in range(max(WINDOWS) - 1, -1, -1)]
    days = {d: {'day': d, 'fresh': 0, 'cached': 0, 'output': 0, 'sessions': 0} for d in dates}
    for m in machines.values():
        for day, _, _, fresh, cached, output in m['data']['rows']:
            if day in days:
                for key, value in (('fresh', fresh), ('cached', cached), ('output', output)):
                    days[day][key] += value
        for day, n in m['data']['sessions']['day'].items():
            if day in days:
                days[day]['sessions'] += n
    windows = {}
    for n in WINDOWS:
        inside = set(dates[-n:])
        by = {'model': {}, 'machine': {}, 'project': {}}
        total = {'fresh': 0, 'cached': 0, 'output': 0, 'sessions': 0}
        for name, m in machines.items():
            seen = m['data']['sessions'].get(str(n), {})
            total['sessions'] += seen.get('all', 0)
            for day, model, project, fresh, cached, output in m['data']['rows']:
                if day not in inside:
                    continue
                total['fresh'] += fresh
                total['cached'] += cached
                total['output'] += output
                for dim, key in (('model', model), ('machine', name), ('project', project)):
                    by[dim].setdefault(key, [0, 0])[0] += fresh + output
            for dim in ('model', 'project'):
                for key, count in seen.get(dim, {}).items():
                    if key in by[dim]:
                        by[dim][key][1] += count
            if name in by['machine']:
                by['machine'][name][1] = seen.get('all', 0)
        windows[str(n)] = {**total, **{dim: top(rows) for dim, rows in by.items()}}
    return {'days': list(days.values()), 'windows': windows,
            'sources': [{'machine': name, 'at': m['at'], 'ok': m.get('ok', True)} for name, m in machines.items()]}


def top(rows, limit=8):
    """The biggest rows as [name, tokens, sessions]; the rest as one row without a session count, which would count
    a session twice when it used two of them."""
    ranked = sorted(([k, *v] for k, v in rows.items() if v[0]), key=lambda r: -r[1])
    if len(ranked) <= limit + 1:
        return ranked
    return ranked[:limit] + [[f'ostatné ({len(ranked) - limit})', sum(r[1] for r in ranked[limit:]), None]]


def collect(home=HOME):
    folder = home / '.cache/prehlad'
    folder.mkdir(parents=True, exist_ok=True)
    with open(folder / 'tokeny.lock', 'w') as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            raise SystemExit('zber tokenov už beží')
        path = folder / 'tokeny.sqlite'
        try:
            return run(path, home)
        except sqlite3.DatabaseError:
            path.unlink(missing_ok=True)
            return run(path, home)


def run(path, home):
    db = sqlite3.connect(path)
    try:
        os.chmod(path, 0o600)
        # A cache that the session files can rebuild: no waiting for the disk after every write.
        db.execute('PRAGMA synchronous = OFF')
        db.executescript(SCHEMA)
        scan(db, home)
        return summary(db, home)
    finally:
        db.close()


if __name__ == '__main__':
    os.nice(19)
    print(json.dumps(collect(), ensure_ascii=False))
