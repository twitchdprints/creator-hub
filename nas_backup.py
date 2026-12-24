"""Read-only NAS media backup monitor."""

import os
import re
import time
import threading
import subprocess
import json
import tempfile
from pathlib import Path
from datetime import datetime, timezone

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


BACKUP_FOLDERS = (
    "TwitchdPrints",
    "Video",
    "Backups",
    "Photography",
    "3D-Printing",
)

STATS = re.compile(
    SIZE + r"\s*/\s*" + SIZE
    + r",\s*(\d+%|-),\s*" + SIZE
    + r"/s,\s*ETA\s*([0-9dhms]+|-)"
    + r"(?:\s*\(xfr#(\d+)/(\d+)"
    + r"(?:,[^)]*)?\))?\s*$"
)


def to_bytes(number, unit):
    return int(float(number) * UNITS[unit])


def parse_stats_line(line):
    match = STATS.search(line)

    if not match:
        return None

    a, au, b, bu, percent, c, cu, eta, done, total = (
        match.groups()
    )

    transferred = to_bytes(a, au)
    size = to_bytes(b, bu)
    speed = to_bytes(c, cu)

    return {
        "transferredBytes": transferred,
        "totalBytes": size,
        "percent": round(
            min(100, transferred / size * 100), 2
        ) if size else 0,
        "reportedPercent": (
            int(percent[:-1]) if percent != "-" else None
        ),
        "speedMbps": round(speed * 8 / 1_000_000, 2),
        "eta": eta,
        "filesCompleted": int(done) if done is not None else None,
        "filesTotal": int(total) if total is not None else None,
    }


def parse_progress(text):
    """Extract statistics only from the current rclone process."""

    folders = "|".join(
        re.escape(folder) for folder in BACKUP_FOLDERS
    )

    process = re.search(
        r"\b(\d+)\s+(?:\S*/)?rclone\s+copy\s+"
        r"/srv/nas/share/(" + folders + r")(?=\s|$)",
        text,
    )

    if not process:
        return None

    pid, folder = process.groups()

    for line in reversed(text.splitlines()):
        if f"rclone[{pid}]" not in line:
            continue

        result = parse_stats_line(line)

        if result is not None:
            return {"folder": folder, **result}

    return None



def parse_successful_runs(entries):
    """Summarize complete, individually identified journal runs."""
    runs = {}

    for entry in entries:
        if not isinstance(entry, dict):
            continue

        run_id = entry.get("_SYSTEMD_INVOCATION_ID")
        message = entry.get("MESSAGE")

        if not isinstance(run_id, str) or not re.fullmatch(
            r"[0-9a-f]{32}", run_id
        ):
            continue

        if not isinstance(message, str):
            continue

        runs.setdefault(run_id, []).append(entry)

    summaries = []

    for run_id, rows in runs.items():
        started = None
        finished = None
        folders = []
        current = None
        invalid = False

        for row in rows:
            msg = row["MESSAGE"]

            if msg.startswith("Backup started:"):
                if started is not None:
                    invalid = True
                    break

                started = row.get("__REALTIME_TIMESTAMP")

            elif msg.startswith("Backing up:"):
                if started is None or finished is not None:
                    invalid = True
                    break

                name = msg.split(":", 1)[1].strip()

                if name not in BACKUP_FOLDERS:
                    invalid = True
                    break

                current = {
                    "name": name,
                    "pid": None,
                    "stats": None,
                    "invalid": False,
                }

                folders.append(current)

            elif msg.startswith(
                "Backup completed successfully:"
            ):
                if finished is not None or started is None:
                    invalid = True
                    break

                finished = row.get("__REALTIME_TIMESTAMP")
                current = None

            elif current is not None:
                try:
                    stats = parse_stats_line(msg)
                except (ValueError, OverflowError):
                    current["invalid"] = True
                    continue

                if stats is None:
                    continue

                pid = row.get("_PID")

                if not isinstance(pid, str) or not pid.isdigit():
                    current["invalid"] = True
                    continue

                if current["pid"] not in (None, pid):
                    current["invalid"] = True
                    continue

                current["pid"] = pid
                current["stats"] = stats

        if invalid or started is None or finished is None:
            continue

        if tuple(f["name"] for f in folders) != BACKUP_FOLDERS:
            continue

        try:
            start_us = int(started)
            finish_us = int(finished)

            if finish_us < start_us:
                continue

            start_date = datetime.fromtimestamp(
                start_us / 1000000, timezone.utc
            )

            finish_date = datetime.fromtimestamp(
                finish_us / 1000000, timezone.utc
            )

        except (ValueError, TypeError, OverflowError, OSError):
            continue

        pids = [f["pid"] for f in folders if f["pid"]]

        unique_pids = len(pids) == len(set(pids))

        byte_totals = []
        file_totals = []

        for folder in folders:
            stats = folder["stats"]

            if folder["invalid"] or not stats or not unique_pids:
                byte_totals.append(None)
                file_totals.append(None)
                continue

            zero = (
                stats["transferredBytes"] == 0
                and stats["totalBytes"] == 0
                and stats["speedMbps"] == 0
            )

            complete = (
                stats["reportedPercent"] == 100
                and stats["transferredBytes"]
                    == stats["totalBytes"]
            )

            done = stats["filesCompleted"]
            total = stats["filesTotal"]

            if done is not None and total is not None:
                complete = complete and done == total
                zero = zero and done == total

            if not (zero or complete):
                byte_totals.append(None)
                file_totals.append(None)
                continue

            byte_totals.append(stats["transferredBytes"])

            file_totals.append(
                done if done is not None and done == total
                else None
            )

        def known_total(values):
            return (
                sum(values)
                if all(v is not None for v in values)
                else None
            )

        summaries.append({
            "runId": run_id,
            "result": "completed",
            "startedAt": start_date.isoformat(),
            "finishedAt": finish_date.isoformat(),
            "durationSeconds": (
                finish_us - start_us
            ) // 1000000,
            "bytesCopied": known_total(byte_totals),
            "filesCopied": known_total(file_totals),
            "foldersCompleted": len(folders),
            "foldersTotal": len(BACKUP_FOLDERS),
            "bytesApproximate": True,
            "source": "journal",
        })

    return sorted(
        summaries, key=lambda r: r["finishedAt"]
    )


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



