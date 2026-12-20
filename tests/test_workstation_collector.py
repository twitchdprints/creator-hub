import json
import os
import tempfile
import unittest

from datetime import datetime, timezone
from pathlib import Path

from workstation_backup import (
    WorkstationBackupMonitor,
    MAX_STATUS_BYTES,
)


class CollectorTests(unittest.TestCase):

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)

        self.path = Path(self.temp.name) / "status.json"

        self.monitor = WorkstationBackupMonitor(
            enabled=True,
            path=self.path
        )

    def test_missing(self):
        self.assertEqual(
            self.monitor.status()["status"], "unavailable"
        )

    def test_valid(self):
        data = self.monitor.fixture(
            datetime.now(timezone.utc)
        )

        data["private_filename"] = "private-test-file"

        self.path.write_text(json.dumps(data))

        result = self.monitor.status()

        self.assertEqual(result["status"], "running")
        self.assertFalse(result["simulated"])
        self.assertEqual(result["folders_completed"], 1)
        self.assertNotIn("private_filename", result)

    def test_malformed(self):
        for raw in (
            b"{broken",
            b"\xff\xfe\xfd",
            b"[]",
            b"null",
        ):
            with self.subTest(raw=raw):
                self.path.write_bytes(raw)

                self.assertEqual(
                    self.monitor.status()["status"],
                    "unavailable"
                )

    def test_oversized(self):
        self.path.write_bytes(
            b"x" * (MAX_STATUS_BYTES + 1)
        )

        self.assertEqual(
            self.monitor.status()["status"], "unavailable"
        )

    def test_symlink_rejected(self):
        target = Path(self.temp.name) / "target.json"

        target.write_text(json.dumps(
            self.monitor.fixture(datetime.now(timezone.utc))
        ))

        self.path.symlink_to(target)

        self.assertEqual(
            self.monitor.status()["status"], "unavailable"
        )

    def test_fifo_rejected(self):
        os.mkfifo(self.path)

        self.assertEqual(
            self.monitor.status()["status"], "unavailable"
        )

    def test_simulation_independent_of_file(self):
        self.path.write_text("invalid")

        result = WorkstationBackupMonitor(
            simulate=True,
            path=self.path
        ).status()

        self.assertTrue(result["simulated"])
        self.assertEqual(result["status"], "running")


if __name__ == "__main__":
    unittest.main(verbosity=2)
