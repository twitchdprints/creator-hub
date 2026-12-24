import json
import tempfile
import unittest

from pathlib import Path
from datetime import datetime, timezone, timedelta

from workstation_backup import (
    WorkstationBackupMonitor,
    completed_run_summary,
    DEVICE_ID,
    FOLDERS,
)


class HistoryTests(unittest.TestCase):

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)

        self.status = Path(self.tmp.name) / "status.json"
        self.history = Path(self.tmp.name) / "history.json"
        self.now = datetime.now(timezone.utc)

        self.data = {
            "schema_version": 1,
            "device_id": DEVICE_ID,
            "run_id": "completed-test",
            "mode": "live",
            "status": "completed",
            "started_at": self.stamp(-120),
            "finished_at": self.stamp(-60),
            "heartbeat_at": self.stamp(0),
            "last_success_at": self.stamp(-60),
            "current_folder": None,
            "folders": [
                {
                    "name": name,
                    "status": "completed",
                    "exit_code": 1,
                    "bytes_copied": 1000,
                    "files_copied": 2,
                    "files_failed": 0,
                }
                for name in FOLDERS
            ],
        }

    def stamp(self, minutes):
        return (
            self.now + timedelta(minutes=minutes)
        ).strftime("%Y-%m-%dT%H:%M:%SZ")

    def monitor(self, simulate=False):
        return WorkstationBackupMonitor(
            enabled=True,
            simulate=simulate,
            path=self.status,
            history_path=self.history,
        )

    def publish(self):
        self.status.write_text(json.dumps(self.data))
        return self.monitor().status()

    def seed(self):
        return self.publish()["last_success_summary"]

    def test_completed_statistics(self):
        r = self.seed()
        self.assertEqual(r["bytes_copied"], 5000)
        self.assertEqual(r["files_copied"], 10)
        self.assertEqual(r["duration_seconds"], 3600)
        self.assertEqual(r["folders_completed"], 5)
        self.assertTrue(self.history.exists())

    def test_restart_and_missing_telemetry(self):
        saved = self.seed()
        self.status.unlink()
        r = self.monitor().status()
        self.assertEqual(r["status"], "unavailable")
        self.assertEqual(r["last_success_summary"], saved)

    def test_failed_run_preserves_success(self):
        saved = self.seed()

        self.data.update(
            run_id="failed-test",
            status="failed",
            started_at=self.stamp(-30),
            finished_at=self.stamp(-10),
        )

        self.data["folders"][0].update(
            status="failed",
            exit_code=8,
            files_failed=1,
        )

        r = self.publish()

        self.assertEqual(
            r["latest_run_summary"]["result"], "failed"
        )
        self.assertEqual(r["last_success_summary"], saved)

    def test_simulation_cannot_overwrite_history(self):
        self.seed()
        before = self.history.read_bytes()
        r = self.monitor(simulate=True).status()

        self.assertIsNone(r["last_success_summary"])
        self.assertEqual(self.history.read_bytes(), before)

    def test_newer_success_replaces_history(self):
        self.seed()

        self.data.update(
            run_id="new-success",
            started_at=self.stamp(-30),
            finished_at=self.stamp(-10),
            last_success_at=self.stamp(-10),
        )

        r = self.publish()

        self.assertEqual(
            r["last_success_summary"]["run_id"],
            "new-success"
        )

        self.status.unlink()

        self.assertEqual(
            self.monitor().status()
                ["last_success_summary"]["run_id"],
            "new-success"
        )

    def test_missing_metrics_remain_unknown(self):
        self.data["folders"][0]["bytes_copied"] = None
        self.assertIsNone(self.seed()["bytes_copied"])

    def test_corrupt_history_recovery(self):
        self.seed()
        self.history.write_text("invalid json")
        self.status.unlink()

        r = self.monitor().status()
        self.assertTrue(r["history_error"])
        self.assertIsNone(r["last_success_summary"])

        r = self.publish()
        self.assertFalse(r["history_error"])
        self.assertIsNotNone(r["last_success_summary"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