def read_backup_journal(invocation_id=None):
    filters = []

    if invocation_id is not None:
        if not re.fullmatch(r"[0-9a-f]{32}", invocation_id):
            raise ValueError("Invalid invocation ID")

        filters.append(
            "_SYSTEMD_INVOCATION_ID=" + invocation_id
        )

    result = subprocess.run(
        [
            "/usr/bin/journalctl",
            "_SYSTEMD_USER_UNIT=" + SERVICE,
            "_UID=" + str(os.getuid()),
            *filters,
            "--since=7 days ago",
            "--lines=4000",
            "--reverse",
            "--no-pager",
            "--quiet",
            "--output=json",
            "--output-fields=MESSAGE,_PID,_SYSTEMD_INVOCATION_ID",
            "--grep=^(Backup started:|Backing up:|"
            "Backup completed successfully:)|,.*ETA",
        ],
        capture_output=True,
        text=True,
        timeout=4,
        check=True,
    )

    return [
        json.loads(line)
        for line in reversed(result.stdout.splitlines())
        if line.strip()
    ]



def parse_live_journal(entries, invocation_id, now=None):
    """Read recent statistics for the current invocation."""
    if not isinstance(invocation_id, str):
        return None

    if not re.fullmatch(r"[0-9a-f]{32}", invocation_id):
        return None

    now = time.time() if now is None else now

    started = False
    folder = None
    latest = None
    pid = None
    invalid = False

    for row in entries:
        if row.get("_SYSTEMD_INVOCATION_ID") != invocation_id:
            continue

        msg = row.get("MESSAGE")

        if not isinstance(msg, str):
            continue

        if msg.startswith("Backup started:"):
            started = True
            folder = None
            latest = None
            pid = None
            invalid = False

        elif msg.startswith("Backup completed successfully:"):
            return None

        elif msg.startswith("Backing up:"):
            name = msg.split(":", 1)[1].strip()

            folder = (
                name if name in BACKUP_FOLDERS else None
            )

            latest = None
            pid = None
            invalid = False

        elif started and folder:
            try:
                stats = parse_stats_line(msg)

                if stats is None:
                    continue

                stamp = int(
                    row["__REALTIME_TIMESTAMP"]
                ) / 1000000

                current_pid = row.get("_PID")

                if (
                    not isinstance(current_pid, str)
                    or not current_pid.isdigit()
                    or pid not in (None, current_pid)
                ):
                    invalid = True
                    continue

                pid = current_pid

                latest = {
                    "folder": folder,
                    **stats,
                    "sampledAt": stamp,
                }

            except (
                ValueError, TypeError,
                KeyError, OverflowError
            ):
                invalid = True

    if invalid or latest is None:
        return None

    age = now - latest["sampledAt"]

    if not -5 <= age <= 150:
        return None

    return latest



