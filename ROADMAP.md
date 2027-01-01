# Roadmap

## Current development direction

- v0.3.2-rc.15: current accepted production baseline,
  including production classification, project default presets,
  bulk camera preset assignment and camera settings consistency.
  Deployed and accepted December 31, 2026; all 15 production
  acceptance areas passed with exact workspace preservation.
- v0.3.2-rc.14: previous accepted production baseline,
  including project Last Modified sorting, equipment lifecycle
  management and updated branding. Deployed and accepted
  December 29, 2026; ten production UI acceptance areas passed.
- v0.3.2-rc.13: previous accepted production baseline,
  introducing the persistent Creator's Assistant composer.

- v0.3.2-rc.4: navigation polish, Overview card
  regression protection and automatic dashboard refresh.
  Sandbox acceptance complete; production QA pending.
- v0.3.2-rc.3: calendar category maintenance correction.
- v0.3.2-rc.2: workflow stabilization and release validation.
- Private Alpha: independent tester environments, onboarding,
  security validation and open feedback.
- Future: equipment Favorites and consistent modal actions.
- Future: equipment-aware production planning, notebook
  and voice capture workflows.
- Future: post-production exports, CapCut and DaVinci
  Resolve handoff, publishing workflows and previews.
- Future: evaluate read-only Bambu Farm monitoring and
  Home Assistant integration.
- Continue improving accessibility, creator autonomy,
  optional AI and manual workflow parity.
- v1.0.0: stable public release, subject to validation,
  security, privacy and operational readiness.

Future features are not committed to specific release dates.

## RC.15 — Creator workflow foundation

Status: Implemented, Sandbox-accepted and production-accepted.
All four Phase 1 workstreams completed December 31, 2026.
RC.15 is the accepted production baseline.
Private Alpha readiness remains a separate quality gate.

### Phase 1A — WF-002: Production classification

Status: Implemented and Sandbox-accepted.

- Support Photography, Videography and Hybrid production.
- Keep production classification independent of content
  format and existing project status.
- Preserve legacy projects without inferred classification.
- Provide production-aware starter checklists.
- Preserve existing project content during reclassification.
- Retain archive and Studio Display permission protections.
- Automated regression, browser QA and physical acceptance
  completed.
- Final workspace integrity and exact content preservation
  verified at revision 159.

### Phase 1B — WF-003: Project default camera presets

Status: Implemented and isolated browser-accepted.
Physical Sandbox acceptance complete.

- Implementation checkpoint: `596d070`.
- Browser acceptance checkpoint: `1d83cab`.
- Dedicated regression: 40/40 tests.
- Full automated regression: 420 PASS messages.
- All six isolated browser suites passed.
- Desktop and mobile screenshot inspection completed.
- Saved project defaults are independent snapshots.
- Library edits and deletion do not alter saved defaults.
- Checklist tasks and AI imports do not inherit defaults.
- Controlled DEV deployment and physical acceptance complete.

- Optional project-level default camera preset.
- Reuse the existing saved camera preset library.
- Populate applicable settings for newly created manual shots.
- Preserve individual shot overrides.
- Default changes affect future shots only.
- Historical shot settings remain independent of library
  preset changes or removal.
- Camera settings remain optional.

### Phase 1C — WF-004: Bulk preset assignment

Status: Implemented, isolated browser-accepted and scoped
accessibility validation complete.
Physical Sandbox acceptance complete.

- Implementation checkpoint: `9cb0eb1`.
- Browser and accessibility checkpoint: `7c51290`.
- Dedicated regression: 44/44 tests.
- Full automated regression: 464 PASS messages.
- Seven isolated browser suites passed.
- Desktop and mobile visual acceptance complete.
- Light, Dark and Dim sampled contrast checks passed.
- Native Enter and Space activation verified.
- Accessible Before and After comparisons.
- Controlled DEV deployment and physical acceptance complete.

- Extend existing bulk shot selection and management.
- Support filling missing technical settings.
- Support explicitly confirmed replacement of applicable
  technical settings.
- Preview affected shots and settings before applying.
- Preserve shot descriptions, completion state, ordering,
  lighting, movement and duration.

### Phase 1D — WF-005: Camera settings consistency

Status: Implemented, isolated browser-accepted and scoped
accessibility validation complete.
Physical Sandbox acceptance complete.

- Implementation checkpoint: `25b60f5`.
- Full automated regression: 486 PASS messages.
- Dedicated compatibility regression: 16/16 tests.
- Expanded WF-003 and WF-004 regression: 93/93 tests.
- Eight isolated browser suites passed.
- Unified 23-field shot camera settings contract.
- Project default snapshots support 19 applicable settings.
- Independent ND / VND, Mist and CPL fields.
- LUT and audio metadata included in supported shot workflows.
- Four semantic camera groups in individual and Filming editors.
- Legacy plain descriptions and 8–24-column imports supported.
- Printable worksheets and AI context aligned.
- All 24 measured editor, viewport and theme combinations passed.
- All 1,200 sampled text contrast measurements passed.
- Minimum camera input height: 46 CSS pixels.
- Keyboard Tab traversal and visible 3px focus verified.
- Controlled DEV deployment and physical acceptance complete.

