"""RC.16 request capacity and persistence regression."""
from contextlib import closing
from pathlib import Path
from unittest.mock import patch
import json
import sqlite3
import tempfile

import agent30
import modules
import server


def snapshot(path):
    with closing(sqlite3.connect(path)) as db:
        return db.execute(
            "SELECT data FROM workspace WHERE id=1"
        ).fetchone()[0]


with tempfile.TemporaryDirectory() as td:
    path = Path(td) / "creator-hub.sqlite3"
    server.init_db(path)

    agent = agent30.Agent(
        path,
        {},
        modules.BackupWorker(path, {}),
        simulate=True
    )

    body = {
        "mode": "chat",
        "consent": True,
        "chatId": "capacity-fixture",
        "chatNew": True
    }

    with patch.object(
        agent30, "urlopen",
        side_effect=AssertionError("Network forbidden")
    ), patch.object(
        agent, "reserve",
        side_effect=AssertionError("Usage forbidden")
    ):
        accepted = [
            ("ASCII 3000", "x" * 3000),
            ("ASCII 3001", "x" * 3001),
            ("ASCII 3999", "x" * 3999),
            ("ASCII 4000", "x" * 4000),
            ("Accented characters", "\u00e9" * 4000),
            ("Emoji boundary", "\U0001f4f7" * 2000),
            (
                "Mixed Unicode boundary",
                "x" * 3998 + "\U0001f4f7"
            )
        ]

        for label, question in accepted:
            result = agent.ask(dict(
                body,
                question=question
            ))

            assert result["simulation"]
            assert result["chatSaved"]

            state = json.loads(snapshot(path))

            chat = next(
                c for c in state["ai_chats"]
                if c["id"] == body["chatId"]
            )

            turns = json.loads(chat["turns"])

            assert turns[-1]["question"] == question
            assert modules.valid_extra("ai_chats", chat)

            body["chatNew"] = False

            print("PASS: Accepted and persisted", label)

        rejected = [
            ("Empty request", ""),
            ("Whitespace request", "   "),
            ("ASCII 4001", "x" * 4001),
            ("Emoji overflow", "\U0001f4f7" * 2001),
            (
                "Mixed Unicode overflow",
                "x" * 3999 + "\U0001f4f7"
            )
        ]

        for label, question in rejected:
            before = snapshot(path)

            try:
                agent.ask(dict(body, question=question))
            except agent30.AgentError:
                pass
            else:
                raise AssertionError(
                    "Unexpected acceptance: " + label
                )

            assert snapshot(path) == before

            print("PASS: Rejected without mutation", label)

        before = snapshot(path)

        try:
            agent.ask(dict(
                body,
                question="x" * 4000,
                consent=False
            ))
        except agent30.AgentError:
            pass
        else:
            raise AssertionError("Consent bypass")

        assert snapshot(path) == before

        print("PASS: Full-length request requires consent")

        state = json.loads(snapshot(path))

        chat = next(
            c for c in state["ai_chats"]
            if c["id"] == body["chatId"]
        )

        for question in [
            "x" * 4001,
            "\U0001f4f7" * 2001
        ]:
            invalid = dict(chat)
            turns = json.loads(invalid["turns"])
            turns[-1]["question"] = question
            invalid["turns"] = json.dumps(turns)

            assert not modules.valid_extra(
                "ai_chats", invalid
            )

        print("PASS: Oversized saved questions rejected")

        assert modules.valid_extra(
            "ai_profile", {"text": "x" * 3000}
        )

        assert not modules.valid_extra(
            "ai_profile", {"text": "x" * 3001}
        )

        print("PASS: Creator profile limit unchanged")

        with closing(sqlite3.connect(path)) as db:
            assert db.execute(
                "SELECT count(*) FROM ai_usage"
            ).fetchone()[0] == 0

        print("PASS: No provider requests or usage charges")

print("=== RC16 REQUEST CAPACITY TESTS PASSED ===")
