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
os.environ["OVERENIE_GATE"] = "1"
os.environ["OVERENIE_GATE_STRICT"] = "1"  # the gates that are off by default are tested too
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
        bullets = ("- Test chýba (neprešlo), dopíšem ho.\n"
                   "- **Ty:** pozri prehliadač (nedá sa overiť), tu nemám displej.\n")
        self.assertEqual(gate.marked_rows(bullets), 2)
        self.assertEqual(gate.marked_rows("```\n- x (neprešlo)\n```\n"), 0)
        self.assertIsNone(self.edit_turn(f"Takmer.\n\n**Nehotové:**\n\n{bullets}\nOverenie: {p}"))


class WaitingRows(GateTest):
    BULLETS = "- **Ty:** push do eSYST ide von, čakám na tvoje áno.\n"

    def test_waiting_bullet_without_referral_is_blocked(self):
        p = self.verdict("overall: passed\n\nNa schválenie:\n- áno – push\n")
        out = self.edit_turn(f"Takmer.\n\n**Nehotové:**\n\n{self.BULLETS}\nOverenie: {p}")
        self.assertBlocked(out, "bullet(s) waiting for Karchi's yes")

    def test_waiting_bullet_given_back_by_verifier_passes(self):
        p = self.verdict("overall: passed\n\nNa schválenie:\n- Karchi – push do eSYST – ide von\n")
        self.assertIsNone(self.edit_turn(f"Takmer.\n\n**Nehotové:**\n\n{self.BULLETS}\nOverenie: {p}"))

    def test_no_waiting_phrase_does_not_count(self):
        self.assertEqual(gate.waiting_without_referral("- Doplním test, nič od teba.\n", "", None, self.dir), "")
        quoted = "- Krok na áno povie „čakám na tvoje áno“, `čakám na tvoje áno` či \"čakám na tvoje áno\".\n"
        self.assertEqual(gate.waiting_without_referral(quoted, "", None, self.dir), "")


class StartGate(GateTest):
    """`overenie-gate.py plan`: the first edit of a turn waits for overenie/plan.md written in that turn."""

    def event(self, tool_name="Edit", path=None, **extra):
        t = self.transcript(user("sprav to", at=time.time() - 60))
        inp = {"file_path": path or "/r/web/app.tsx"}  # not under /tmp, which is free scratch space
        return {"tool_name": tool_name, "tool_input": inp, "transcript_path": t, "cwd": self.dir, **extra}

    def plan(self, text, age=0):
        return self.verdict(text, name="plan.md", age=age)

    def test_no_plan_needed_unless_strict(self):
        with patch.object(gate, "STRICT", False):
            self.assertIsNone(gate.check_plan(self.event()))

    def test_edit_without_plan_waits(self):
        self.assertIn("no overenie/plan.md", gate.check_plan(self.event()))

    def test_plan_with_done_and_look_lets_it_through(self):
        self.plan("Hotové keď:\n- Ctrl+F nájde slovo\nOverím: pozri web https://weft/\n")
        self.assertIsNone(gate.check_plan(self.event()))

    def test_plan_without_look_waits(self):
        self.plan("Hotové keď:\n- Ctrl+F nájde slovo\n")
        self.assertIn("lacks", gate.check_plan(self.event()))

    def test_netreba_plan_lets_it_through(self):
        self.plan("Overenie: netreba – len poznámka do výskumu\n")
        self.assertIsNone(gate.check_plan(self.event()))

    def test_plan_from_an_earlier_turn_does_not_count(self):
        self.plan("Hotové keď:\n- x\nOverím: pozri web https://a/\n", age=600)
        self.assertIsNotNone(gate.check_plan(self.event()))

    def test_writing_the_plan_itself_and_verdicts_is_free(self):
        self.assertIsNone(gate.check_plan(self.event("Write", os.path.join(self.dir, "overenie", "plan.md"))))

    def test_plan_above_the_edited_file_counts(self):
        repo = os.path.join(self.dir, "repo")
        os.makedirs(os.path.join(repo, "overenie"))
        Path(repo, "overenie", "plan.md").write_text("Hotové keď: x\nOverím: pozri x270\n", encoding="utf-8")
        ev = self.event(path=os.path.join(repo, "src", "a.ts"))
        ev["cwd"] = "/nikde"
        self.assertIsNone(gate.check_plan(ev))

    def test_read_and_bash_are_not_gated(self):
        self.assertIsNone(gate.check_plan(self.event("Read")))
        self.assertIsNone(gate.check_plan(self.event("Bash")))

    def test_verifier_and_subagent_are_not_gated(self):
        self.assertIsNone(gate.check_plan(self.event(agent_id="a1")))
        with patch.dict(os.environ, {"OVERENIE_VERIFIER": "1"}):
            self.assertIsNone(gate.check_plan(self.event()))

    def test_codex_patch_paths(self):
        ev = self.event("apply_patch")
        ev["tool_input"] = {"command": "*** Begin Patch\n*** Update File: overenie/plan.md\n+x\n*** End Patch"}
        self.assertIsNone(gate.check_plan(ev))
        ev["tool_input"] = {"command": "*** Begin Patch\n*** Add File: /r/src/a.ts\n+x\n*** End Patch"}
        self.assertIsNotNone(gate.check_plan(ev))

    def test_main_prints_deny_for_claude_and_block_for_codex(self):
        for extra, key in (({}, "hookSpecificOutput"), ({"turn_id": "t"}, "decision")):
            buf = io.StringIO()
            with patch("sys.stdin", io.StringIO(json.dumps(self.event(**extra)))), patch("sys.argv", ["g", "plan"]), \
                    redirect_stdout(buf):
                gate.main()
            self.assertIn(key, json.loads(buf.getvalue()))