def success_epoch(value):
    if not isinstance(value, str):
        return None

    try:
        parsed = datetime.fromisoformat(value)
        if parsed.tzinfo is not None:
            return parsed.timestamp()
    except (ValueError, OverflowError, OSError):
        pass

    match = re.fullmatch(
        r"(?:[A-Za-z]{3} )?"
        r"(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}) "
        r"(\S+)",
        value
    )

    if not match:
        return None

    date, zone = match.groups()

    try:
        parsed = datetime.strptime(
            date, "%Y-%m-%d %H:%M:%S"
        )

        if zone in ("UTC", "GMT"):
            return parsed.replace(
                tzinfo=timezone.utc
            ).timestamp()

        candidates = set()

        for dst in (0, 1):
            fields = parsed.timetuple()[:8] + (dst,)
            stamp = time.mktime(fields)
            local = time.localtime(stamp)

            if (
                time.strftime(
                    "%Y-%m-%d %H:%M:%S", local
                ) == date
                and time.strftime("%Z", local) == zone
            ):
                candidates.add(stamp)

        if len(candidates) == 1:
            return candidates.pop()

    except (ValueError, OverflowError, OSError):
        pass

    return None


def validate_history(value):
    if not isinstance(value, dict):
        raise ValueError("Invalid NAS history")

    if (
        value.get("result") != "completed"
        or value.get("source") != "journal"
        or value.get("bytesApproximate") is not True
        or not re.fullmatch(
            r"[0-9a-f]{32}", str(value.get("runId"))
        )
    ):
        raise ValueError("Invalid NAS history identity")

    start = datetime.fromisoformat(value["startedAt"])
    finish = datetime.fromisoformat(value["finishedAt"])

    if (
        start.tzinfo is None
        or finish.tzinfo is None
        or finish < start
    ):
        raise ValueError("Invalid NAS history timestamps")

    result = {
        key: value[key]
        for key in (
            "runId", "result", "startedAt", "finishedAt",
            "durationSeconds", "bytesCopied", "filesCopied",
            "foldersCompleted", "foldersTotal",
            "bytesApproximate", "source"
        )
    }

    result["startedAt"] = start.astimezone(
        timezone.utc
    ).isoformat()

    result["finishedAt"] = finish.astimezone(
        timezone.utc
    ).isoformat()

    for key in ("bytesCopied", "filesCopied"):
        n = result[key]

        if n is not None and (
            type(n) is not int or not 0 <= n < 2**53
        ):
            raise ValueError("Invalid NAS metric")

    duration = result["durationSeconds"]

    if (
        type(duration) is not int
        or duration != int((finish - start).total_seconds())
        or result["foldersCompleted"] != len(BACKUP_FOLDERS)
        or result["foldersTotal"] != len(BACKUP_FOLDERS)
    ):
        raise ValueError("Invalid NAS completion summary")

    return result


def save_backup_history(path, summary):
    temporary = None

    try:
        with tempfile.NamedTemporaryFile(
            mode="w",
            encoding="utf-8",
            dir=path.parent,
            prefix=".nas-history-",
            delete=False,
        ) as f:
            temporary = Path(f.name)
            json.dump(summary, f)
            f.flush()
            os.fsync(f.fileno())

        os.replace(temporary, path)

    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)


