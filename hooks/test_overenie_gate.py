"""Tests for hooks/overenie-gate.py, standard library only:

    python3 -m unittest discover -s hooks -p 'test_*.py' -v

Every transcript is a temporary JSONL file and the decision log goes to a temporary OVERENIE_GATE_LOG, so the
real ~/.claude/overenie-gate.jsonl is never written. The hook itself is loaded with importlib (its name has a dash).
"""
import importlib.machinery
import importlib.util
import io
import json
import os
import shutil
import tempfile
import time
import unittest
from contextlib import redirect_stdout
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import patch

TMP = tempfile.mkdtemp(prefix="overenie-gate-test-")
LOG = os.path.join(TMP, "gate.jsonl")
# LOG is read when the hook is loaded, so it is set before that.
os.environ["OVERENIE_GATE_LOG"] = LOG
_loader = importlib.machinery.SourceFileLoader("overenie_gate", str(Path(__file__).with_name("overenie-gate.py")))
_spec = importlib.util.spec_from_loader(_loader.name, _loader)
gate = importlib.util.module_from_spec(_spec)
_loader.exec_module(gate)


def tearDownModule():
    shutil.rmtree(TMP, ignore_errors=True)


def iso(epoch):
    return datetime.fromtimestamp(epoch, timezone.utc).isoformat().replace("+00:00", "Z")


def user(text, at=None):
    return {"type": "user", "timestamp": iso(at or time.time()), "message": {"role": "user", "content": text}}


def tool(name, **inp):
    return {"type": "assistant", "timestamp": iso(time.time()),
            "message": {"content": [{"type": "tool_use", "id": "t", "name": name, "input": inp}]}}


def tool_result():
    return {"type": "user", "timestamp": iso(time.time()),
            "message": {"content": [{"type": "tool_result", "tool_use_id": "t", "content": "ok"}]}}


def say(text):
    return {"type": "assistant", "timestamp": iso(time.time()), "message": {"content": [{"type": "text", "text": text}]}}


