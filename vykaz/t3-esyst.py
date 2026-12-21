#!/usr/bin/env python3
"""What Karchi himself wrote in this machine's T3 between two days (UTC, a day of margin), eSYST threads marked.

Stdlib only, read-only on T3's database (only the projection tables; never auth_* or secrets), so vykaz
can run it on any machine as `ssh <box> python3 - FROM TO < t3-esyst.py`.
Usage: t3-esyst.py YYYY-MM-DD YYYY-MM-DD  ->  JSON [{"ts": ISO UTC, "projekt", "vlakno", "text", "esyst",
  "dlzka": his characters, "pripravene": when the agent's last answer before it ended, "odpoved": its characters}]
Every message comes back, so vykaz knows when he was busy elsewhere; only "esyst" ones count as work.
"""
import json, os, re, sqlite3, sys

# eSYST work: these projects, or a thread whose title or message names eSYST work.
PROJEKTY = ("SPOTREX", "Obhajoba práce", "eSYST", "Hurbanova", "eSYSTAK", "enex", "Vaultgarden")
SLOVA = re.compile(r"esyst|spotrex|hurbanov|eucf|gondž|gondz|crs ?40|enex|esysťák|esystak|odpoč|vaultgarden|vaultwarden", re.I)
TITUL = re.compile(SLOVA.pattern + r"|firemn|zamestnanc", re.I)
# Agent-made "user" turns that are not his typing, and auto-compaction markers right before his message.
SKIP = ("<", "Stop hook", "Delegated task", "Context handoff", "[Request interrupted", "You are in a side chat", "/compact")


def _odpoved_pred(con, tid, parent_id, created_at):
    """When the assistant's last answer before created_at finished, and its total characters since the previous
    user message. For the first user message in a side chat / fork, falls back to the parent thread."""
    def v_vlakne(t):
        hot = con.execute(
            """select updated_at from orchestration_v2_projection_messages
               where thread_id = ? and role = 'assistant' and streaming = 0 and updated_at < ?
               order by updated_at desc limit 1""", (t, created_at)).fetchone()
        if not hot:
            return None, 0
        hot_ts = hot[0]
        prev_u = ""
        for u_ts, u_tx in con.execute(
            """select created_at, json_extract(payload_json, '$.text')
               from orchestration_v2_projection_messages
               where thread_id = ? and role = 'user' and streaming = 0 and created_at < ?
                 and coalesce(json_extract(payload_json, '$.createdBy'), 'user') = 'user'
               order by created_at desc""", (t, hot_ts)).fetchall():
            u_clean = " ".join((u_tx or "").split())
            if u_clean and not u_clean.startswith(SKIP):
                prev_u = u_ts
                break
        odp = con.execute(
            """select coalesce(sum(length(json_extract(payload_json, '$.text'))), 0)
               from orchestration_v2_projection_messages
               where thread_id = ? and role = 'assistant' and streaming = 0
                 and created_at > ? and updated_at <= ?""", (t, prev_u, hot_ts)).fetchone()[0]
        return hot_ts, odp or 0

    hot_ts, odp = v_vlakne(tid)
    if hot_ts is not None or not parent_id:
        return hot_ts, odp
    # Only the first real user message of a side chat inherits the parent thread's last answer.
    for (u_tx,) in con.execute(
        """select json_extract(payload_json, '$.text') from orchestration_v2_projection_messages
           where thread_id = ? and role = 'user' and streaming = 0 and created_at < ?
             and coalesce(json_extract(payload_json, '$.createdBy'), 'user') = 'user'""", (tid, created_at)).fetchall():
        u_clean = " ".join((u_tx or "").split())
        if u_clean and not u_clean.startswith(SKIP):
            return None, 0
    return v_vlakne(parent_id)


def main(od, do):
    db = os.path.expanduser("~/.t3/userdata/statev2.sqlite")
    if not os.path.exists(db):
        sys.exit(f"{db} chýba")  # a failure, not a day without work
    con = sqlite3.connect(f"file:{db}?mode=ro", uri=True, timeout=30)
    rows = con.execute(
        """select m.thread_id, json_extract(t.payload_json, '$.lineage.parentThreadId'),
                  m.created_at, coalesce(nullif(p.title, ''), pp.title, ''), t.title, coalesce(pt.title, ''),
                  json_extract(m.payload_json, '$.text')
           from orchestration_v2_projection_messages m
           join orchestration_v2_projection_threads t on t.thread_id = m.thread_id
           left join projection_projects p on p.project_id = t.project_id
           left join orchestration_v2_projection_threads pt
             on pt.thread_id = json_extract(t.payload_json, '$.lineage.parentThreadId')
           left join projection_projects pp on pp.project_id = pt.project_id
           where m.role = 'user' and m.streaming = 0
             and coalesce(json_extract(m.payload_json, '$.createdBy'), 'user') = 'user'
             and coalesce(json_extract(t.payload_json, '$.lineage.relationshipToParent'), '') != 'subagent'
             and m.created_at >= date(?, '-1 day') and m.created_at < date(?, '+1 day')
           order by m.created_at""", (od, do)).fetchall()
    out = []
    for tid, pid, ts, pr, vl, pvl, tx in rows:
        clean = " ".join((tx or "").split())
        if not clean or clean.startswith(SKIP):
            continue
        hot, odp = _odpoved_pred(con, tid, pid, ts)
        # a whole thread (or its parent thread for a side chat) counts when its project or title is eSYST work,
        # else only his messages that name it
        out.append({"ts": ts, "projekt": pr, "vlakno": vl, "text": clean[:300], "dlzka": len(clean),
                    "pripravene": hot, "odpoved": odp,
                    "esyst": bool(pr.startswith(PROJEKTY) or TITUL.search(vl) or TITUL.search(pvl)
                                  or SLOVA.search(clean[:3000]))})
    print(json.dumps(out, ensure_ascii=False))


if __name__ == "__main__":
    main(*sys.argv[1:3])