Potential future usability refinements:

- Persistent Filming mode save and discard controls.
- Optional collapsible camera settings groups.
- Broader physical accessibility and print pagination validation.

These refinements are not additional authorized implementation
scope for the current checkpoint.

### Constraints and deferred refinements

- Manual workflows remain available without AI.
- Preserve existing project status and archival semantics.
- No mandatory camera settings or new external integrations.
- Production-aware capture terminology remains a future
  refinement.
- Review explicit Unclassified support for new AI-created
  projects; current AI creation requires a valid classification.
- Broader onboarding and accessibility validation remain
  required before Private Alpha.
- Production deployment requires explicit approval.

## UI-009 — Visual Identity & UX Refinement

Status: Approved pre-Alpha initiative, December 31, 2026.
Implementation has not started.
No release version assigned.

### Design direction

Professional, cinematic, minimal and accessible.

- Establish a reusable UNBOUND design system.
- Refine the signature purple, black, gray and white palette.
- Strengthen typography, visual hierarchy and section headings.
- Standardize recognizable, consistent line iconography.
- Introduce camera-inspired technical parameter displays.
- Prototype collapsible settings groups with live summaries.
- Reduce unnecessary mobile scrolling and keyboard activation.
- Refine project cards, production indicators and dashboards.
- Evaluate persistent Filming mode save and discard controls.
- Maintain a consistent identity across Light, Dark and Dim.

### Design constraints

- Functionality takes priority over decoration.
- Preserve accepted workflows, records and data structures.
- Preserve manual workflow parity and optional AI.
- Avoid unnecessary gradients, animations and visual clutter.
- Maintain readable contrast, visible focus and touch targets.
- Preserve Studio Display read-only protections.
- No new external integrations required by this initiative.
- Exact palette, typography and component choices require
  design and accessibility acceptance.

### Implementation sequence

1. Audit the current interface and establish design tokens.
2. Create reusable component and interaction specifications.
3. Prototype the individual shot camera settings editor.
4. Review and explicitly approve the visual direction.
5. Implement approved components in isolated development.
6. Progressively refine related creator interfaces.
7. Complete automated, accessibility and physical acceptance.
8. Obtain separate production deployment approval.

RC.15 remains frozen as the accepted production baseline.
Roadmap approval does not authorize immediate runtime changes.

## Accessibility acceptance gate

Accessibility and readability are release acceptance requirements
for new and modified UNBOUND interfaces.

- Meaningful labels, clear typography and readable hierarchy.
- Target at least 4.5:1 contrast for normal text.
- Important information must not depend exclusively on color.
- Verify Light, Dark and Dim theme compatibility.
- Keyboard-operable controls and logical focus navigation.
- Visible keyboard focus indicators.
- Target at least 44 CSS pixels for primary touch controls.
- Natural text wrapping and accessible scrolling.
- Avoid unnecessary nested scrolling and horizontal clipping.
- Verify desktop, tablet and mobile responsive layouts.
- Preserve manual workflow parity and creator autonomy.
- Record automated measurements, visual inspection and
  applicable physical device acceptance.
- Document unresolved accessibility limitations explicitly.

Scoped feature validation does not establish full WCAG compliance.
Broader screen-reader, keyboard traversal, zoom and physical
accessibility validation remain required before Private Alpha.

## Historical roadmap

The following roadmap is retained for historical reference.
Its version labels are superseded by the pre-1.0 convention.


- V3.1.x: stabilize current workflows, verify browser behavior and upgrade safety.
- V3.2: post-production workspace, SRT exports, editing references, footage organization. Native CapCut integration subject to supported interfaces.
- V3.3: generic onboarding, branding, creator profiles.
- V3.4: mobile and accessibility refinements.
- V4: private beta after security and privacy review.
- V5: public release subject to product validation, security, licensing and operational readiness.

Use main for accepted baselines and develop for sandbox work. Do not deploy untested changes to production.

## UI-004C — Interactive Studio Display Mode

Status: Implemented and Sandbox-accepted in v0.3.2-rc.12.
Physical TV and tablet visual acceptance completed December 27,
2026. RC.12 was subsequently deployed to production and
superseded by RC.13 on December 28, 2026.
Automated regression and isolated browser acceptance passed.

Remaining acceptance:
- Sandbox deployment and functional verification.
- Studio TV layout at 165% scaling.
- Galaxy Tab S9 FE interaction and layout.
- Live telemetry verification.
- Explicit production deployment approval.

