# Changelog

## v0.3.2-rc.15 - December 31, 2026

### Phase 1A — Production classification (WF-002)

- Photography, Videography and Hybrid production types.
- Production classification independent of content format
  and project status.
- Optional classification with legacy project compatibility.
- New manual projects default to Videography and may be
  explicitly left Unclassified.
- Production-aware starter checklists and checklist headings.
- Classification editing preserves existing shots, tasks,
  completion state and project metadata.
- Classification labels in Management and Studio Display.
- Classification-aware project search and printable worksheets.
- Production classification included in AI planning context.
- Existing project archive and read-only protections retained.

### Phase 1A validation

- Full automated regression: 400 PASS messages.
- Dedicated backend and frontend classification regression.
- Five isolated Chromium browser suites passed on Lenovo WSL2.
- Zero reported browser runtime exceptions in final runs.
- Physical desktop and mobile acceptance completed.
- Studio Display functioning confirmed.
- Temporary Sandbox test projects removed.
- Workspace revision advanced from 145 to 159.
- Original workspace content and checksum restored exactly.
- SQLite integrity and all five changed runtime files verified.
- Independent Lenovo rollback archive verified.
- Accepted application checkpoint: `3f31237`.

### Phase 1B — Project default camera presets (WF-003)

- Optional project-level default camera preset.
- Independent snapshots of existing library presets.
- Automatic settings inheritance for new manual shots.
- Individual shot overrides remain independent.
- Explicit default replacement, refresh and removal.
- Existing shots remain unchanged when defaults change.
- Saved snapshots survive library edits and deletion.
- Checklist tasks and AI imports remain unaffected.
- Legacy projects without camera defaults remain compatible.
- Existing archive and read-only protections retained.

### Phase 1B validation

- Dedicated backend regression: 20/20.
- Dedicated frontend regression: 20/20.
- Full automated regression: 420 PASS messages.
- Six isolated Chromium browser suites passed.
- Zero reported browser runtime errors.
- Original synthetic workspace restored exactly.
- Responsive layout checks passed at 1440, 1024, 768
  and 390 CSS pixels.
- Desktop and mobile screenshot inspection completed.
- Implementation checkpoint: `596d070`.
- Browser acceptance checkpoint: `1d83cab`.
- Physical Sandbox acceptance subsequently completed.

### Phase 1C — Bulk camera preset assignment (WF-004)

- Apply saved camera presets to multiple selected shots.
- Fill missing technical settings by default.
- Explicitly confirmed replacement of applicable settings.
- Per-shot Before and After preview required before saving.
- Preview invalidated when selection, preset or method changes.
- Empty preset values never erase existing settings.
- Cancelled, rejected and no-change operations do not save.
- Shot descriptions, completion, ordering, lighting, movement
  and duration remain protected.
- Existing bulk completion and deletion remain available.
- Checklist tasks, project defaults and unselected shots preserved.
- Accessible comparison layout without nested preview scrolling.

### Phase 1C validation

- Dedicated engine regression: 24/24.
- Dedicated preview and integration regression: 20/20.
- Full automated regression: 464 PASS messages.
- Seven isolated browser suites passed across validation runs.
- Desktop and mobile visual acceptance completed.
- Responsive checks passed at 1440, 1024, 768 and 390px.
- All 114 sampled text contrast measurements passed.
- Minimum contrast: Light 6.92:1, Dark 7.36:1, Dim 5.85:1.
- Enter and Space keyboard activation verified.
- Visible 3px keyboard focus outline verified.
- Expansion controls measured at 45px; Preview button at 44px.
- Original synthetic workspace restored exactly.
- Zero reported browser runtime errors.
- Implementation checkpoint: `9cb0eb1`.
- Browser and accessibility checkpoint: `7c51290`.
- Physical Sandbox acceptance subsequently completed.

### Phase 1D — Camera settings consistency (WF-005)

- Unified 23-field shot camera settings contract.
- Independent ND / VND, Mist and CPL filter settings.
- LUT and audio metadata supported throughout shot workflows.
- Expanded project default snapshots and bulk preset assignment.
- Existing shot descriptions and creative settings protected.
- Four semantic groups in individual and Filming mode editors.
- Previous-shot technical settings copy includes expanded fields.
- Legacy plain descriptions and structured imports remain supported.
- Structured shot imports accept 8–24 columns.
- Camera settings included in printable worksheets and AI context.
- Camera Library bulk importer uses the expanded field schema.
- Camera settings remain optional descriptive metadata.

