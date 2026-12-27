# Studio browser acceptance

Optional development-only browser tests for UI-004C.

## Requirements

- Python 3
- Node.js with WebSocket support
  (validated with Node 20.19.2)
- Chromium
- Bash and GNU timeout

Run from the repository root:

    bash tests/browser/run.sh

Each suite starts a fresh synthetic workspace, a loopback
HTTP server with mocked monitoring providers, and an
isolated headless Chromium profile.

No existing Sandbox or Production database, credentials,
browser profile or running service is used.

The runner stops its own test processes and retains the
temporary logs for inspection. Temporary QA directories
may be removed after reviewing the evidence.

The responsive tests cover representative browser viewport
dimensions rather than replacing physical-device testing.

These tests are optional and introduce no application
runtime dependencies.
