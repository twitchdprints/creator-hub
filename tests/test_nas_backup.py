import http.client
import json
import tempfile
import threading
import unittest

from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import server
from nas_backup import NasBackupMonitor, parse_progress


SAMPLE = """
353436 /home/nasadmin/.local/bin/rclone copy /srv/nas/share/Video
Dec 17 22:35:34 twitchd-nas rclone[353436]: INFO  : 2.753 GiB / 356.232 GiB, 1%, 4.498 MiB/s, ETA 22h21m16s (xfr#4/1985)
"""


class NasBackupTests(unittest.TestCase):

    def test_progress(self):
        p = parse_progress(SAMPLE)
        self.assertEqual(p["percent"], 0.77)
        self.assertEqual(p["speedMbps"], 37.73)
        self.assertEqual(p["filesCompleted"], 4)
        self.assertEqual(p["filesTotal"], 1985)
        self.assertEqual(p["folder"], "Video")

    def test_invalid_progress(self):
        self.assertIsNone(parse_progress(""))
        self.assertIsNone(parse_progress("Invalid log"))
        self.assertIsNone(parse_progress(
            SAMPLE.replace("rclone[353436]", "rclone[123]")
        ))

    def test_simulation(self):
        x = NasBackupMonitor(simulate=True).status()
        self.assertTrue(x["simulated"])
        self.assertEqual(x["state"], "idle")
        self.assertIsNone(x["progress"])

    def test_uploading_simulation(self):
        x = NasBackupMonitor(
            simulate=True,
            simulation_state="uploading"
        ).status()

        self.assertTrue(x["simulated"])
        self.assertEqual(x["state"], "uploading")
        self.assertIsNotNone(x["progress"])

    def test_disabled(self):
        x = NasBackupMonitor().status()
        self.assertEqual(x["state"], "unavailable")
        self.assertFalse(x["simulated"])

    def test_cache(self):
        monitor = NasBackupMonitor(simulate=True)

        with patch.object(
            monitor, "collect", wraps=monitor.collect
        ) as collect:
            monitor.status()
            monitor.status()
            self.assertEqual(collect.call_count, 1)


    def test_running_service(self):
        import time

        invocation = "a" * 32
        stamp = int(time.time() * 1000000)

        service = {
            "LoadState": "loaded",
            "ActiveState": "activating",
            "Result": "success",
            "InvocationID": invocation,
        }

        timer = {
            "ActiveState": "active",
            "NextElapseUSecRealtime": "n/a",
            "TimersCalendar":
                "{ OnCalendar=*-*-* 02:00:00 }",
        }

        def row(message, pid="100"):
            return {
                "_SYSTEMD_INVOCATION_ID": invocation,
                "_PID": pid,
                "__REALTIME_TIMESTAMP": str(stamp),
                "MESSAGE": message,
            }

        rows = [
            row("Backup started: test"),
            row("Backing up: Video"),
            row(
                "2.753 GiB / 356.232 GiB, "
                "1%, 4.498 MiB/s, "
                "ETA 22h21m16s (xfr#4/1985)",
                "353436"
            ),
        ]

        with patch(
            "nas_backup.properties",
            side_effect=[service, timer]
        ), patch(
            "nas_backup.read_backup_journal",
            return_value=rows
        ) as journal:
            x = NasBackupMonitor(enabled=True).status()

        journal.assert_called_once_with(invocation)

        self.assertEqual(x["state"], "uploading")
        self.assertFalse(x["simulated"])
        self.assertEqual(x["progress"]["percent"], 0.77)
        self.assertIn("Daily at 02:00", x["nextRun"])

    def test_live_journal_protection(self):
        from nas_backup import parse_live_journal

        invocation = "a" * 32
        now = 1797900000

        def row(message, age=0, run=invocation):
            return {
                "_SYSTEMD_INVOCATION_ID": run,
                "_PID": "123",
                "__REALTIME_TIMESTAMP": str(
                    (now - age) * 1000000
                ),
                "MESSAGE": message,
            }

        rows = [
            row("Backup started: test"),
            row("Backing up: Photography"),
            row(
                "1 GiB / 2 GiB, 50%, "
                "1 MiB/s, ETA 5m (xfr#5/10)"
            ),
        ]

        p = parse_live_journal(rows, invocation, now)

        self.assertEqual(p["folder"], "Photography")
        self.assertEqual(p["filesCompleted"], 5)

        self.assertIsNone(
            parse_live_journal(
                rows, invocation, now + 151
            )
        )

        self.assertIsNone(
            parse_live_journal(
                rows + [row("Backing up: 3D-Printing")],
                invocation, now
            )
        )

        self.assertIsNone(
            parse_live_journal(
                rows + [
                    row("Backup completed successfully: test")
                ],
                invocation, now
            )
        )

        self.assertIsNone(
            parse_live_journal(rows, "b" * 32, now)
        )

    def test_failed_service(self):
        with patch(
            "nas_backup.properties",
            side_effect=[
                {
                    "LoadState": "loaded",
                    "ActiveState": "failed",
                    "Result": "exit-code",
                },
                {"ActiveState": "active"},
            ]
        ):
            x = NasBackupMonitor(enabled=True).status()

        self.assertEqual(x["state"], "failed")
        self.assertIsNone(x["progress"])

    def test_authenticated_api(self):
        with tempfile.TemporaryDirectory() as tmp:
            db = Path(tmp) / "test.sqlite3"

            server.init_db(db)
            server.set_password(db, "MonitorTestPassword123")

            server.Handler.db_path = db
            server.Handler.sessions = {}
            server.Handler.attempts = {}
            server.Handler.secure_cookie = False
            server.Handler.nas_backup = NasBackupMonitor(
                simulate=True
            )

            httpd = server.ThreadingHTTPServer(
                ("127.0.0.1", 0), server.Handler
            )

            thread = threading.Thread(
                target=httpd.serve_forever, daemon=True
            )
            thread.start()

            def request(method, path, body=None, headers=None):
                conn = http.client.HTTPConnection(
                    "127.0.0.1",
                    httpd.server_port,
                    timeout=5
                )

                try:
                    conn.request(
                        method, path,
                        body=body,
                        headers=headers or {}
                    )

                    response = conn.getresponse()

                    return (
                        response.status,
                        response.getheader("Set-Cookie"),
                        response.read()
                    )
                finally:
                    conn.close()

            try:
                status, _, _ = request(
                    "GET", "/api/nas-backup/status"
                )
                self.assertEqual(status, 401)

                status, cookie, _ = request(
                    "POST", "/api/login",
                    json.dumps({
                        "password": "MonitorTestPassword123"
                    }),
                    {"Content-Type": "application/json"}
                )

                self.assertEqual(status, 200)
                self.assertIsNotNone(cookie)

                headers = {"Cookie": cookie.split(";")[0]}

                status, _, body = request(
                    "GET", "/api/nas-backup/status",
                    headers=headers
                )

                self.assertEqual(status, 200)

                data = json.loads(body)

                self.assertTrue(data["simulated"])
                self.assertEqual(data["state"], "idle")
                self.assertNotIn(b"/home/", body)
                self.assertNotIn(b"token", body)

                status, _, _ = request(
                    "POST", "/api/nas-backup/status",
                    headers=headers
                )

                self.assertEqual(status, 404)

            finally:
                httpd.shutdown()
                httpd.server_close()
                thread.join(timeout=5)


if __name__ == "__main__":
    unittest.main(verbosity=2)
