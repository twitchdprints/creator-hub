import unittest
from unittest.mock import patch

from klipper_monitor import (
    MoonrakerMonitor,
    INFO_PATH,
    STATUS_PATH,
)

INFO = {
    "klippy_connected": True,
    "klippy_state": "ready",
}

STATUS = {
    "status": {
        "print_stats": {
            "state": "printing",
            "filename": "test.gcode",
            "info": {
                "current_layer": 25,
                "total_layer": 100,
            },
        },
        "extruder": {
            "temperature": 210.5,
            "target": 210,
        },
        "heater_bed": {
            "temperature": 60.2,
            "target": 60,
        },
        "display_status": {
            "progress": 0.25,
        },
    }
}


class KlipperMonitorTests(unittest.TestCase):

    def test_disabled(self):
        monitor = MoonrakerMonitor()
        with patch.object(monitor, "_get") as request:
            self.assertEqual(
                monitor.status()["connection"],
                "disabled",
            )
            request.assert_not_called()

    def test_printing(self):
        monitor = MoonrakerMonitor(enabled=True)
        with patch.object(
            monitor, "_get", side_effect=[INFO, STATUS]
        ) as request:
            result = monitor.status()
            self.assertEqual(result["connection"], "online")
            self.assertEqual(result["state"], "printing")
            self.assertEqual(result["progress_percent"], 25)
            self.assertEqual(result["nozzle_c"], 210.5)
            self.assertEqual(result["bed_c"], 60.2)
            self.assertEqual(result["current_layer"], 25)
            self.assertEqual(result["total_layer"], 100)
            self.assertEqual(request.call_count, 2)

    def test_unreachable(self):
        monitor = MoonrakerMonitor(enabled=True)
        with patch.object(
            monitor, "_get", side_effect=TimeoutError()
        ):
            self.assertEqual(
                monitor.status()["connection"],
                "unreachable",
            )

    def test_not_ready(self):
        monitor = MoonrakerMonitor(enabled=True)
        with patch.object(
            monitor,
            "_get",
            return_value={
                "klippy_connected": False,
                "klippy_state": "shutdown",
            },
        ):
            result = monitor.status()
            self.assertEqual(result["state"], "shutdown")
            self.assertIsNone(result["nozzle_c"])

    def test_malformed(self):
        monitor = MoonrakerMonitor(enabled=True)
        with patch.object(
            monitor, "_get", side_effect=[INFO, {}]
        ):
            self.assertEqual(
                monitor.status()["connection"],
                "unavailable",
            )

    def test_cache(self):
        monitor = MoonrakerMonitor(enabled=True)
        with patch.object(
            monitor, "_get", side_effect=[INFO, STATUS]
        ) as request:
            first = monitor.status()
            second = monitor.status()
            self.assertEqual(first, second)
            self.assertEqual(request.call_count, 2)
            first["state"] = "modified"
            self.assertEqual(
                monitor.status()["state"], "printing"
            )

    def test_cache_expiration(self):
        monitor = MoonrakerMonitor(enabled=True)
        with patch.object(
            monitor, "_get",
            side_effect=[INFO, STATUS, INFO, STATUS]
        ) as request:
            monitor.status()
            monitor._updated -= 31
            monitor.status()
            self.assertEqual(request.call_count, 4)

    def test_unapproved_endpoint(self):
        monitor = MoonrakerMonitor(enabled=True)
        with self.assertRaises(ValueError):
            monitor._get("/printer/restart")


if __name__ == "__main__":
    unittest.main(verbosity=2)