class NasBackupMonitor:
    def __init__(self, enabled=False, simulate=False,
                 history_path=None, simulation_state="idle"):
        self.enabled = enabled
        self.simulate = simulate

        if simulation_state not in ("idle", "uploading"):
            raise ValueError("Invalid simulation state")

        self.simulation_state = simulation_state
        self.lock = threading.Lock()
        self.cached = None
        self.cached_at = 0
        self.last_success = None

        self.history_path = (
            Path(history_path)
            if history_path is not None else None
        )
        self.history = None
        self.history_checked_at = None
        self.history_state = None
        self.history_error = False
        self.journal_error = False


    def with_history(self, result):
        result["lastSuccessSummary"] = None
        result["historyOutdated"] = False
        result["historyError"] = False
        result["journalError"] = False

        if (
            not self.enabled or self.simulate
            or self.history_path is None
        ):
            return result

        now = time.monotonic()

        refresh = (
            self.history_checked_at is None
            or now - self.history_checked_at >= 120
            or self.history_state != result["state"]
        )

        if refresh:
            self.history_checked_at = now
            self.history_state = result["state"]
            self.history_error = False
            self.journal_error = False
            saved = None

            try:
                with self.history_path.open("rb") as f:
                    raw = f.read(16385)

                if len(raw) > 16384:
                    raise ValueError("History too large")

                saved = validate_history(json.loads(raw))

                if (
                    self.history is None
                    or saved["finishedAt"]
                        > self.history["finishedAt"]
                ):
                    self.history = saved

            except FileNotFoundError:
                pass

            except (
                OSError, ValueError, TypeError,
                KeyError, OverflowError, RecursionError
            ):
                self.history_error = True

            try:
                summaries = parse_successful_runs(
                    read_backup_journal()
                )

                if summaries:
                    latest = validate_history(summaries[-1])

                    newer = (
                        self.history is None
                        or latest["finishedAt"]
                            > self.history["finishedAt"]
                    )

                    if newer:
                        self.history = latest

                    if (
                        saved != self.history
                        or self.history_error
                        or not self.history_path.exists()
                    ):
                        try:
                            save_backup_history(
                                self.history_path, self.history
                            )
                            self.history_error = False

                        except OSError:
                            self.history_error = True

            except (
                OSError, subprocess.SubprocessError,
                ValueError, TypeError, KeyError,
                OverflowError, RecursionError
            ):
                self.journal_error = True

        result["lastSuccessSummary"] = self.history
        result["historyError"] = self.history_error
        result["journalError"] = self.journal_error

        if self.history:
            reported = success_epoch(
                result.get("lastSuccess")
            )

            captured = success_epoch(
                self.history["finishedAt"]
            )

            if (
                reported is not None
                and captured is not None
                and reported > captured + 5
            ):
                result["lastSuccessSummary"] = None
                result["historyOutdated"] = True

            elif (
                not result.get("lastSuccess")
                or (
                    reported is not None
                    and captured is not None
                    and captured > reported
                )
            ):
                result["lastSuccess"] = (
                    self.history["finishedAt"]
                )

        return result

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

            result = self.with_history(result)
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
        if self.simulate and self.simulation_state == "idle":
            return {
                "state": "idle",
                "simulated": True,
                "progress": None,
                "lastSuccess": None,
                "nextRun": "Daily at 02:00 (example schedule)",
                "updatedAt": int(time.time()),
            }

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
            "InvocationID",
        )

        if service.get("LoadState") != "loaded":
            return self.unavailable()

        timer = properties(
            TIMER,
            "ActiveState",
            "NextElapseUSecRealtime",
            "TimersCalendar",
        )

        active = service.get("ActiveState")
        result = service.get("Result")
        progress = None
        live_journal_error = False

        if active in ("activating", "active"):
            state = "running"

            invocation = service.get("InvocationID")

            if invocation and re.fullmatch(
                r"[0-9a-f]{32}", invocation
            ):
                try:
                    progress = parse_live_journal(
                        read_backup_journal(invocation),
                        invocation
                    )
                except (
                    OSError, subprocess.SubprocessError,
                    ValueError, TypeError, KeyError,
                    OverflowError, RecursionError
                ):
                    live_journal_error = True

            if (
                progress
                and progress["totalBytes"] > 0
                and progress["reportedPercent"] != 100
            ):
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

        next_run = None

        if timer.get("ActiveState") == "active":
            reported = timer.get("NextElapseUSecRealtime")

            if reported and reported not in ("n/a", "0"):
                next_run = reported

            elif "OnCalendar=*-*-* 02:00:00" in timer.get(
                "TimersCalendar", ""
            ):
                next_run = (
                    "Daily at 02:00 "
                    "(next occurrence not reported)"
                )

        return {
            "state": state,
            "simulated": False,
            "progress": progress,
            "lastSuccess": self.last_success,
            "nextRun": next_run,
            "liveJournalError": live_journal_error,
            "updatedAt": int(time.time()),
        }
