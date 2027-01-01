# TwitchdPrints Creator Hub

Private development baseline, V3.1.5. A local-first creator production workspace with project management, structured shots, filming mode, AI planning, calendar, equipment, and YouTube tracking. Not a public-ready or multi-user service.

## Current accepted release

UNBOUND v0.3.2-rc.15 is the current accepted private
production release.

Released December 31, 2026, RC.15 establishes the creator
workflow foundation through production classification,
project default camera presets, previewed bulk camera
assignment and consistent camera settings.

RC.15 retains project Last Modified sorting, equipment
lifecycle management and the UNBOUND brand identity
introduced in earlier releases.

Management mode provides the existing editing workflow.
Studio TV and Studio Tablet provide interactive,
server-enforced read-only access to workspace records
and monitoring dashboards.

Display permissions are not a separate confidentiality
boundary. Tabs within one browser profile share
authentication.

Project sorting and equipment lifecycle features have
passed automated regression, isolated browser testing,
and physical Sandbox acceptance.

Development and browser regression passed after branding
implementation. Branding and centered worksheet footer
acceptance are complete. Final development and browser
regression passed at application checkpoint `508804e`.
RC.14 was integrated through PR #25 and deployed with explicit
approval on December 29, 2026. All ten production UI acceptance
areas passed. Production runtime verification, SQLite integrity
and workspace preservation at cutover were confirmed.
An independent production rollback copy was verified on Lenovo.
RC.14 superseded RC.13 and was subsequently superseded
by RC.15 on December 31, 2026.
Private Alpha readiness remains a separate quality gate.

Optional browser QA can run in an independent Debian
WSL2 environment using synthetic data and the existing
browser runner. WSL2 is not a runtime requirement.

See [browser QA documentation](tests/browser/README.md).
See [RC.14 release notes](docs/releases/v0.3.2-rc.14.md).

## RC.15 — Creator workflow foundation

RC.15 Phase 1A (WF-002) is implemented and Sandbox-accepted
as of December 31, 2026.

Production classification supports Photography, Videography
and Hybrid workflows independently of content format and
project status. Existing unclassified projects remain compatible.

Automated regression, five isolated browser suites, physical
desktop and mobile acceptance, Studio Display acceptance and
final workspace integrity verification passed.

RC.15 Phase 1B (WF-003) implementation, automated
regression and isolated browser acceptance are complete.

Optional project default camera presets populate newly created
manual shots using independent settings snapshots. Existing
shots and individual overrides remain unchanged.

Physical Sandbox acceptance is complete.

RC.15 Phase 1C (WF-004) implementation, isolated browser
acceptance and scoped accessibility validation are complete.

Bulk camera preset assignment supports filling missing settings
or explicitly confirmed replacement, with per-shot previews.
Creative shot information and unselected records are preserved.

Accessible comparisons include explicit Before and After labels,
keyboard operation, readable contrast across all three themes
and responsive layouts without nested preview scrolling.

Physical Sandbox acceptance is complete.

RC.15 Phase 1D (WF-005) implementation, isolated browser
acceptance and scoped accessibility validation are complete.

Camera settings now provide 23 optional shot fields, including
independent ND / VND, Mist and CPL filters, LUT and audio metadata.
Individual shot editing and Filming mode share four semantic
camera settings groups.

Project default snapshots, bulk assignment, previous-shot copy,
structured imports, AI context and printable worksheets use the
expanded settings contract. Legacy production plans remain
compatible.

All 486 automated regression PASS messages and eight isolated
browser suites were recorded successfully. Scoped accessibility
validation passed 24 layout and theme combinations with 1,200
sampled contrast measurements.

All four RC.15 Phase 1 workstreams are Sandbox-accepted
as of December 31, 2026.

Controlled DEV deployment, physical acceptance of the remaining
workflows (23/23), temporary fixture cleanup and final workspace
integrity verification passed.

Historical power warnings remain under monitoring. Replacement
power supply arrival was not required for the controlled DEV
deployment after current health checks passed.

RC.15 was integrated through GitHub PR #27 and deployed
with explicit approval on December 31, 2026.

Production acceptance passed all 15 inspection areas.
All nine changed runtime files were verified against the
merged release. Production workspace revision 347 and its
original checksum remained unchanged throughout cutover
and acceptance.

SQLite integrity, service configuration and backup timer
verification passed. An independent production rollback
archive was verified on Lenovo.

See [RC.15 release notes](docs/releases/v0.3.2-rc.15.md).

## Approved pre-Alpha design initiative

UI-009 — Visual Identity & UX Refinement is approved for
the roadmap. Implementation has not started.

The initiative will establish a consistent, accessible,
cinematic visual design system before progressively
refining creator-facing interfaces.

RC.15 remains the protected production baseline.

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