Deferred beyond RC.12:
- Persistent Assistant conversation composer.
- Project last-modified sorting.
- Broader pre-Alpha onboarding and interface refinement.
- Additional printer integrations.


## UI-008 / UI-008B — Creator's Assistant

Status: Production deployed and accepted in v0.3.2-rc.13.
Automated regression, isolated browser acceptance and
production acceptance completed December 28, 2026.

Completed:
- Persistent follow-up conversation composer.
- Conversation continuity and ordering.
- Automatic scrolling and reading-position preservation.
- Character counter and pending request state.
- Duplicate submission prevention and draft recovery.
- Collapsible usage, history and configuration panels.
- Compact action buttons and consistent panel spacing.
- Responsive desktop, tablet and mobile layouts.
- Existing consent and project isolation protections.

Production acceptance:
- Explicit production deployment approval received.
- PR #23 merged and RC.13 deployed December 28, 2026.
- All seven production acceptance criteria passed.
- Existing workspace content and integrity preserved.
- Equipment Clear Filter verification passed.

Completed physical acceptance on December 28, 2026:
- Desktop visual inspection.
- Physical mobile-device visual and functional acceptance.
- Rename control visual inspection.
- Final post-promotion regression suite passed.

Deferred beyond RC.13:
- Project last-modified sorting.
- Broader pre-Alpha onboarding and interface refinement.
- Additional printer integrations.
- Advanced composer attachments and voice capture.


## EQ-001 — Equipment Archiving & Restoration

Status: Implemented and production-accepted December 29, 2026.
Priority: Pre-Alpha requirement.
Target: v0.3.2-rc.14.
Automated regression and all four isolated browser suites passed.
Physical Sandbox equipment acceptance: 10/10.
Production inventory, investment calculations and filters accepted.
Destructive lifecycle tests were not repeated in production.

### Guiding principle

Retiring equipment must never erase creative history.

### Requirements

- Archive equipment without deleting the original record.
- Preserve original equipment IDs and all existing metadata.
- Preserve purchase dates, purchase costs and favorites.
- Preserve historical project associations and saved plans.
- Exclude archived equipment from default active inventory.
- Exclude archived equipment from new production selections.
- Provide Active, Archived and All inventory views.
- Allow restoration using the original equipment ID.
- Distinguish active inventory investment from lifetime investment.
- Include archived equipment in lifetime investment totals.
- Exclude archived equipment from active investment totals.
- Treat existing records without archive metadata as active.
- Keep permanent deletion secondary to archiving.
- Require explicit deletion confirmation and dependency protection.
- Prevent archive, restore or delete mutations in Studio Display mode.
- Reuse established project archival patterns where appropriate.
- Preserve manual workflows and creator data ownership.

### Acceptance criteria

- Archive and restore preserve complete equipment records.
- Historical project references remain valid.
- Archived equipment is unavailable for new selections.
- Previously assigned archived equipment remains identifiable.
- Active, Archived and All filters behave correctly.
- Favorites, sorting and Clear Filter remain functional.
- Active and lifetime investment calculations remain accurate.
- Archive state persists across reloads and restarts.
- Read-only Studio Display protections remain effective.
- Legacy equipment records remain compatible.
- Desktop and mobile acceptance passes.
- Full regression and isolated browser acceptance passes.
- Production deployment preserves existing workspace data.

### Deferred scope

- Equipment depreciation.
- Resale price and sale transaction tracking.
- Maintenance history.
- Equipment loan tracking.


## RC.14 — Project and equipment workflow refinement

Status: Production deployed and accepted December 29, 2026.
PR #25 merged and final runtime verification complete.

- Phase 1: Project Last Modified sorting accepted in Sandbox.
- Phase 2: Equipment lifecycle accepted in Sandbox.
- Phase 3: Branding accepted in Sandbox (6/6).
- Centered worksheet footer accepted in browser and print (4/4).
- Independent Lenovo Debian WSL2 browser QA operational.
- Production deployment completed with explicit approval.
- Independent production rollback verified on Lenovo.
- Production UI acceptance: 10/10.
- Final production runtime verification: 8/8.

Primary deliverables:

- Projects: Sort by Last Modified.
  - Newest modified projects appear first.
  - Preserve manual ordering and existing sort options.
  - Verify actual modification metadata, including relevant
    shot and checklist changes.
- EQ-001: Equipment Archiving & Restoration.
- Branding: Create without boundaries.
- Preserve the accessibility and creator autonomy philosophy.

Release constraints:

- RC.14 is the accepted production baseline.
- No unrelated feature expansion.
- Development and Sandbox validation before deployment.
- Explicit production deployment approval required.
- Additional printer integrations remain deferred.
- Broader onboarding and accessibility validation remain
  required before Private Alpha.

### Deferred pre-Alpha interface observations

- Review Assistant heading visibility under top navigation.
- Improve NAS backup timestamp readability.
- Review saved creator report spacing and mobile action spacing.
