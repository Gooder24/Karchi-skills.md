"""State of CLIProxyAPI on this machine without any of its secrets.

The management key stays in this process. status() returns only the fields built here: a label of each account
instead of its mail, a state word instead of the provider's message, and the limits as numbers.
"""
import datetime as dt
import json
import os
from pathlib import Path
import re
import subprocess
import time
import urllib.error
import urllib.request

ENV = Path.home() / '.config/cliproxy/env'
PROVIDERS = {'claude': 'Claude', 'codex': 'Codex', 'gemini': 'Gemini', 'gemini-cli': 'Gemini', 'antigravity': 'Antigravity'}


def settings(path=ENV):
    out = {}
    try:
        for line in path.read_text().splitlines():
            key, eq, value = line.strip().removeprefix('export ').partition('=')
            if eq and not key.startswith('#'):
                out[key.strip()] = value.strip().strip('"\'')
    except OSError:
        pass
    return out


def epoch(value):
    """Epoch seconds of a header or file value: seconds already, or an ISO timestamp."""
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return int(value)
    if not isinstance(value, str):
        return None
    if value.isdigit():
        return int(value)
    # Go writes nanoseconds, which fromisoformat of Python 3.11 refuses.
    try:
        return int(dt.datetime.fromisoformat(re.sub(r'(\.\d{6})\d+', r'\1', value.replace('Z', '+00:00'))).timestamp())
    except ValueError:
        return None


def number(value):
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def limits(signals, now):
    """Used share of each limit window from the headers the provider sent with its last answer."""
    s = {str(k).lower(): v for k, v in signals.items()} if isinstance(signals, dict) else {}
    found = []
    for name, seconds in (('5h', 5 * 3600), ('7d', 7 * 86400)):
        found.append((seconds, number(s.get(f'anthropic-ratelimit-unified-{name}-utilization')),
                      epoch(s.get(f'anthropic-ratelimit-unified-{name}-reset'))))
    for name in ('primary', 'secondary'):
        used, minutes = number(s.get(f'x-codex-{name}-used-percent')), number(s.get(f'x-codex-{name}-window-minutes'))
        found.append((int((minutes or 0) * 60), None if used is None else used / 100, epoch(s.get(f'x-codex-{name}-reset-at'))))
    # After its reset the last header says nothing about the new window.
    return [{'window_s': w, 'used': round(used, 4), 'resets_at': reset}
            for w, used, reset in sorted(found, key=lambda f: f[0]) if w and used is not None and not (reset and reset <= now)]


def label(mail):
    mail = str(mail or '').lower()
    return 'eSYST' if mail.endswith('@esyst.sk') else 'Môj (Karel)' if mail.startswith('karel') else 'Môj'


def expiry(entry):
    """Only the `expired` field of the account's file, which the API does not return."""
    try:
        return epoch(json.loads(Path(entry.get('path') or '').read_text()).get('expired'))
    except (OSError, ValueError, AttributeError):
        return None


def account(entry, now, expires=None):
    message = str(entry.get('status_message') or '').lower()
    status = str(entry.get('status') or '').lower()
    quota = entry.get('quota') if isinstance(entry.get('quota'), dict) else {}
    signals = quota.get('signals') if isinstance(quota.get('signals'), dict) else {}
    used = limits(signals, now)
    refused = any(k.lower() == 'anthropic-ratelimit-unified-status' and v == 'rejected' for k, v in signals.items()) and (
        epoch(signals.get('Anthropic-Ratelimit-Unified-Reset')) or now + 1) > now
    if entry.get('disabled') or status == 'disabled':
        state = 'vypnutý'
    elif expires and expires < now - 900 or re.search(r'\b401\b|unauthorized|invalid_grant|expired|revoked', message):
        # The proxy renews a login hours ahead, so one that is past its time could not be renewed.
        state = 'expirovaný'
    elif refused or re.search(r'\b429\b|quota|rate.?limit|usage.?limit', message) or any(u['used'] >= 1 for u in used):
        state = 'limit'
    elif status == 'error' or entry.get('unavailable'):
        state = 'chyba'
    else:
        state = 'ok'
    recent = [r for r in entry.get('recent_requests') or [] if isinstance(r, dict)]
    provider = str(entry.get('provider') or entry.get('type') or '').lower()
    return {
        'provider': PROVIDERS.get(provider, 'Iný poskytovateľ'),
        'account': label(entry.get('email') or entry.get('account')),
        'state': state, 'limits': used, 'measured_at': epoch(quota.get('observed_at')),
        'requests': sum(int(number(r.get('success')) or 0) + int(number(r.get('failed')) or 0) for r in recent),
        'failed': sum(int(number(r.get('failed')) or 0) for r in recent),
    }


def fetch(url, key):
    request = urllib.request.Request(url + '/v0/management/auth-files', headers={'Authorization': 'Bearer ' + key})
    with urllib.request.urlopen(request, timeout=8) as response:
        return json.load(response)


def running():
    p = subprocess.run(['systemctl', '--user', 'is-active', 'cliproxyapi.service'], capture_output=True, text=True, timeout=10,
                       env={**os.environ, 'XDG_RUNTIME_DIR': f'/run/user/{os.getuid()}'})
    return p.stdout.strip() == 'active'


def status(env=ENV, now=None, service=running):
    now, conf = now or time.time(), settings(env)
    out = {'service': False, 'reachable': False, 'problem': None, 'checked': int(now), 'accounts': []}
    try:
        out['service'] = service()
    except (OSError, subprocess.SubprocessError):
        pass
    url = re.sub(r'/v1/?$', '', conf.get('CLIPROXY_URL', '').rstrip('/'))
    if not url or not conf.get('CLIPROXY_MANAGEMENT_KEY'):
        out['problem'] = 'chýba nastavenie'
        return out
    try:
        files = fetch(url, conf['CLIPROXY_MANAGEMENT_KEY']).get('files') or []
        out['accounts'] = [account(f, now, expiry(f)) for f in files if isinstance(f, dict) and not f.get('runtime_only')]
        out['reachable'] = True
    except urllib.error.HTTPError as e:
        out['problem'] = 'odmietla kľúč' if e.code in (401, 403) else 'vrátila chybu'
    except (OSError, ValueError, AttributeError):
        out['problem'] = 'neodpovedá'
    return out
