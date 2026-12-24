import json
import tempfile
import unittest

from pathlib import Path
from unittest.mock import patch
from types import SimpleNamespace

from nas_backup import (
    NasBackupMonitor,
    parse_stats_line,
    parse_successful_runs,
    read_backup_journal,
    BACKUP_FOLDERS,
)


class NasHistoryTests(unittest.TestCase):

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name) / "history.json"

        self.rows = []

        def add(message, seconds, pid="100"):
            self.rows.append({
                "_SYSTEMD_INVOCATION_ID": "a" * 32,
                "_PID": pid,
                "MESSAGE": message,
                "__REALTIME_TIMESTAMP": str(
                    1797900000000000 + seconds * 1000000
                ),
            })

        add("Backup started: test", 0)

        for i, folder in enumerate(BACKUP_FOLDERS):
            add("Backing up: " + folder, 1 + i * 10)

            stats = (
                "4.476 GiB / 4.476 GiB, "
                "100%, 1.766 MiB/s, ETA 0s"
                if i == 2 else
                "0 B / 0 B, -, 0 B/s, ETA -"
            )

            add(stats, 2 + i * 10, str(200 + i))

        add("Backup completed successfully: test", 1320)

    def monitor(self):
        return NasBackupMonitor(
            enabled=True,
            history_path=self.path
        )

    def collect(self, monitor):
        return monitor.with_history({
            "state": "idle",
            "lastSuccess": None
        })

    def test_completed_run(self):
        r = parse_successful_runs(self.rows)[0]

        self.assertEqual(r["durationSeconds"], 1320)
        self.assertEqual(r["foldersCompleted"], 5)
        self.assertEqual(r["bytesCopied"], 4806068404)
        self.assertIsNone(r["filesCopied"])
        self.assertTrue(r["bytesApproximate"])

    def test_incomplete_run(self):
        self.assertEqual(
            parse_successful_runs(self.rows[:-1]), []
        )

    def test_zero_bytes(self):
        p = parse_stats_line(
            "0 B / 0 B, -, 0 B/s, ETA -"
        )

        self.assertEqual(p["transferredBytes"], 0)
        self.assertEqual(p["speedMbps"], 0)
        self.assertIsNone(p["filesCompleted"])

    def test_journal_order(self):
        output = "\n".join(
            json.dumps(row)
            for row in reversed(self.rows)
        )

        with patch(
            "nas_backup.subprocess.run",
            return_value=SimpleNamespace(stdout=output)
        ):
            self.assertEqual(
                read_backup_journal(), self.rows
            )

    def test_persistence_and_restart(self):
        with patch(
            "nas_backup.read_backup_journal",
            return_value=self.rows
        ):
            r = self.collect(self.monitor())

        self.assertTrue(self.path.exists())
        saved = r["lastSuccessSummary"]

        self.assertIsNotNone(saved)

        with patch(
            "nas_backup.read_backup_journal",
            side_effect=OSError("Journal unavailable")
        ):
            r = self.collect(self.monitor())

        self.assertEqual(r["lastSuccessSummary"], saved)
        self.assertTrue(r["journalError"])

    def test_failed_write_retried(self):
        monitor = self.monitor()

        with patch(
            "nas_backup.read_backup_journal",
            return_value=self.rows
        ):
            with patch(
                "nas_backup.save_backup_history",
                side_effect=OSError("Write failed")
            ):
                r = self.collect(monitor)

                self.assertTrue(r["historyError"])
                self.assertFalse(self.path.exists())

            monitor.history_checked_at = None

            r = self.collect(monitor)

        self.assertFalse(r["historyError"])
        self.assertTrue(self.path.exists())


    def test_outdated_history(self):
        monitor = self.monitor()

        with patch(
            "nas_backup.read_backup_journal",
            return_value=self.rows
        ):
            result = self.collect(monitor)

        saved = result["lastSuccessSummary"]
        self.assertIsNotNone(saved)

        result = monitor.with_history({
            "state": "idle",
            "lastSuccess": "2026-12-23T09:00:00+00:00"
        })

        self.assertTrue(result["historyOutdated"])
        self.assertIsNone(result["lastSuccessSummary"])

    def test_matching_history_timestamp(self):
        monitor = self.monitor()

        with patch(
            "nas_backup.read_backup_journal",
            return_value=self.rows
        ):
            result = self.collect(monitor)

        saved = result["lastSuccessSummary"]

        result = monitor.with_history({
            "state": "idle",
            "lastSuccess": saved["finishedAt"]
        })

        self.assertFalse(result["historyOutdated"])
        self.assertEqual(
            result["lastSuccessSummary"], saved
        )

    def test_systemd_timestamp(self):
        from nas_backup import success_epoch

        self.assertEqual(
            success_epoch(
                "Tue 2026-12-22 09:24:48 UTC"
            ),
            success_epoch(
                "2026-12-22T09:24:48+00:00"
            )
        )

        self.assertIsNone(success_epoch("n/a"))

    def test_simulation_isolation(self):
        monitor = NasBackupMonitor(
            enabled=True,
            simulate=True,
            history_path=self.path
        )

        with patch(
            "nas_backup.read_backup_journal"
        ) as journal:
            r = self.collect(monitor)

        journal.assert_not_called()
        self.assertIsNone(r["lastSuccessSummary"])
        self.assertFalse(self.path.exists())


if __name__ == "__main__":
    unittest.main(verbosity=2)
