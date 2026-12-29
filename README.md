# TwitchdPrints Creator Hub

Private development baseline, V3.1.5. A local-first creator production workspace with project management, structured shots, filming mode, AI planning, calendar, equipment, and YouTube tracking. Not a public-ready or multi-user service.

## Current release candidate

Unbound v0.3.2-rc.13 is a private development release
candidate introducing the persistent Creator's Assistant
composer (UI-008/UI-008B) and retaining Interactive Studio
Display Mode (UI-004C).

Management mode provides the existing editing workflow.
Studio TV and Studio Tablet provide interactive,
server-enforced read-only access to workspace records
and monitoring dashboards.

Display permissions are not a separate confidentiality
boundary. Tabs within one browser profile share
authentication.

Development regression, isolated browser acceptance,
Sandbox acceptance and physical device visual acceptance
have passed. Production deployment requires explicit
approval. Production is running v0.3.2-rc.13, deployed and accepted December 28, 2026.

Optional Studio browser regression tests are documented
in [tests/browser/README.md](tests/browser/README.md).

See [RC.13 release notes](docs/releases/v0.3.2-rc.13.md).

## Start a fresh sandbox

Requirements: Python 3 (tested on 3.13.5 in the build environment), a modern browser. Node.js is useful for JS syntax checks. No pip dependencies.

From the repository run `bash scripts/create-sandbox.sh`. This creates a separate installation at `~/creator-hub-sandbox` with a prominent development label. It refuses to overwrite an existing directory. Then:

```sh
cd ~/creator-hub-sandbox
umask 077
python3 server.py --set-password
python3 server.py --host 0.0.0.0 --port 8788
```

Use a new sandbox-only password (12+ characters). Visit `http://localhost:8788` on the Pi, or its private LAN IP on another device. HTTP is not encrypted; use only on a trusted private network. Stop the foreground server with Ctrl+C. Do not expose it to the internet. No real API keys are necessary for initial testing. Use synthetic data only. By default, OpenAI, YouTube and external backup destinations are unconfigured; local backups are created in the sandbox data directory. Do not copy production config, databases or credentials. To test live AI later, use a separate API project and opt in to its charges and data sharing.

## Tests

```sh
bash scripts/check.sh
```

The HTTP regression test uses a temporary DB and a mocked OpenAI call. It does not contact OpenAI. It exercises login, consent, conversation persistence, request limits, weekly report, state version checking and local backups. Syntax checks are not browser tests.

## Source and release policy

This baseline was reconstructed from the original V2 release and subsequent V2.1, V3.0, V3.1.x upgrades and hotfixes. It is not a byte-for-byte copy of any live installation. Generic demo data and starter profile replace personalized examples. The application is still branded TwitchdPrints. Runtime data and credentials must never be committed. See SECURITY.md and ROADMAP.md. Review all staged files before committing. No public redistribution license has been selected.

## Synthetic demo fixtures (DEV only)

On `twitchd-dev`, as `devadmin`, stop `creator-hub-dev`, then run `python3 scripts/seed-demo.py` from the source repository and start the service again. This adds synthetic projects, gear, presets, events and channel history to the existing sandbox workspace, without overwriting records. Repeated runs skip existing fixture IDs. The script saves a private local SQLite backup, and does not contact external APIs. Do not use these figures as real analytics.
