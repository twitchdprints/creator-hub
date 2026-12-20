"""UI-006A: read-only Moonraker printer monitoring."""

import copy
import http.client
import json
import math
import threading
import time
from datetime import datetime, timezone


PRINTER_HOST = "192.168.1.179"
PRINTER_PORT = 7125
CACHE_SECONDS = 30
TIMEOUT_SECONDS = 3
MAX_RESPONSE = 65536

INFO_PATH = "/server/info"
STATUS_PATH = (
    "/printer/objects/query?"
    "print_stats&extruder&heater_bed"
    "&display_status&virtual_sdcard"
)


def utc_now():
    return datetime.now(timezone.utc).isoformat()


def number(value):
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)) and math.isfinite(value):
        return value
    return None


def monitor_environment_allowed(
    hostname, root, data_dir, port, simulate_ai, home
):
    host = hostname.split(".")[0]
    root = root.resolve()

    if data_dir.resolve() != (root / "data").resolve():
        return False

    if simulate_ai:
        return (
            host == "twitchd-dev"
            and root == (home / "creator-hub-sandbox").resolve()
            and port == 8788
        )

    return (
        host == "twitchd-nas"
        and root == (
            home / "twitchdprints-creator-hub-v2"
        ).resolve()
        and port == 8787
    )


class MoonrakerMonitor:
    def __init__(self, enabled=False):
        self.enabled = enabled
        self._cache = None
        self._updated = 0
        self._lock = threading.Lock()

    def _get(self, path):
        if path not in (INFO_PATH, STATUS_PATH):
            raise ValueError("Unapproved Moonraker endpoint")

        conn = http.client.HTTPConnection(
            PRINTER_HOST,
            PRINTER_PORT,
            timeout=TIMEOUT_SECONDS,
        )

        try:
            conn.request("GET", path)
            response = conn.getresponse()

            if response.status != 200:
                raise RuntimeError(
                    f"Moonraker HTTP {response.status}"
                )

            body = response.read(MAX_RESPONSE + 1)

            if len(body) > MAX_RESPONSE:
                raise ValueError("Response too large")

            result = json.loads(body)["result"]

            if not isinstance(result, dict):
                raise ValueError("Invalid response")

            return result
        finally:
            conn.close()

    def _collect(self):
        data = {
            "printer_id": "vzbot-330-awd",
            "name": "VZBot 330 AWD",
            "provider": "moonraker",
            "connection": "unknown",
            "state": "unknown",
            "observed_at": utc_now(),
            "nozzle_c": None,
            "nozzle_target_c": None,
            "bed_c": None,
            "bed_target_c": None,
            "progress_percent": None,
            "filename": None,
            "current_layer": None,
            "total_layer": None,
            "message": "",
        }

        if not self.enabled:
            data["connection"] = "disabled"
            return data

        try:
            info = self._get(INFO_PATH)
            data["connection"] = "online"

            if (
                info.get("klippy_connected") is not True
                or info.get("klippy_state") != "ready"
            ):
                data["state"] = str(
                    info.get("klippy_state", "unknown")
                )[:40]
                data["message"] = "Klipper is not ready"
                return data

            status = self._get(STATUS_PATH)["status"]
            stats = status["print_stats"]
            nozzle = status["extruder"]
            bed = status["heater_bed"]
            layers = stats.get("info") or {}

            progress = number(
                status["display_status"].get("progress")
            )

            data.update({
                "state": str(
                    stats.get("state", "unknown")
                )[:40],
                "nozzle_c": number(nozzle.get("temperature")),
                "nozzle_target_c": number(nozzle.get("target")),
                "bed_c": number(bed.get("temperature")),
                "bed_target_c": number(bed.get("target")),
                "filename": str(stats.get("filename") or "")[:512],
                "current_layer": number(layers.get("current_layer")),
                "total_layer": number(layers.get("total_layer")),
                "progress_percent": (
                    round(progress * 100, 1)
                    if progress is not None and 0 <= progress <= 1
                    else None
                ),
            })

            if data["state"] == "error":
                data["message"] = "Printer reports a print error"

        except OSError:
            data["connection"] = "unreachable"
            data["message"] = "Moonraker connection unavailable"

        except (ValueError, KeyError, TypeError, AttributeError, OverflowError,
                RuntimeError, http.client.HTTPException):
            data["connection"] = "unavailable"
            data["message"] = "Moonraker telemetry unavailable"

        return data

    def status(self):
        with self._lock:
            if (
                self._cache is None
                or time.monotonic() - self._updated >= CACHE_SECONDS
            ):
                self._cache = self._collect()
                self._updated = time.monotonic()

            return copy.deepcopy(self._cache)