### Phase 1D validation

- Full automated regression: 486 PASS messages.
- Dedicated WF-005 compatibility regression: 16/16.
- Expanded WF-003 regression: 45/45.
- Expanded WF-004 regression: 48/48.
- Eight isolated browser suites passed across validation runs.
- Both grouped camera editors passed functional acceptance.
- All 24 viewport, theme and editor combinations passed.
- All 1,200 sampled text contrast measurements passed.
- Minimum contrast: Light 12.22:1, Dark 10.65:1, Dim 7.42:1.
- Minimum camera input height: 46 CSS pixels.
- Keyboard Tab traversal and visible 3px focus verified.
- Zero horizontal overflow within camera groups.
- No nested camera-group scrolling.
- Thirteen screenshots captured; four reviewed visually.
- Original synthetic workspaces preserved.
- Zero reported browser runtime errors.
- Implementation checkpoint: `25b60f5`.
- Physical Sandbox acceptance subsequently completed.

### RC.15 final Sandbox acceptance

- Controlled DEV deployment completed December 31, 2026.
- Eight changed runtime files installed and checksum-verified.
- Independent Lenovo rollback archive verified.
- Physical acceptance of remaining workflows: 23/23.
- All four approved Phase 1 workstreams Sandbox-accepted.
- Temporary test records removed.
- Workspace revision advanced from 159 to 161.
- Original workspace records preserved after expected CPL
  normalization and project modification metadata changes.
- Zero unexpected workspace differences.
- SQLite integrity, HTTP readiness and filesystem health passed.
- Production deployment remains subject to explicit approval.

### Development status

- Phase 1A Sandbox acceptance complete December 31, 2026.
- Phase 1B implemented and browser-accepted December 31, 2026.
- Phase 1B physical Sandbox acceptance complete.
- Phase 1C implemented and browser-accepted December 31, 2026.
- Phase 1C physical Sandbox acceptance complete.
- Phase 1D implemented and browser-accepted December 31, 2026.
- Phase 1D physical Sandbox acceptance complete.
- All four approved Phase 1 workstreams have completed isolated
  implementation and browser acceptance.
- RC.15 supersedes RC.14 as the accepted production release.

### Production acceptance

- Integrated through GitHub PR #27; both checks passed.
- Production merge checkpoint: `a705ae5`.
- Controlled production deployment completed December 31, 2026.
- All nine changed runtime files installed and verified.
- Independent Lenovo production rollback verified.
- Production UI acceptance: 15/15.
- No production issues reported during acceptance.
- Production workspace revision remained 347.
- Exact original workspace content and checksum preserved.
- SQLite integrity passed.
- Service configuration unchanged.
- NAS backup timer remained active.
- No production throttling flags or filesystem errors.
- Private Alpha readiness remains a separate quality gate.

See [RC.15 release notes](docs/releases/v0.3.2-rc.15.md).

## v0.3.2-rc.14 - December 29, 2026

### Project workflow

- Last Modified sorting, newest modified projects first.
- Existing default and manual project ordering preserved.
- Server-managed project modification metadata.
- Shot and checklist changes update modification timestamps.
- Legacy projects without timestamps remain compatible.
- Backup restoration preserves historical timestamp metadata.

### Equipment lifecycle (EQ-001)

- Archive and restore equipment without losing its identity.
- Active, Archived and All inventory filters.
- Complete equipment metadata preserved during retirement.
- Archived equipment excluded from available AI gear context.
- Separate active and lifetime investment totals.
- Explicit, protected permanent deletion of archived records.
- Historical reference checks before permanent deletion.
- Category protections for archived equipment.
- Server-enforced read-only Studio Display permissions.

### Branding

- New tagline: Create without boundaries.
- Application and printable production worksheet footers updated.
- Application release identifier updated to v0.3.2-rc.14.
- Existing accessibility philosophy retained.
- Centered printable worksheet footer.

