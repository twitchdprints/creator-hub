from datetime import datetime, timezone, timedelta
import unittest
from workstation_backup import validate_telemetry

DEVICE = "lenovo-legion-7i"

FOLDERS = (
    "Pictures",
    "Videos",
    "3D-Printing",
    "HueForge",
    "Twitchdprints",
)

NOW = datetime(2026, 12, 20, 4, 1, tzinfo=timezone.utc)


def fixture():
    return {
        "schema_version": 1,
        "device_id": DEVICE,
        "run_id": "test-001",
        "mode": "live",
        "status": "running",
        "started_at": "2026-12-20T04:00:00Z",
        "heartbeat_at": "2026-12-20T04:01:00Z",
        "last_success_at": "2026-12-19T09:00:00Z",
        "current_folder": "Videos",
        "folders": [
            {
                "name": name,
                "status": state,
                **extra,
            }
            for name, state, extra in zip(
                FOLDERS,
                ("completed", "running", "queued", "queued", "queued"),
                (
                    {
                        "exit_code": 1,
                        "files_copied": 307,
                        "files_failed": 0,
                    },
                    {}, {}, {}, {},
                ),
            )
        ],
    }


class WorkstationTelemetryTests(unittest.TestCase):

    def validate(self, data, now=NOW):
        return validate_telemetry(data, DEVICE, FOLDERS, now)

    def test_running(self):
        result = self.validate(fixture())
        self.assertEqual(result["status"], "running")
        self.assertEqual(result["folders_completed"], 1)
        self.assertEqual(result["folders_total"], 5)
        self.assertIsNone(result["folders"][1]["files_copied"])

    def test_stale(self):
        result = self.validate(
            fixture(), NOW + timedelta(seconds=120)
        )
        self.assertEqual(result["status"], "unavailable")
        self.assertTrue(result["stale"])
        self.assertEqual(result["reported_status"], "running")

    def test_completed_live(self):
        data = fixture()
        data.update(
            status="completed",
            current_folder=None,
            finished_at=data["heartbeat_at"],
            last_success_at=data["heartbeat_at"],
        )

        for folder in data["folders"]:
            folder["status"] = "completed"

        self.assertEqual(self.validate(data)["folders_completed"], 5)

        data["last_success_at"] = None

        with self.assertRaises(ValueError):
            self.validate(data)

    def test_simulation(self):
        data = fixture()
        data["mode"] = "simulation"

        result = self.validate(data)

        self.assertIsNone(result["folders"][0]["files_copied"])
        self.assertEqual(
            result["last_success_at"], data["last_success_at"]
        )

        data["last_success_at"] = data["heartbeat_at"]

        with self.assertRaises(ValueError):
            self.validate(data)

    def test_copy_failure_and_warning(self):
        for code in (4, 8, 16):
            with self.subTest(code=code):
                data = fixture()
                data["folders"][0]["exit_code"] = code

                with self.assertRaises(ValueError):
                    self.validate(data)

    def test_invalid_and_private_fields(self):
        for field, value in (
            ("schema_version", True),
            ("device_id", "other"),
            ("heartbeat_at", "invalid"),
            ("current_folder", "Pictures"),
        ):
            with self.subTest(field=field):
                data = fixture()
                data[field] = value

                with self.assertRaises(ValueError):
                    self.validate(data)

        data = fixture()
        data["private_path"] = "secret"
        data["folders"][0]["filename"] = "secret"

        result = self.validate(data)

        self.assertNotIn("private_path", result)
        self.assertNotIn("filename", result["folders"][0])


if __name__ == "__main__":
    unittest.main(verbosity=2)