class EndGate(GateTest):
    """Stop: a turn that edited what Karchi sees runs pozri after the last such edit and Reads its screenshot."""
    OK = ("Tlačidlo je modré.\n\n- ![modré tlačidlo](/r/overenie/pozri/20261207-1-x/shot.png)\n\n"
          "Overenie: neoverené – otvor stránku a uvidíš modré tlačidlo")

    def turn(self, *tools_after, edited="/r/web/app.tsx", stop_hook_active=False, reply=None):
        lines = [user("sprav to"), tool("Edit", file_path=edited), tool_result()]
        for t in tools_after:
            lines += [t, tool_result()]
        lines.append(say(reply or self.OK))
        path = self.transcript(*lines)
        return gate.decide({"transcript_path": path, "cwd": self.dir, "stop_hook_active": stop_hook_active})

    def test_ui_edit_without_a_look_is_sent_back(self):
        self.assertBlocked(self.turn(), "did not run `pozri")

    def test_pozri_and_read_of_its_shot_passes(self):
        self.assertIsNone(self.turn(tool("Bash", command="pozri web https://dvoriste.xyz/"),
                                    tool("Read", file_path="/r/overenie/pozri/20261207-1-x/shot.png")))

    def test_a_reply_without_a_picture_is_sent_back(self):
        looked = (tool("Bash", command="pozri x270"), tool("Read", file_path="/r/overenie/pozri/a/shot.png"))
        self.assertBlocked(self.turn(*looked, reply="Hotovo.\n\nOverenie: neoverené – otvor okno"), "no screenshot")
        self.assertBlocked(self.turn(*looked, reply="Pozri shot.png\n\nOverenie: neoverené – otvor okno"), "no screenshot")
        self.assertIsNone(self.turn(*looked, reply="- Okno: ![okno](/home/k/ukazka/01-okno.png)\n\nOverenie: neoverené – x"))

    def test_pozri_without_reading_the_shot_is_sent_back(self):
        self.assertBlocked(self.turn(tool("Bash", command="pozri web https://dvoriste.xyz/")))

    def test_look_before_the_last_edit_does_not_count(self):
        lines = [user("sprav to"), tool("Bash", command="pozri x270"), tool_result(),
                 tool("Read", file_path="/r/overenie/pozri/a/shot.png"), tool_result(),
                 tool("Edit", file_path="/r/style.css"), tool_result(), say(self.OK)]
        self.assertBlocked(gate.decide({"transcript_path": self.transcript(*lines), "cwd": self.dir}))

    def test_non_ui_edit_needs_no_look(self):
        self.assertIsNone(self.turn(edited="/r/server/db.ts"))
        self.assertIsNone(self.turn(edited="/r/karchi-os/README.md"))

    def test_netreba_plan_skips_the_look(self):
        self.verdict("Overenie: netreba – mení sa len komentár v CSS\n", name="plan.md")
        self.assertIsNone(self.turn())

    def test_sent_back_only_once(self):
        self.assertIsNone(self.turn(stop_hook_active=True))

    def test_off_by_default(self):
        with patch.dict(os.environ):
            del os.environ["OVERENIE_GATE"]
            with patch("sys.stdin", io.StringIO("{}")), patch.object(gate, "decide") as decide:
                gate.main()
        decide.assert_not_called()


if __name__ == "__main__":
    unittest.main()