### Validation

- Project sorting passed physical Sandbox acceptance.
- Equipment lifecycle passed all ten physical acceptance criteria.
- Full automated regression passed before final branding updates.
- All four isolated Chromium suites passed on Lenovo Debian WSL2.
- Zero reported browser runtime exceptions.
- Synthetic workspace preservation verified.
- Sandbox equipment baseline restored exactly after acceptance.
- SQLite integrity verified; workspace revision advanced 138 to 145
  with no remaining changes to workspace content.

### Release status

- Post-branding development and browser regression passed.
- Branding acceptance: 6/6.
- Centered worksheet footer acceptance: 4/4.
- Final development regression passed after worksheet refinement.
- Final Lenovo browser regression: 4/4 passed at `508804e`.
- All eight changed Sandbox runtime files verified.
- PR #25 merged; accepted release source verified at `a08cbc7`.
- Explicit production deployment approval received.
- Controlled production deployment completed December 29, 2026.
- All eight production runtime files verified.
- All ten production UI acceptance areas passed.
- Independent Lenovo production rollback copy checksum verified.
- Workspace revision 344 preserved exactly during cutover.
- Post-acceptance revision 345; only Projects content changed.
- Project, equipment, event and conversation counts retained.
- Final SQLite integrity, HTTP health and power checks passed.
- Klipper monitoring configuration preserved.
- RC.14 supersedes RC.13 as the accepted production baseline.
- Live AI requests, actual PDF printing and reachable printer
  telemetry were not retested during production acceptance.

See [RC.14 release notes](docs/releases/v0.3.2-rc.14.md).

## v0.3.2-rc.13 - December 28, 2026

### Creator's Assistant (UI-008 / UI-008B)

- Unified conversation workspace with persistent follow-up composer.
- Chronological conversation presentation by default, with
  existing user preferences preserved.
- Automatic scrolling to new responses and reading-position preservation.
- Character counter, request status and duplicate submission protection.
- Failed-request draft recovery and unsaved-response protection.
- Collapsible usage, saved conversations and request configuration.
- Compact action buttons and consistent panel spacing.
- Responsive desktop, tablet and mobile composer layouts.
- Existing consent, project isolation and import safeguards retained.

### Validation

- Full automated regression suite passed.
- All three Chromium browser acceptance suites passed.
- Zero reported browser runtime exceptions.
- Synthetic workspace integrity and preservation verified.

### Production acceptance

- Deployed and accepted December 28, 2026.
- Pull request #23; merge commit `12d255e`.
- All seven production acceptance criteria passed.
- Equipment Clear Filter functionality verified.
- Four static runtime files deployed and checksum verified.
- Workspace revision 343 and content checksum preserved.
- SQLite integrity verified.
- No service restart, database migration or new dependencies.
- Verified application rollback and database snapshots retained.

See [RC.13 release notes](docs/releases/v0.3.2-rc.13.md).

## v0.3.2-rc.12 - December 25, 2026

### Added
- UI-004C: Interactive Studio Display Mode.
- Management, Studio TV and Studio Tablet sign-in choices.
- Server-enforced read-only Display permissions.
- Collapsible Studio navigation.
- Read-only project, calendar, equipment, analytics,
  printing and filming schedule views.
- Automatic Studio Overview refresh every 30 seconds.

### Improved
- Cross-tab authentication and reauthentication protection.
- WF-001 save recovery during session changes.
- Read-only interface wording and navigation accessibility.
- Read-only calendar detail dialogs and date-tile presentation.
- Studio equipment filtering and investment summaries.
- Responsive navigation alignment and unified Studio toolbar.
- Compact TV dashboard spacing with preserved typography.

### Validation
- Complete automated regression suite passed.
- Empty and populated Chromium workspace acceptance passed.
- Real cross-tab authentication tests passed.
- Actual automatic refresh verified.
- No workspace mutations during read-only acceptance.
- No database schema migration or new runtime dependencies.

### Release status
- Sandbox and physical device acceptance completed
  December 27, 2026.
- Final regression and workspace integrity checks passed.
- RC.12 was subsequently deployed to production.
- Live RC.12 was verified before the December 28 RC.13 cutover.
- Superseded in production by RC.13.

