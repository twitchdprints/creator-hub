#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
python3 -m py_compile server.py modules.py hub21.py agent30.py setup-ai.py tests/test_api.py
for f in static/*.js; do node --check "$f"; done
PYTHONPATH=. python3 tests/test_api.py
PYTHONPATH=. python3 tests/test_project_archive.py
PYTHONPATH=. python3 tests/test_simulation.py

PYTHONPATH=. python3 tests/test_demo.py

node tests/test_theme.js

node tests/test_ai_import.js

node tests/test_calendar.js

node tests/test_shot_editor.js

PYTHONPATH=. python3 tests/test_asset_versioning.py

PYTHONPATH=. python3 tests/test_project_assistant.py

node tests/test_project_assistant_ui.js

PYTHONPATH=. python3 tests/test_nas_backup.py
PYTHONPATH=. python3 tests/test_nas_history.py
node tests/test_nas_backup_ui.js

node tests/test_equipment_investment.js

node tests/test_overview_navigation.js
node tests/test_project_archive_ui.js

node tests/test_overview_refresh.js

PYTHONPATH=. python3 tests/test_workstation_backup.py
PYTHONPATH=. python3 tests/test_workstation_history.py

PYTHONPATH=. python3 tests/test_workstation_collector.py

node tests/test_workstation_backup_ui.js

PYTHONPATH=. python3 tests/test_klipper_monitor.py

node tests/test_klipper_ui.js

node tests/test_mobile_navigation.js

PYTHONPATH=. python3 tests/test_workstation_activity.py

node tests/test_workstation_activity_ui.js

PYTHONPATH=. python3 tests/test_ai_response_diagnostics.py
PYTHONPATH=. python3 tests/test_ai_request_capacity.py
PYTHONPATH=. python3 tests/test_ai_continuation.py
node tests/test_ai_response_diagnostics_ui.js

node tests/test_project_destinations_ui.js

node tests/test_direct_project_creation_ui.js

PYTHONPATH=. python3 tests/test_chat_association_api.py

node tests/test_assistant_selection_ui.js

node tests/test_review_save_outcome_ui.js

node tests/test_review_save_retry_ui.js

node tests/test_review_save_integration_ui.js

node tests/test_plan_import_resilience.js
node tests/test_structured_checklist_import.js
node tests/test_structured_response_recovery.js
node tests/test_ai_import_availability.js

PYTHONPATH=. python3 tests/test_studio_permissions.py

node tests/test_studio_access_ui.js

node tests/test_studio_session_events.js

# RC.14 — Project modification tracking and sorting
PYTHONPATH=. python3 tests/test_project_modified.py
node tests/test_project_sort_ui.js

# EQ-001 — Equipment lifecycle protection
PYTHONPATH=. python3 tests/test_equipment_archive.py

# EQ-001 — Archive-aware AI equipment context
PYTHONPATH=. python3 tests/test_equipment_ai_context.py

# EQ-001 — Equipment category protection
node tests/test_equipment_categories.js

# WF-002 — Production classification
PYTHONPATH=. python3 tests/test_production_classification.py
node tests/test_production_classification_ui.js

# WF-003 — Project default camera presets
PYTHONPATH=. python3 tests/test_project_default_preset.py

node tests/test_project_default_preset_ui.js

# WF-004 — Bulk camera preset assignment
node tests/test_bulk_camera_preset.js

node tests/test_bulk_camera_preset_ui.js

# WF-005 — Camera settings consistency
node tests/test_camera_settings_consistency.js
