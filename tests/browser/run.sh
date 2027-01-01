#!/usr/bin/env bash
set -euo pipefail
umask 077

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"

for cmd in python3 node chromium timeout; do
    command -v "$cmd" >/dev/null
done

run_suite() (
    set -euo pipefail

    SUITE="$1"

    export QA_DIR="$(mktemp -d \
        "${TMPDIR:-/tmp}/unbound-browser-qa.XXXXXX")"

    export PYTHONPATH="$ROOT"

    SERVER_PID=""
    BROWSER_PID=""

    cleanup() {
        for pid in "$BROWSER_PID" "$SERVER_PID"; do
            if [ -n "$pid" ]; then
                kill "$pid" 2>/dev/null || true
                wait "$pid" 2>/dev/null || true
            fi
        done

        echo "QA evidence: $QA_DIR"
    }

    trap cleanup EXIT

    echo "=== $SUITE ==="

    python3 "$ROOT/tests/browser/qa_server.py" \
        > "$QA_DIR/server.log" 2>&1 &

    SERVER_PID=$!

    for i in $(seq 1 100); do
        [ -s "$QA_DIR/server-port" ] && break
        kill -0 "$SERVER_PID"
        sleep 0.2
    done

    test -s "$QA_DIR/server-port"

    export QA_URL="http://127.0.0.1:$(cat "$QA_DIR/server-port")"

    chromium \
        --headless \
        --disable-gpu \
        --disable-background-networking \
        --disable-sync \
        --disable-dev-shm-usage \
        --no-first-run \
        --no-default-browser-check \
        --remote-debugging-address=127.0.0.1 \
        --remote-debugging-port=0 \
        --user-data-dir="$QA_DIR/chromium-profile" \
        about:blank > "$QA_DIR/chromium.log" 2>&1 &

    BROWSER_PID=$!

    for i in $(seq 1 100); do
        [ -s "$QA_DIR/chromium-profile/DevToolsActivePort" ] && break
        kill -0 "$BROWSER_PID"
        sleep 0.2
    done

    test -s "$QA_DIR/chromium-profile/DevToolsActivePort"

    export CDP_PORT="$(head -n 1 \
        "$QA_DIR/chromium-profile/DevToolsActivePort")"

    timeout 240s node --experimental-websocket \
        "$ROOT/tests/browser/$SUITE" \
        2>&1 | tee "$QA_DIR/browser-test.log"

    python3 - "$QA_DIR" <<'PY'
import sys
import json
import sqlite3
from pathlib import Path

root = Path(sys.argv[1])
expected = json.loads(
    (root / 'workspace-before.json').read_text()
)

with sqlite3.connect(
    (root / 'qa.sqlite3').as_uri() + '?mode=ro',
    uri=True
) as db:
    assert db.execute(
        'PRAGMA integrity_check'
    ).fetchone()[0] == 'ok'

    actual = db.execute(
        'SELECT version,data FROM workspace'
    ).fetchone()

    lifecycle = root / 'expected-final-state.json'

    if lifecycle.exists():
        assert actual[0] > expected[0], \
            'Lifecycle test did not advance revision'
        assert json.loads(actual[1]) == json.loads(expected[1]), \
            'Lifecycle test did not restore original content'
        assert json.loads(actual[1]) == json.loads(
            lifecycle.read_text()
        ), 'Final workspace differs from browser expectation'
    else:
        assert list(actual) == expected, \
            'Synthetic workspace unexpectedly changed'

print('PASS: Synthetic workspace preserved')
PY

    echo "PASS: $SUITE"
)

if [ "${1:-}" = "assistant" ]; then
    run_suite assistant_composer_test.js
    exit 0
fi

if [ "${1:-}" = "camera-settings" ]; then
    run_suite camera_settings_test.js
    exit 0
fi

if [ "${1:-}" = "bulk-preset" ]; then
    run_suite bulk_camera_preset_test.js
    exit 0
fi

if [ "${1:-}" = "default-preset" ]; then
    run_suite project_default_preset_test.js
    exit 0
fi

if [ "${1:-}" = "classification" ]; then
    run_suite production_classification_test.js
    exit 0
fi

run_suite studio_functional_test.js
run_suite studio_responsive_test.js
run_suite assistant_composer_test.js
run_suite equipment_lifecycle_test.js

echo "PASS: Optional Studio and Assistant browser acceptance suites"