See [RC.12 release notes](docs/releases/v0.3.2-rc.12.md).


## v0.3.2-rc.4 - December 19, 2026

### Added
- UI-003: Configurable automatic Overview refresh.
- Browser-local refresh preferences: Off, 30, 60, 120
  or 300 seconds.
- Visible last-refreshed timestamp.
- Automatic refresh disabled by default.

### Improved
- UI-001: Remove curved active navigation shadows while
  preserving selection visibility and keyboard focus.
- UI-002: Verify existing clickable Overview cards and
  add permanent navigation regression protection.
- Protect automatic refresh against concurrent saves,
  stale responses, open dialogs and active editing.
- Retain dashboard data during temporary connection
  failures and retry automatically.
- Preserve independent NAS backup monitoring.

### Validation
- UI-001 sandbox acceptance: 10/10.
- UI-002 sandbox acceptance: 13/13.
- UI-003 sandbox acceptance: 16/16.
- Total targeted sandbox acceptance: 39/39.
- Full automated regression suite and feature CI passed.
- No database migrations, backend changes or new
  dependencies.
- No additional paid AI or YouTube API requests.

### Release status
- Private Alpha release candidate.
- Production and TV acceptance pending.
- Automatic software-version reload remains a future
  improvement.

## v0.3.2-rc.3 - December 18, 2026

### Fixed
- CAL-003B: Respect explicitly selected calendar event categories.
- Remove legacy title-based Rest / Recovery classification override.
- Ensure calendar colors and filters reflect saved categories.

### Validation
- Full automated regression suite passed.
- Targeted desktop and mobile sandbox acceptance: 10/10.
- No database migration or configuration changes required.

## v0.3.2-rc.2 - December 18, 2026

Private Alpha release candidate.

### Identity and appearance
- Unbound branding and creator-focused visual identity.
- Light, Dark, Dim and system appearance preferences.
- Persistent appearance settings and improved navigation.
- Clickable Overview dashboard summary cards.

### Creator workflows
- Project-aware Creator's Assistant conversations.
- Improved conversation history and project isolation.
- AI response truncation detection and import protection.
- Offline AI simulation and demonstration fixtures.
- Improved structured shot editing and mobile usability.
- Manual workflows remain available without AI.

### Calendar
- Direct calendar event creation and date selection.
- Optional project association and visible project labels.
- Event editing, rescheduling and deletion.
- Consistent calendar dialog footer actions.
- Category colors preserved across appearance modes.

### Equipment
- Optional equipment purchase costs.
- Automatic category subtotals and investment totals.
- Recorded, missing and zero-cost filters.

### Infrastructure and reliability
- Read-only NAS backup monitoring.
- Asset fingerprinting and cache invalidation.
- Improved SQLite connection lifecycle management.
- API test socket resource cleanup.
- Corrected development sandbox bootstrap.
- Expanded automated regression coverage and GitHub CI.

### Validation
- Desktop and mobile acceptance testing completed.
- All four identified calendar defects resolved.
- Calendar creation, rescheduling and deletion verified.
- Calendar colors verified across three appearance modes
  on desktop and mobile.
- Full automated regression suite passed before release
  metadata preparation.

### Release status
- Pre-release software, not a stable public release.
- Production deployment requires backup and verification.
- External Alpha access requires separate workspace
  isolation and security validation.

### Versioning
New releases adopt pre-1.0 version numbering.
Historical version identifiers and Git tags are retained.
Version 1.0.0 is reserved for the first stable public release.


## 3.1.5 — reconstructed development baseline
- V3.0: workspace-aware AI, consent, usage limits, reports and approvals.
- V3.1 phases 1–3: formatted responses, creator profile, saved conversations, cost estimates, production plan approval, calendar and structured shots.
- V3.1.4: calendar colors, rest categories, filters, worksheets, filming mode, bulk controls and reordering; includes calendar and filming edit hotfixes.
- V3.1.5: expanded camera fields, preset application, previous-shot copying and structured imports.
- Repository preparation: generic starter examples, relative AI setup path, separate sandbox launcher, private-data exclusions and regression test.

Reconstructed source; verify against actual behavior before tagging a stable release.
