"""UI-005: validate workstation backup telemetry; no I/O or job control."""
from datetime import datetime, timezone
import re

STALE_SECONDS = 120
RUN_STATES = ("running", "completed", "warning", "failed", "interrupted")
FOLDER_STATES = ("queued", "running", "completed", "warning", "failed", "unknown")
COUNTS = ("files_copied", "files_skipped", "files_failed", "bytes_copied")


def require(condition):
    if not condition:
        raise ValueError("Invalid workstation backup telemetry")


def timestamp(value, optional=False):
    if value is None and optional:
        return None
    require(isinstance(value, str) and re.fullmatch(
        r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z", value))
    return datetime.strptime(
        value, "%Y-%m-%dT%H:%M:%SZ"
    ).replace(tzinfo=timezone.utc)


def count(value, maximum=2**53-1):
    require(value is None or (
        type(value) is int and 0 <= value <= maximum
    ))
    return value



# UI-005B: optional read-only transfer activity.
def validate_activity(raw, started, heartbeat, now):
    if not isinstance(raw, dict):
        return None

    try:
        sample = timestamp(
            raw.get("sampled_at"), optional=True
        )
        log_write = timestamp(
            raw.get("last_log_write_at"), optional=True
        )

        speed = raw.get("share_write_mbps")

        if log_write is not None:
            require(started <= log_write <= heartbeat)

        if speed is not None:
            require(type(speed) in (int, float))
            require(0 <= speed <= 100000)
            require(sample is not None)
            require(started <= sample <= heartbeat)

            age = (now - sample).total_seconds()

            if not -60 <= age < STALE_SECONDS:
                speed = None
                sample = None
        else:
            sample = None

        return {
            "share_write_mbps": speed,
            "sampled_at": (
                raw["sampled_at"] if sample else None
            ),
            "last_log_write_at": (
                raw["last_log_write_at"]
                if log_write else None
            ),
        }

    except (ValueError, TypeError, OverflowError):
        return None


def validate_telemetry(data, device_id, folder_names, now=None):
    now = now or datetime.now(timezone.utc)
    require(isinstance(data, dict))
    require(type(data.get("schema_version")) is int
            and data["schema_version"] == 1)
    require(data.get("device_id") == device_id)

    run_id = data.get("run_id")
    require(isinstance(run_id, str)
            and re.fullmatch(r"[A-Za-z0-9_-]{1,64}", run_id))

    mode, status = data.get("mode"), data.get("status")
    require(mode in ("live", "simulation")
            and status in RUN_STATES)

    started = timestamp(data.get("started_at"))
    heartbeat = timestamp(data.get("heartbeat_at"))
    finished = timestamp(data.get("finished_at"), optional=True)
    last_success = timestamp(data.get("last_success_at"), optional=True)
    timestamp(data.get("next_scheduled_at"), optional=True)

    age = (now - heartbeat).total_seconds()

    require(started <= heartbeat and age >= -60)
    require((finished is None) == (status == "running"))

    if finished is not None:
        require(started <= finished <= heartbeat)

    if mode == "live" and status == "completed":
        require(last_success == finished)
    elif last_success is not None:
        require(last_success <= started)

    rows = data.get("folders")
    require(isinstance(rows, list)
            and len(rows) == len(folder_names))

    folders = []

    for name, row in zip(folder_names, rows):
        require(isinstance(row, dict)
                and row.get("name") == name)

        state = row.get("status")
        require(state in FOLDER_STATES)

        code = count(row.get("exit_code"), 255)
        counts = {key: count(row.get(key)) for key in COUNTS}

        if state in ("queued", "running", "unknown"):
            require(code is None
                    and all(v is None for v in counts.values()))

        if code is not None:
            if code >= 8:
                require(state == "failed")
            elif code >= 4:
                require(state in ("warning", "failed"))

        if counts["files_failed"]:
            require(state == "failed")

        if mode == "simulation":
            counts = dict.fromkeys(COUNTS)

        folders.append({
            "name": name,
            "status": state,
            "exit_code": code,
            **counts,
        })

    active = [
        f["name"] for f in folders
        if f["status"] == "running"
    ]

    require(len(active) <= 1)

    current = data.get("current_folder")
    require(current == (active[0] if active else None))

    if status != "running":
        require(not active)

    if status == "completed":
        require(all(f["status"] == "completed" for f in folders))

    if status == "warning":
        require(all(f["status"] in ("completed", "warning")
                    for f in folders))
        require(any(f["status"] == "warning" for f in folders))

    stale = status == "running" and age >= STALE_SECONDS

    return {
        "schema_version": 1,
        "device_id": device_id,
        "run_id": run_id,
        "mode": mode,
        "status": "unavailable" if stale else status,
        "reported_status": status,
        "task_state_mismatch": (
            data.get("task_state_mismatch") is True
            and mode == "live"
            and status == "running"
            and not stale
            and len(active) == 1
        ),
        "activity": (
            validate_activity(
                data.get("activity"),
                started, heartbeat, now
            )
            if mode == "live"
            and status == "running"
            and not stale
            else None
        ),
        "stale": stale,
        "started_at": data["started_at"],
        "heartbeat_at": data["heartbeat_at"],
        "finished_at": data.get("finished_at"),
        "last_success_at": data.get("last_success_at"),
        "next_scheduled_at": data.get("next_scheduled_at"),
        "current_folder": current,
        "folders": folders,
        "bytes_reported": (
            sum(f["bytes_copied"] for f in folders
                if f["bytes_copied"] is not None)
            if any(f["bytes_copied"] is not None
                   for f in folders)
            else None
        ),
        "folders_total": len(folders),
        "folders_completed": sum(
            f["status"] in ("completed", "warning")
            for f in folders
        ),
    }



# UI-005C: summarize validated terminal backup telemetry.
def completed_run_summary(data):
    if (
        data.get("mode") != "live"
        or data.get("simulated")
        or data.get("stale")
        or data.get("status") not in (
            "completed", "warning", "failed", "interrupted"
        )
    ):
        return None

    started = timestamp(data["started_at"])
    finished = timestamp(data["finished_at"])
    folders = data["folders"]

    def total(key):
        values = [f.get(key) for f in folders]
        if not values or any(v is None for v in values):
            return None
        return sum(values)

    return {
        "run_id": data["run_id"],
        "result": data["status"],
        "started_at": data["started_at"],
        "finished_at": data["finished_at"],
        "duration_seconds": int(
            (finished - started).total_seconds()
        ),
        "bytes_copied": total("bytes_copied"),
        "files_copied": total("files_copied"),
        "files_failed": total("files_failed"),
        "folders_completed": data["folders_completed"],
        "folders_total": data["folders_total"],
    }


# UI-005: read-only telemetry collector.
import json
import os
import stat
import tempfile
import threading
from pathlib import Path
from datetime import timedelta

DEVICE_ID = "lenovo-legion-7i"

FOLDERS = (
    "Pictures",
    "Videos",
    "3D-Printing",
    "HueForge",
    "Twitchdprints",
)

STATUS_PATH = Path(
    "/srv/nas/share/.unbound-status/lenovo-legion-7i.json"
)

MAX_STATUS_BYTES = 65536


class WorkstationBackupMonitor:
    def __init__(self, enabled=False, simulate=False,
                 path=STATUS_PATH, history_path=None):
        self.enabled = enabled
        self.simulate = simulate
        self.path = Path(path)

        self.history_path = (
            Path(history_path)
            if history_path is not None else None
        )
        self.history_lock = threading.Lock()

    def unavailable(self):
        return {
            "schema_version": 1,
            "device_id": DEVICE_ID,
            "status": "unavailable",
            "simulated": self.simulate,
            "stale": False,
            "mode": None,
            "current_folder": None,
            "last_success_at": None,
            "next_scheduled_at": None,
            "heartbeat_at": None,
            "folders": [],
            "bytes_reported": None,
            "activity": None,
            "task_state_mismatch": False,
            "folders_total": len(FOLDERS),
            "folders_completed": None,
        }

    def fixture(self, now):
        def stamp(value):
            return value.strftime("%Y-%m-%dT%H:%M:%SZ")

        return {
            "schema_version": 1,
            "device_id": DEVICE_ID,
            "run_id": "sandbox-example",
            "task_state_mismatch": True,
            "activity": {
                "share_write_mbps": 10.9,
                "sampled_at": stamp(now),
                "last_log_write_at": stamp(
                    now - timedelta(seconds=8)
                ),
            },
            "mode": "live",
            "status": "running",
            "started_at": stamp(now - timedelta(minutes=5)),
            "heartbeat_at": stamp(now),
            "last_success_at": stamp(now - timedelta(days=1)),
            "current_folder": "Videos",
            "folders": [
                {
                    "name": name,
                    "status": state,
                    **({"exit_code": 1,
                        "files_copied": 307,
                        "bytes_copied": 1833951035,
                        "files_failed": 0}
                       if index == 0 else {}),
                }
                for index, (name, state) in enumerate(zip(
                    FOLDERS,
                    ("completed", "running", "queued",
                     "queued", "queued")
                ))
            ],
        }


    def with_history(self, result):
        latest = completed_run_summary(result)
        result["latest_run_summary"] = latest

        current_success = (
            latest if latest
            and latest["result"] == "completed"
            else None
        )

        result["last_success_summary"] = current_success
        result["history_error"] = False

        if (
            not self.enabled
            or self.simulate
            or self.history_path is None
        ):
            return result

        with self.history_lock:
            saved = None
            saved_summary = None

            try:
                with self.history_path.open("rb") as f:
                    raw = f.read(MAX_STATUS_BYTES + 1)

                require(len(raw) <= MAX_STATUS_BYTES)

                stored = json.loads(raw.decode("utf-8"))

                require(not stored.get("simulated"))

                saved = validate_telemetry(
                    stored, DEVICE_ID, FOLDERS
                )

                saved_summary = completed_run_summary(saved)

                require(saved_summary is not None)
                require(saved_summary["result"] == "completed")

            except FileNotFoundError:
                pass

            except (OSError, ValueError, TypeError,
                    AttributeError, OverflowError,
                    RecursionError):
                saved = None
                saved_summary = None
                result["history_error"] = True

            if current_success:
                newer = (
                    saved_summary is None
                    or current_success["finished_at"]
                    > saved_summary["finished_at"]
                )

                corrected = (
                    saved_summary is not None
                    and current_success["run_id"]
                    == saved_summary["run_id"]
                    and current_success["finished_at"]
                    == saved_summary["finished_at"]
                    and current_success != saved_summary
                )

                if newer or corrected:
                    temporary = None

                    try:
                        with tempfile.NamedTemporaryFile(
                            mode="w",
                            encoding="utf-8",
                            dir=self.history_path.parent,
                            prefix=".backup-history-",
                            delete=False
                        ) as f:
                            temporary = Path(f.name)
                            json.dump(result, f)
                            f.flush()
                            os.fsync(f.fileno())

                        os.replace(
                            temporary, self.history_path
                        )

                        result["history_error"] = False

                    except (OSError, ValueError):
                        result["history_error"] = True

                    finally:
                        if temporary is not None:
                            try:
                                temporary.unlink(
                                    missing_ok=True
                                )
                            except OSError:
                                pass

                    saved_summary = current_success

            reported = result.get("last_success_at")

            # Never present an older recorded success
            # as the latest known successful run.
            if (
                saved_summary is not None
                and reported is not None
                and reported != saved_summary["finished_at"]
            ):
                saved_summary = None

            result["last_success_summary"] = saved_summary

        return result

    def status(self):
        now = datetime.now(timezone.utc)

        if not self.enabled and not self.simulate:
            return self.unavailable()

        try:
            if self.simulate:
                data = self.fixture(now)
            else:
                flags = os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW
                with os.fdopen(
                    os.open(self.path, flags), "rb"
                ) as stream:
                    require(stat.S_ISREG(
                        os.fstat(stream.fileno()).st_mode
                    ))
                    raw = stream.read(MAX_STATUS_BYTES + 1)

                require(len(raw) <= MAX_STATUS_BYTES)
                data = json.loads(raw.decode("utf-8-sig"))

            result = validate_telemetry(
                data, DEVICE_ID, FOLDERS, now
            )
            result["simulated"] = self.simulate
            return self.with_history(result)

        except (OSError, ValueError, OverflowError,
                RecursionError):
            return self.with_history(self.unavailable())
