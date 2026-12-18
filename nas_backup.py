"""Read-only NAS media backup monitor."""

import os
import re
import time
import threading
import subprocess

SERVICE = "twitchd-nas-backup.service"
TIMER = "twitchd-nas-backup.timer"

UNITS = {
    "B": 1,
    "KiB": 1024,
    "MiB": 1024**2,
    "GiB": 1024**3,
    "TiB": 1024**4,
}

SIZE = r"(\d+(?:\.\d+)?)\s*(B|KiB|MiB|GiB|TiB)"

STATS = re.compile(
    SIZE + r"\s*/\s*" + SIZE
    + r",\s*\d+%,\s*" + SIZE
    + r"/s,\s*ETA\s*([0-9dhms]+|-)"
    + r"\s*\(xfr#(\d+)/(\d+)"
)


def to_bytes(number, unit):
    return int(float(number) * UNITS[unit])


def parse_progress(text):
    """Extract statistics only from the current rclone process."""

    process = re.search(
        r"\b(\d+)\s+\S*/rclone\s+copy\s+"
        r"/srv/nas/share/(Video|TwitchdPrints)\b",
        text,
    )

    if not process:
        return None

    pid, folder = process.groups()

    for line in reversed(text.splitlines()):
        if f"rclone[{pid}]" not in line:
            continue

        match = STATS.search(line)

        if not match:
            continue

        a, au, b, bu, c, cu, eta, done, total = match.groups()

        transferred = to_bytes(a, au)
        size = to_bytes(b, bu)
        speed = to_bytes(c, cu)

        return {
            "folder": folder,
            "transferredBytes": transferred,
            "totalBytes": size,
            "percent": round(
                min(100, transferred / size * 100), 2
            ) if size else 0,
            "speedMbps": round(speed * 8 / 1_000_000, 2),
            "eta": eta,
            "filesCompleted": int(done),
            "filesTotal": int(total),
        }

    return None


def run_systemctl(*args):
    return subprocess.run(
        ["/usr/bin/systemctl", "--user", "--no-pager",
         "--full", *args],
        capture_output=True,
        text=True,
        timeout=3,
        env={
            **os.environ,
            "LC_ALL": "C",
            "SYSTEMD_COLORS": "0",
        },
    )


def properties(unit, *names):
    args = [f"--property={name}" for name in names]
    result = run_systemctl("show", unit, *args)

    if result.returncode:
        return {}

    return dict(
        line.split("=", 1)
        for line in result.stdout.splitlines()
        if "=" in line
    )


class NasBackupMonitor:
    def __init__(self, enabled=False, simulate=False):
        self.enabled = enabled
        self.simulate = simulate
        self.lock = threading.Lock()
        self.cached = None
        self.cached_at = 0
        self.last_success = None

    def status(self):
        with self.lock:
            now = time.monotonic()

            if self.cached is not None:
                if now - self.cached_at < 30:
                    return self.cached

            try:
                result = self.collect()
            except (OSError, subprocess.SubprocessError,
                    ValueError, OverflowError):
                result = self.unavailable()

            self.cached = result
            self.cached_at = time.monotonic()
            return result

    def unavailable(self):
        return {
            "state": "unavailable",
            "simulated": False,
            "progress": None,
            "lastSuccess": self.last_success,
            "nextRun": None,
            "updatedAt": int(time.time()),
        }

    def collect(self):
        if self.simulate:
            return {
                "state": "uploading",
                "simulated": True,
                "progress": {
                    "folder": "Video",
                    "transferredBytes": 125 * 1024**3,
                    "totalBytes": 356 * 1024**3,
                    "percent": 35.11,
                    "speedMbps": 37.7,
                    "eta": "14h37m",
                    "filesCompleted": 698,
                    "filesTotal": 1985,
                },
                "lastSuccess": None,
                "nextRun": "Daily at 02:00",
                "updatedAt": int(time.time()),
            }

        if not self.enabled:
            return self.unavailable()

        service = properties(
            SERVICE,
            "LoadState",
            "ActiveState",
            "Result",
            "ExecMainExitTimestamp",
        )

        if service.get("LoadState") != "loaded":
            return self.unavailable()

        timer = properties(
            TIMER,
            "ActiveState",
            "NextElapseUSecRealtime",
        )

        active = service.get("ActiveState")
        result = service.get("Result")
        progress = None

        if active in ("activating", "active"):
            state = "running"
            output = run_systemctl(
                "status", SERVICE, "--lines=120"
            )
            progress = parse_progress(output.stdout)

            if progress:
                state = "uploading"

        elif active == "failed":
            state = "failed"

        elif active == "inactive":
            state = "idle"

            finished = service.get(
                "ExecMainExitTimestamp"
            )

            if result == "success" and finished:
                if finished != "n/a":
                    self.last_success = finished

        else:
            state = "unavailable"

        return {
            "state": state,
            "simulated": False,
            "progress": progress,
            "lastSuccess": self.last_success,
            "nextRun": timer.get(
                "NextElapseUSecRealtime"
            ) if timer.get("ActiveState") == "active" else None,
            "updatedAt": int(time.time()),
        }
