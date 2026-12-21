import unittest
from datetime import datetime, timezone, timedelta

from workstation_backup import (
    WorkstationBackupMonitor,
    validate_telemetry,
    DEVICE_ID,
    FOLDERS,
)


class ActivityTests(unittest.TestCase):

    def setUp(self):
        self.now = datetime.now(
            timezone.utc
        ).replace(microsecond=0)

        self.monitor = WorkstationBackupMonitor(
            simulate=True
        )
        self.data = self.monitor.fixture(self.now)

    def validate(self, now=None):
        return validate_telemetry(
            self.data, DEVICE_ID,
            FOLDERS, now or self.now
        )

    def test_legacy_compatibility(self):
        self.data.pop("activity")
        result = self.validate()
        self.assertEqual(result["status"], "running")
        self.assertIsNone(result["activity"])

    def test_valid_activity(self):
        result = self.validate()
        self.assertEqual(
            result["activity"]["share_write_mbps"], 10.9
        )

    def test_zero_speed(self):
        self.data["activity"]["share_write_mbps"] = 0
        self.assertEqual(
            self.validate()["activity"]["share_write_mbps"],
            0
        )

    def test_invalid_speed(self):
        for value in (
            -1, float("inf"), float("nan"),
            True, "10.9"
        ):
            with self.subTest(value=value):
                self.data["activity"]["share_write_mbps"] = value
                result = self.validate()
                self.assertIsNone(result["activity"])
                self.assertEqual(result["status"], "running")

    def test_stale_heartbeat(self):
        result = self.validate(
            self.now + timedelta(seconds=121)
        )
        self.assertEqual(result["status"], "unavailable")
        self.assertIsNone(result["activity"])

    def test_stale_speed_sample(self):
        self.data["activity"]["sampled_at"] = (
            self.now - timedelta(seconds=121)
        ).strftime("%Y-%m-%dT%H:%M:%SZ")

        result = self.validate()["activity"]
        self.assertIsNone(result["share_write_mbps"])
        self.assertIsNotNone(result["last_log_write_at"])

    def test_dry_run_protection(self):
        self.data["mode"] = "simulation"
        self.assertIsNone(self.validate()["activity"])

    def test_private_fields_not_exposed(self):
        self.data["activity"]["private_path"] = "private"
        self.assertNotIn(
            "private_path", self.validate()["activity"]
        )


    def test_task_state_mismatch(self):
        self.data["task_state_mismatch"] = True
        result = self.validate()
        self.assertTrue(result["task_state_mismatch"])
        self.assertEqual(result["status"], "running")
        self.assertEqual(result["current_folder"], "Videos")

    def test_legacy_task_state(self):
        self.data.pop("task_state_mismatch", None)
        self.assertFalse(
            self.validate()["task_state_mismatch"]
        )

    def test_invalid_task_state(self):
        for value in (False, None, 1, "true", [], {}):
            with self.subTest(value=value):
                self.data["task_state_mismatch"] = value
                self.assertFalse(
                    self.validate()["task_state_mismatch"]
                )

    def test_stale_task_state(self):
        self.assertFalse(self.validate(
            self.now + timedelta(seconds=121)
        )["task_state_mismatch"])

    def test_simulated_backup_mode(self):
        self.data["mode"] = "simulation"
        self.assertFalse(
            self.validate()["task_state_mismatch"]
        )

    def test_terminal_task_state(self):
        self.data["status"] = "interrupted"
        self.data["finished_at"] = self.data["heartbeat_at"]
        self.data["current_folder"] = None
        self.data["folders"][1]["status"] = "unknown"
        self.assertFalse(
            self.validate()["task_state_mismatch"]
        )

    def test_no_active_folder(self):
        self.data["current_folder"] = None
        self.data["folders"][1]["status"] = "queued"
        self.assertFalse(
            self.validate()["task_state_mismatch"]
        )

    def test_unavailable_task_state(self):
        self.assertFalse(
            self.monitor.unavailable()["task_state_mismatch"]
        )

    def test_sandbox_mismatch_fixture(self):
        result = self.monitor.status()
        self.assertTrue(result["simulated"])
        self.assertTrue(result["task_state_mismatch"])

    def test_sandbox_label(self):
        result = self.monitor.status()
        self.assertTrue(result["simulated"])
        self.assertIsNotNone(result["activity"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
