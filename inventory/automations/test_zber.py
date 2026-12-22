"""Tests of what the collector adds for dvoriste.xyz/stroje: python3 -m unittest discover -s inventory/automations"""
import datetime as dt
import json
from pathlib import Path
import sqlite3
import sys
import tempfile
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer
import threading

sys.path.insert(0, str(Path(__file__).parent))
import jobs
import peaks
import proxy
import tokens

NOW = 1_797_900_000
KEY, TOKEN, MAIL = 'mgmt_tajny_kluc', 'sk-ant-oat01-tajne', 'administrativa@esyst.sk'


class PeaksTest(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        self.path = Path(self.dir.name) / 'maxima.json'

    def test_keeps_the_highest_value_and_its_minute(self):
        p = peaks.Peaks(self.path, NOW)
        for at, cpu, mem in ((0, 20.0, 5), (60, 91.5, 7), (65, 40.0, 9), (3600, 30.0, 6)):
            p.add('asus', cpu, mem, NOW + at)
        got = p.of('asus', NOW + 3600)
        self.assertEqual((got['cpu_peak_24h'], got['mem_peak_24h']), (91.5, 9))
        self.assertEqual(got['cpu_peak_at'], (NOW + 60) // 60 * 60)
        self.assertEqual(got['peak_since'], NOW // 60 * 60)

    def test_forgets_after_a_day(self):
        p = peaks.Peaks(self.path, NOW)
        p.add('hp', 99.0, 9, NOW)
        p.add('hp', 10.0, 1, NOW + 86400 + 120)
        self.assertEqual(p.of('hp', NOW + 86400 + 120)['cpu_peak_24h'], 10.0)
        # A machine that sleeps gets no new sample, so reading has to drop the old ones too.
        self.assertEqual(p.of('hp', NOW + 3 * 86400), {})

    def test_survives_a_restart_and_a_broken_file(self):
        p = peaks.Peaks(self.path, NOW)
        p.add('dell', None, 3, NOW)
        p.add('dell', 77.0, 4, NOW + 301)
        self.assertEqual(peaks.Peaks(self.path, NOW + 302).of('dell', NOW + 302)['cpu_peak_24h'], 77.0)
        self.path.write_text('{"dell": 5')
        self.assertEqual(peaks.Peaks(self.path, NOW).of('dell', NOW), {})

    def test_save_on_stop_keeps_the_last_minutes(self):
        p = peaks.Peaks(self.path, NOW)
        p.add('hp', 80.5, 4, NOW + 60)
        p.save(NOW + 61)
        self.assertEqual(peaks.Peaks(self.path, NOW + 70).of('hp', NOW + 70)['cpu_peak_24h'], 80.5)

    def test_first_sample_has_no_cpu_yet(self):
        p = peaks.Peaks(self.path, NOW)
        p.add('vps', None, 3, NOW)
        self.assertIsNone(p.of('vps', NOW)['cpu_peak_24h'])


class ProxyTest(unittest.TestCase):
    def entry(self, **over):
        return {'provider': 'claude', 'email': MAIL, 'account': MAIL, 'id': f'claude-{MAIL}.json', 'path': '/x', 'status': 'active',
                'access_token': TOKEN, 'status_message': '', 'recent_requests': [{'success': 5, 'failed': 1}],
                'quota': {'observed_at': '2026-12-22T00:27:41.370846337+01:00', 'signals': {
                    'Anthropic-Ratelimit-Unified-Status': 'allowed', 'Anthropic-Ratelimit-Unified-7d-Utilization': '0.33',
                    'Anthropic-Ratelimit-Unified-7d-Reset': str(NOW + 5000)}}, **over}

    def test_states(self):
        for expected, over in {
            'ok': {}, 'vypnutý': {'disabled': True}, 'chyba': {'status': 'error', 'status_message': 'boom'},
            'expirovaný': {'status': 'error', 'status_message': '401 invalid_grant'},
            'limit': {'status': 'error', 'status_message': 'quota exhausted'},
        }.items():
            self.assertEqual(proxy.account(self.entry(**over), NOW)['state'], expected)
        self.assertEqual(proxy.account(self.entry(), NOW, NOW - 3600)['state'], 'expirovaný')
        self.assertEqual(proxy.account(self.entry(), NOW, NOW - 60)['state'], 'ok')

    def test_limits_of_both_providers_and_a_passed_reset(self):
        self.assertEqual(proxy.account(self.entry(), NOW)['limits'], [{'window_s': 604800, 'used': 0.33, 'resets_at': NOW + 5000}])
        self.assertEqual(proxy.account(self.entry(), NOW + 6000)['limits'], [])
        codex = {'X-Codex-Primary-Used-Percent': '100', 'X-Codex-Primary-Window-Minutes': '300', 'X-Codex-Primary-Reset-At': str(NOW + 9)}
        got = proxy.account(self.entry(provider='codex', quota={'signals': codex}), NOW)
        self.assertEqual((got['provider'], got['state'], got['limits'][0]['window_s']), ('Codex', 'limit', 18000))

    def test_status_never_returns_a_secret(self):
        entry = self.entry(status='error', status_message=f'upstream said {TOKEN} for {MAIL} key {KEY}')

        class Fake(BaseHTTPRequestHandler):
            def do_GET(self):
                ok = self.headers.get('Authorization') == 'Bearer ' + KEY
                self.send_response(200 if ok else 401)
                self.end_headers()
                self.wfile.write(json.dumps({'files': [entry]}).encode())

            def log_message(self, *args):
                pass

        server = HTTPServer(('127.0.0.1', 0), Fake)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        with tempfile.TemporaryDirectory() as folder:
            env = Path(folder) / 'env'
            url = f'http://127.0.0.1:{server.server_port}'
            env.write_text(f'CLIPROXY_URL={url}\nCLIPROXY_API_KEY=sk-tajny\nCLIPROXY_MANAGEMENT_KEY={KEY}\n')
            got = proxy.status(env, NOW, lambda: True)
            self.assertTrue(got['reachable'])
            self.assertEqual((got['accounts'][0]['account'], got['accounts'][0]['state']), ('eSYST', 'chyba'))
            for secret in (KEY, TOKEN, MAIL, 'sk-tajny', 'administrativa', url):
                self.assertNotIn(secret, json.dumps(got, ensure_ascii=False))
            env.write_text(f'CLIPROXY_URL={url}\nCLIPROXY_MANAGEMENT_KEY=zly\n')
            self.assertEqual(proxy.status(env, NOW, lambda: True)['problem'], 'odmietla kľúč')
            env.write_text(f'CLIPROXY_URL=http://127.0.0.1:9\nCLIPROXY_MANAGEMENT_KEY={KEY}\n')
            self.assertEqual(proxy.status(env, NOW, lambda: False)['problem'], 'neodpovedá')


class JobsTest(unittest.TestCase):
    def proc(self, ppid, comm, cwd='', args=(), ticks=0, start=0, rss=100):
        return {'ppid': ppid, 'comm': comm, 'cwd': cwd, 'args': list(args), 'ticks': ticks, 'start': start, 'rss': rss}

    def names(self, *tables):
        j = jobs.Jobs(threads=10)
        for i, table in enumerate(tables):
            rows = j.sample(table, now=NOW + i * 10, uptime=1000 + i * 10)
        return rows

    def test_a_build_counts_with_everything_it_started(self):
        def table(ticks):
            return {5: self.proc(1, 'bash'), 6: self.proc(5, 'cargo', '/home/a/projects/weft', ticks=0),
                    7: self.proc(6, 'rustc', '/home/a/projects/weft', ticks=ticks), 8: self.proc(1, 'nginx', ticks=ticks * 9)}
        rows = self.names(table(0), table(30 * jobs.TICK))  # 3 of 10 threads for 10 s
        self.assertEqual([(r['name'], r['cpu'], r['mem'], r['seconds']) for r in rows], [('cargo, weft', 30.0, 200, 1010)])
        self.assertEqual(self.names(table(0), table(10 * jobs.TICK)), [])  # 10 % is not a heavy build

    def test_tazke_and_ocr_show_at_any_load_and_audio_only_when_it_works(self):
        base = '/home/a/.cache/tazke/dell-latitude-e5440/'
        table = {5: self.proc(1, 'sh', base + '_home_dell-latitude-e5440_.t3_worktrees_partsheet_t3-1-2', start=99_900),
                 6: self.proc(1, 'tesseract', '/home/a/projects/spevnik', start=99_900),
                 9: self.proc(1, 'python', '/home/a/spevnik-audio')}
        self.assertEqual({r['name'] for r in self.names(table)}, {'tazke z dell, partsheet', 'OCR, spevnik'})
        busy = {9: self.proc(1, 'python', '/home/a/spevnik-audio', ticks=30 * jobs.TICK)}
        self.assertEqual(self.names({9: table[9]}, busy)[0]['name'], 'spevnik-audio, prepis nahrávky')

    def test_no_command_line_in_the_name(self):
        table = {5: self.proc(1, 'ffmpeg', '/home/a', ['ffmpeg', '-headers', 'Authorization: tajne'], start=99_900)}
        self.assertEqual(self.names(table)[0]['name'], 'ffmpeg')

    def test_reads_the_real_proc(self):
        self.assertIn(1, jobs.processes())


class TokensTest(unittest.TestCase):
    TODAY = dt.date.today()

    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        self.home = Path(self.dir.name)
        self.stamp = f'{self.TODAY.isoformat()}T10:00:00.000Z'

    def claude(self, name, *calls, mode='w'):
        path = self.home / '.claude/projects/x' / name
        path.parent.mkdir(parents=True, exist_ok=True)
        with open(path, mode) as f:
            for ident, session, output in calls:
                f.write(json.dumps({'type': 'assistant', 'timestamp': self.stamp, 'cwd': f'{self.home}/projects/weft/src', 'sessionId': session,
                                    'message': {'id': ident, 'model': 'claude-opus-5-5', 'content': 'tajný text', 'usage': {
                                        'input_tokens': 2, 'cache_creation_input_tokens': 8, 'cache_read_input_tokens': 100, 'output_tokens': output}}}) + '\n')

    def test_one_answer_counts_once_and_a_second_run_adds_only_the_new(self):
        self.claude('a.jsonl', ('m1', 's1', 1), ('m1', 's1', 5))
        self.claude('b.jsonl', ('m1', 's1', 5))  # a resumed session copies the history
        first = tokens.collect(self.home)
        self.assertEqual(first['rows'], [[self.TODAY.isoformat(), 'claude-opus-5-5', 'weft', 10, 100, 5]])
        self.claude('a.jsonl', ('m2', 's2', 7), mode='a')
        second = tokens.collect(self.home)
        self.assertEqual(second['rows'][0][3:], [20, 200, 12])
        self.assertEqual(second['sessions']['7']['all'], 2)
        self.assertNotIn('tajný', json.dumps(second, ensure_ascii=False))

    def test_codex_new_and_old_records(self):
        folder = self.home / '.codex/sessions/2026'
        folder.mkdir(parents=True)
        usage = {'input_tokens': 100, 'cached_input_tokens': 60, 'output_tokens': 9, 'total_tokens': 109}
        head = [{'type': 'session_meta', 'payload': {'id': 's', 'cwd': '/tmp/x'}}, {'type': 'turn_context', 'payload': {'model': 'gpt-6.2-sol'}}]
        count = {'type': 'event_msg', 'timestamp': self.stamp, 'payload': {'type': 'token_count', 'info': {'total_token_usage': usage, 'last_token_usage': usage}}}
        record = {'type': 'token_usage_record', 'timestamp': self.stamp, 'payload': {'response_id': 'r', 'usage': usage}}
        for name, lines in {'new': [*head, record, count], 'old': [*head, count, count]}.items():
            head[0]['payload']['id'] = name
            (folder / f'{name}.jsonl').write_text(''.join(json.dumps(x) + '\n' for x in lines))
        self.assertEqual(tokens.collect(self.home)['rows'], [[self.TODAY.isoformat(), 'gpt-6.2-sol', 'bez projektu', 80, 120, 18]])

    def test_a_broken_cache_is_built_again(self):
        self.claude('a.jsonl', ('m1', 's1', 5))
        (self.home / '.cache/prehlad').mkdir(parents=True)
        (self.home / '.cache/prehlad/tokeny.sqlite').write_text('toto nie je databáza, ale dosť dlhý text na hlavičku' * 40)
        self.assertEqual(len(tokens.collect(self.home)['rows']), 1)

    def test_project_names(self):
        home, projects = Path('/home/a'), [('/home/a/.t3/projects/spojka', 'Weft'), ('/home/a/projects/spotrex', 'SPOTREX')]
        for cwd, name in {'/home/a/.t3/worktrees/spojka/t3-1/x': 'Weft', '/home/a/projects/spotrex/web': 'SPOTREX', '/home/a/projects/nove': 'nove',
                          '/home/a/.t3/scratch/2026-12-01-x': 'bez projektu', '/tmp/x': 'bez projektu', '/home/a': 'bez projektu'}.items():
            self.assertEqual(tokens.project_of(cwd, home, projects), name, cwd)

    def test_merge_adds_machines_and_folds_the_small_rows(self):
        day, old = self.TODAY.isoformat(), (self.TODAY - dt.timedelta(days=10)).isoformat()

        def machine(rows):
            models = {r[1]: 1 for r in rows}
            seen = {'all': 2, 'model': models, 'project': {'p': 1}}
            return {'at': 1, 'ok': True, 'data': {'rows': rows, 'sessions': {'day': {day: 2}, '7': seen, '30': seen}}}
        got = tokens.merge({'asus': machine([[day, f'm{i}', 'p', 10 + i, 1000, 1] for i in range(12)]), 'x270': machine([[old, 'm1', 'p', 500, 0, 0]])})
        week, month = got['windows']['7'], got['windows']['30']
        self.assertEqual((week['fresh'], month['fresh'], week['cached']), (186, 686, 12000))
        self.assertEqual(month['model'][0][:2], ['m1', 512])
        self.assertEqual(month['model'][-1][2], None)
        self.assertEqual(sum(r[1] for r in month['model']), month['fresh'] + month['output'])
        self.assertEqual(sum(r[1] for r in month['machine']), month['fresh'] + month['output'])
        self.assertEqual((len(got['days']), got['days'][-1]['sessions']), (30, 4))


if __name__ == '__main__':
    unittest.main()