class GateTest(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp(dir=TMP)
        env = patch.dict(os.environ, {"OVERENIE_GATE_LOG": LOG})
        env.start()
        self.addCleanup(env.stop)
        os.environ.pop("OVERENIE_VERIFIER", None)

    def transcript(self, *lines, start=None):
        path = os.path.join(self.dir, "t.jsonl")
        with open(path, "w", encoding="utf-8") as f:
            for o in lines:
                f.write((o if isinstance(o, str) else json.dumps(o, ensure_ascii=False)) + "\n")
        return path

    def edit_turn(self, reply, **event):
        """decide() over a turn that edited a file and ended with `reply`."""
        path = self.transcript(user("sprav to"), tool("Edit", file_path="/x"), tool_result(), say(reply))
        return gate.decide({"transcript_path": path, "cwd": self.dir, "session_id": "s", **event})

    def verdict(self, text, name="verdikt.md", age=0):
        d = os.path.join(self.dir, "overenie")
        os.makedirs(d, exist_ok=True)
        p = os.path.join(d, name)
        Path(p).write_text(text, encoding="utf-8")
        if age:
            os.utime(p, (time.time() - age, time.time() - age))
        return p

    def assertBlocked(self, out, why=None):
        self.assertIsInstance(out, dict)
        self.assertEqual(out["decision"], "block")
        if why:
            self.assertIn(why, out["reason"])


class StatusLine(GateTest):
    def test_turn_without_changes_passes(self):
        path = self.transcript(user("čo je v súbore?"), tool("Read", file_path="/x"), tool_result(),
                               tool("Bash", command="ls -la && git status"), tool_result(), say("Je tam toto. Hotové."))
        self.assertIsNone(gate.decide({"transcript_path": path}))

    def test_change_without_status_line_is_blocked(self):
        self.assertBlocked(self.edit_turn("Upravil som súbor."), "it has no 'Overenie:' line")

    def test_netreba_with_reason_passes(self):
        self.assertIsNone(self.edit_turn("Zapísal som poznámku.\n\nOverenie: netreba – len poznámky pre mňa"))

    def test_neoverene_with_what_to_try_passes(self):
        self.assertIsNone(self.edit_turn("Zmena je v súbore.\n\nOverenie: neoverené – otvor /stroje a uvidíš zoznam strojov"))

    def test_netreba_without_reason_is_blocked(self):
        self.assertBlocked(self.edit_turn("Zapísal som poznámku.\n\nOverenie: netreba"), "neither names")

    def test_netreba_with_too_short_reason_is_blocked(self):
        self.assertBlocked(self.edit_turn("Poznámka.\n\nOverenie: netreba – poznámka"))

    def test_prebieha_passes(self):
        self.assertIsNone(self.edit_turn("Build beží.\n\nOverenie: prebieha – build kalendarixu na asuse"))

    def test_claim_is_not_a_status(self):
        self.assertBlocked(self.edit_turn("Hotovo.\n\nOverenie: všetko beží a funguje"), "neither names")
        self.assertIsNone(gate.STATUS_WORD.match(gate.norm("všetko beží a funguje")))

    def test_status_word_accepts_markdown_and_diacritics(self):
        for s in ("neoverené – skús to", "**neoverené** – skús to", "`prebieha` build", "netreba – nič, čo uvidí"):
            self.assertIsNotNone(gate.STATUS_WORD.match(gate.norm(s)), s)

    def test_status_line_inside_a_code_block_does_not_count(self):
        self.assertBlocked(self.edit_turn("Príklad:\n```\nOverenie: netreba – len poznámky pre mňa\n```\nKoniec."))

    def test_neoverene_with_done_opening_is_blocked(self):
        out = self.edit_turn("Všetko je hotové a funguje.\n\nOverenie: neoverené – otvor stránku a pozri zoznam")
        self.assertBlocked(out, "neoverené but its opening still calls")

    def test_last_assistant_message_replaces_transcript_text(self):
        path = self.transcript(user("sprav to"), tool("Edit", file_path="/x"), tool_result(), say("Bez riadku."))
        self.assertIsNone(gate.decide({"transcript_path": path,
                                       "last_assistant_message": "Ok.\n\nOverenie: netreba – len poznámky pre mňa"}))

    def test_second_stop_after_a_block_passes(self):
        self.assertIsNone(self.edit_turn("Upravil som súbor.", stop_hook_active=True))


class WhoIsAsking(GateTest):
    def test_verifier_env_gets_none(self):
        with patch.dict(os.environ, {"OVERENIE_VERIFIER": "1"}):
            self.assertIsNone(self.edit_turn("Upravil som súbor."))

    def test_subagent_event_gets_none(self):
        self.assertIsNone(self.edit_turn("Upravil som súbor.", agent_id="a1"))

    def test_missing_transcript_gets_none(self):
        self.assertIsNone(gate.decide({"transcript_path": os.path.join(self.dir, "nie.jsonl")}))
        self.assertIsNone(gate.decide({}))


class Main(GateTest):
    def run_main(self, stdin):
        out = io.StringIO()
        with patch("sys.stdin", io.StringIO(stdin)), redirect_stdout(out):
            gate.main()
        return out.getvalue()

    def test_broken_json_does_not_raise(self):
        self.assertEqual(self.run_main("{not json"), "")
        self.assertEqual(self.run_main(""), "")
        self.assertEqual(self.run_main("[1, 2]"), "")

    def test_block_is_printed_as_json(self):
        path = self.transcript(user("sprav to"), tool("Write", file_path="/x"), tool_result(), say("Hotovo."))
        out = json.loads(self.run_main(json.dumps({"transcript_path": path})))
        self.assertEqual(out["decision"], "block")

    def test_decisions_go_to_the_temporary_log(self):
        before = os.path.getsize(LOG) if os.path.exists(LOG) else 0
        self.edit_turn("Upravil som súbor.")
        with open(LOG, encoding="utf-8") as f:
            f.seek(before)
            entries = [json.loads(line) for line in f]
        self.assertEqual(entries[-1]["outcome"], "block")
        self.assertEqual(gate.LOG, LOG)


class ChangedSomething(GateTest):
    def test_bash_commands(self):
        changing = ["git commit -m x", "git -C /repo push", "rm -rf build", "echo hi > out.txt", "cat a >> b",
                    "sed -i 's/a/b/' f", "sudo systemctl restart nginx", "bun install", "curl -X POST https://x",
                    "kill 1234", "pnpm add left-pad", "python3 -c \"open('x','w')\"", "find . -name x -delete"]
        reading = ["ls -la", "git status", "git log -1", "cat a > /dev/null", "kill -0 1234", "grep -r x .",
                   "curl -s https://x", "make -n", "bun run test", "echo ok 2>&1"]
        for c in changing:
            self.assertIsNotNone(gate.changed_something([("Bash", {"command": c})]), c)
        for c in reading:
            self.assertIsNone(gate.changed_something([("Bash", {"command": c})]), c)

    def test_tools_agents_and_mcp(self):
        self.assertEqual(gate.changed_something([("Read", {}), ("Write", {})]), "Write")
        self.assertIsNone(gate.changed_something([("Agent", {"subagent_type": "Explore"})]))
        self.assertEqual(gate.changed_something([("Agent", {"subagent_type": "general-purpose"})]), "Agent")
        self.assertIsNone(gate.changed_something([("mcp__t3-code__t3_thread_read", {})]))
        self.assertIsNone(gate.changed_something([("mcp__claude-artifacts__list_artifacts", {})]))
        self.assertIsNotNone(gate.changed_something([("mcp__claude-artifacts__publish_version", {})]))


class ReadTurn(GateTest):
    def test_turn_starts_at_the_last_real_message(self):
        path = self.transcript(user("prvá úloha"), tool("Edit", file_path="/x"), tool_result(), say("Hotovo."),
                               user("<task-notification>build done</task-notification>"),
                               user("a teraz len otázka"), tool("Read", file_path="/x"), tool_result(), say("Odpoveď."))
        _, tools, text = gate.read_turn(path)
        self.assertEqual([n for n, _ in tools], ["Read"])
        self.assertEqual(text, "Odpoveď.")

    def test_notification_does_not_start_a_new_turn(self):
        path = self.transcript(user("sprav to"), tool("Edit", file_path="/x"), tool_result(),
                               user("<task-notification>done</task-notification>"), say("Hotovo."))
        _, tools, _ = gate.read_turn(path)
        self.assertEqual([n for n, _ in tools], ["Edit"])

    def test_only_text_after_the_last_tool_is_the_reply(self):
        path = self.transcript(user("sprav to"), say("Overenie: netreba – toto je len text pred nástrojom"),
                               tool("Edit", file_path="/x"), tool_result(), say("Koniec."))
        _, _, text = gate.read_turn(path)
        self.assertEqual(text, "Koniec.")
        self.assertBlocked(gate.decide({"transcript_path": path}))

    def test_broken_lines_are_skipped(self):
        path = self.transcript(user("sprav to"), "{oops", "42", tool("Edit", file_path="/x"), say("Hotovo."))
        _, tools, text = gate.read_turn(path)
        self.assertEqual([n for n, _ in tools], ["Edit"])
        self.assertEqual(text, "Hotovo.")

    def test_codex_rollout(self):
        path = self.transcript(
            {"type": "session_meta", "timestamp": iso(time.time()), "payload": {}},
            {"type": "event_msg", "timestamp": iso(time.time()), "payload": {"type": "task_started"}},
            {"type": "event_msg", "payload": {"type": "item_completed", "item": {"type": "FileChange", "process_id": 1}}},
            {"type": "event_msg", "payload": {"type": "item_completed",
                                              "item": {"type": "CommandExecution", "command": ["bash", "-lc", "ls"], "process_id": 2}}},
            {"type": "response_item", "payload": {"type": "function_call_output", "output": '{"session_id": 77}'}},
        )
        _, tools, text = gate.read_turn(path)
        self.assertEqual(tools[0], ("Edit", {}))
        self.assertEqual(tools[1], ("Bash", {"command": "ls"}))
        self.assertIn("process 77 still running", tools[2][1]["command"])
        self.assertEqual(text, "")


class Evidence(GateTest):
    def test_fresh_verdict_passes(self):
        p = self.verdict("## Overovateľ 1\noverall: passed\n1. passed\n")
        self.assertIsNone(self.edit_turn(f"Hotovo.\n\nOverenie: {p}"))

    def test_relative_and_topic_verdict(self):
        self.verdict("overall: passed\n", name="verdikt-auth.md")
        self.assertIsNone(self.edit_turn("Hotovo.\n\nOverenie: overenie/verdikt-auth.md"))

    def test_old_or_empty_or_wrong_name_is_not_evidence(self):
        old = self.verdict("overall: passed\n", age=3600)
        self.assertBlocked(self.edit_turn(f"Hotovo.\n\nOverenie: {old}"), "neither names")
        empty = self.verdict("", name="verdikt-prazdny.md")
        self.assertBlocked(self.edit_turn(f"Hotovo.\n\nOverenie: {empty}"))
        other = self.verdict("overall: passed\n", name="poznamky.md")
        self.assertBlocked(self.edit_turn(f"Hotovo.\n\nOverenie: {other}"))

    def test_failed_checks_need_marked_rows(self):
        p = self.verdict("## Overovateľ 1\noverall: failed\n1. passed\n2. failed – chýba test\n3. unverifiable\n")
        self.assertBlocked(self.edit_turn(f"Takmer.\n\nOverenie: {p}"), "records 2 check(s)")
        table = ("| ⚪ # | 🔵 Čo | 🟣 Na čom to stojí | 🟤 Ďalší krok | 🟡 Kto |\n|---|---|---|---|---|\n"
                 "| 1 | test (neprešlo) | chýba | dopísať | 🟢 agent |\n"
                 "| 2 | prehliadač (nedá sa overiť) | bez displeja | Karchi pozrie | 🔴 Karchi |\n")
        self.assertEqual(gate.marked_rows(table), 2)
        self.assertIsNone(self.edit_turn(f"Takmer.\n\n**Nehotové:**\n\n{table}\nOverenie: {p}"))


class WaitingRows(GateTest):
    TABLE = ("| ⚪ # | 🔵 Čo | 🟣 Na čom to stojí | 🟤 Ďalší krok | 🟡 Kto |\n|---|---|---|---|---|\n"
             "| 1 | push do eSYST | ide von | povedz áno | 🟠 agent čaká na tvoje áno |\n")

    def test_orange_row_without_referral_is_blocked(self):
        p = self.verdict("overall: passed\n\nNa schválenie:\n- áno – push\n")
        out = self.edit_turn(f"Takmer.\n\n**Nehotové:**\n\n{self.TABLE}\nOverenie: {p}")
        self.assertBlocked(out, "row(s) waiting for Karchi's yes")

    def test_orange_row_given_back_by_verifier_passes(self):
        p = self.verdict("overall: passed\n\nNa schválenie:\n- Karchi – push do eSYST – ide von\n")
        self.assertIsNone(self.edit_turn(f"Takmer.\n\n**Nehotové:**\n\n{self.TABLE}\nOverenie: {p}"))

    def test_orange_outside_the_kto_cell_does_not_count(self):
        table = self.TABLE.replace("🟠 agent čaká na tvoje áno", "🟢 agent").replace("povedz áno", "🟠 nič")
        self.assertEqual(gate.waiting_without_referral(table, "", None, self.dir), "")


if __name__ == "__main__":
    unittest.main()
