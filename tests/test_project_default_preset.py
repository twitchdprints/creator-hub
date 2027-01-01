"""WF-003 — Project default camera preset regression."""

import copy
import unittest

import server


class ProjectDefaultPresetTests(unittest.TestCase):

    def setUp(self):
        self.state = copy.deepcopy(server.EMPTY)

        self.project = {
            "id": "wf003-project",
            "title": "Synthetic camera production",
            "type": "Other",
            "productionType": "Hybrid",
            "status": "Planning",
            "date": "",
            "description": "Preserve these creative notes",
            "shots": [{
                "id": "wf003-existing-shot",
                "text": "Existing product close-up",
                "done": True,
                "camera": {
                    "iso": "400",
                    "aperture": "f/5.6",
                    "lighting": "Soft side light",
                    "movement": "Static",
                    "duration": "5 seconds"
                }
            }],
            "checklist": [{
                "id": "wf003-checklist",
                "text": "Prepare equipment",
                "done": True
            }]
        }

        self.state["projects"].append(self.project)

        self.snapshot = {
            "presetId": "wf003-library-preset",
            "settings": {
                "preset": "Cinematic B-Roll",
                "body": "Canon EOS R50 V",
                "lens": "Sigma 18-50mm",
                "resolution": "4K",
                "fps": "24",
                "shutter": "1/50",
                "aperture": "f/2.8",
                "iso": "800",
                "profile": "Canon Log 3"
            }
        }

    def assign(self):
        self.project["defaultCameraPreset"] = (
            copy.deepcopy(self.snapshot)
        )

    def test_legacy_project_without_default(self):
        self.assertTrue(server.valid_state(self.state))
        self.assertNotIn(
            "defaultCameraPreset", self.project
        )

    def test_valid_snapshot(self):
        self.assign()
        self.assertTrue(server.valid_state(self.state))

    def test_minimum_snapshot(self):
        self.project["defaultCameraPreset"] = {
            "presetId": "minimal-preset",
            "settings": {
                "preset": "Minimal setup",
                "body": "Example camera"
            }
        }
        self.assertTrue(server.valid_state(self.state))

    def test_invalid_snapshot_structure(self):
        for value in (
            None, True, 123, "", [], {},
            {"presetId": "preset"},
            {"settings": self.snapshot["settings"]},
            {**self.snapshot, "unexpected": True}
        ):
            with self.subTest(value=value):
                self.project["defaultCameraPreset"] = value
                self.assertFalse(
                    server.valid_state(self.state)
                )

    def test_invalid_preset_identifier(self):
        self.assign()

        for value in (
            None, True, 123, [], {},
            "", "   ", "x" * 201
        ):
            with self.subTest(value=value):
                self.project[
                    "defaultCameraPreset"
                ]["presetId"] = value

                self.assertFalse(
                    server.valid_state(self.state)
                )

    def test_invalid_settings_structure(self):
        self.assign()

        for value in (None, True, 123, [], "", {}):
            with self.subTest(value=value):
                self.project[
                    "defaultCameraPreset"
                ]["settings"] = value

                self.assertFalse(
                    server.valid_state(self.state)
                )

    def test_invalid_settings_values(self):
        for value in (
            None, True, 800, [], {},
            "", "   ", "x" * 251
        ):
            with self.subTest(value=value):
                self.assign()
                self.project[
                    "defaultCameraPreset"
                ]["settings"]["iso"] = value

                self.assertFalse(
                    server.valid_state(self.state)
                )

    def test_required_snapshot_settings(self):
        for key in ("preset", "body"):
            with self.subTest(key=key):
                self.assign()
                del self.project[
                    "defaultCameraPreset"
                ]["settings"][key]

                self.assertFalse(
                    server.valid_state(self.state)
                )

    def test_shot_specific_settings_rejected(self):
        for key in ("lighting", "movement", "duration"):
            with self.subTest(key=key):
                self.assign()
                self.project[
                    "defaultCameraPreset"
                ]["settings"][key] = "Not a default"

                self.assertFalse(
                    server.valid_state(self.state)
                )

    def test_unsupported_settings_rejected(self):
        for key in (
            "unknown", "notes", "exposure"
        ):
            with self.subTest(key=key):
                self.assign()
                self.project[
                    "defaultCameraPreset"
                ]["settings"][key] = "Deferred"

                self.assertFalse(
                    server.valid_state(self.state)
                )

    def test_expanded_snapshot_settings(self):
        self.assign()

        settings = self.project[
            "defaultCameraPreset"
        ]["settings"]

        settings.update({
            "nd": "VND 2–5 stops",
            "mist": "Black Mist 1/4",
            "cpl": "Circular polarizer",
            "lut": "QA LUT",
            "audio": "External microphone"
        })

        original = copy.deepcopy(self.state)

        self.assertTrue(server.valid_state(self.state))
        self.assertEqual(self.state, original)

    def test_invalid_expanded_snapshot_settings(self):
        for key in ("mist", "lut", "audio", "cpl"):
            for value in (
                None, True, 123, [], {},
                "", "   ", "x" * 251
            ):
                with self.subTest(key=key, value=value):
                    self.assign()
                    self.project[
                        "defaultCameraPreset"
                    ]["settings"][key] = value

                    self.assertFalse(
                        server.valid_state(self.state)
                    )

    def test_expanded_snapshot_length_boundary(self):
        for key in ("mist", "lut", "audio", "cpl"):
            with self.subTest(key=key):
                self.assign()
                self.project[
                    "defaultCameraPreset"
                ]["settings"][key] = "x" * 250

                self.assertTrue(
                    server.valid_state(self.state)
                )

    def test_maximum_setting_length(self):
        self.assign()
        self.project[
            "defaultCameraPreset"
        ]["settings"]["lens"] = "x" * 250

        self.assertTrue(server.valid_state(self.state))

    def test_snapshot_without_library_record(self):
        self.assign()

        self.state.pop("presets", None)
        self.assertNotIn("presets", self.state)
        self.assertTrue(server.valid_state(self.state))

    def test_snapshot_with_empty_library(self):
        self.assign()

        self.state["presets"] = []
        self.assertTrue(server.valid_state(self.state))

    def test_default_removal_preserves_existing_content(self):
        original = copy.deepcopy(self.project)

        self.assign()
        del self.project["defaultCameraPreset"]

        self.assertEqual(self.project, original)
        self.assertTrue(server.valid_state(self.state))

    def test_validation_does_not_mutate_workspace(self):
        self.assign()
        original = copy.deepcopy(self.state)

        self.assertTrue(server.valid_state(self.state))
        self.assertEqual(self.state, original)

    def test_archived_default_is_valid(self):
        self.assign()
        self.project.update({
            "status": "Published",
            "archived": True,
            "archivedAt": "2026-12-31T12:00:00Z"
        })

        self.assertTrue(server.valid_state(self.state))

    def test_archived_default_edit_blocked(self):
        self.assign()
        self.project.update({
            "status": "Published",
            "archived": True,
            "archivedAt": "2026-12-31T12:00:00Z"
        })

        changed = copy.deepcopy(self.state)
        changed["projects"][0][
            "defaultCameraPreset"
        ]["settings"]["iso"] = "1600"

        self.assertIsNotNone(
            server.archive_transition_error(
                self.state, changed
            )
        )

    def test_archive_restore_preserves_snapshot(self):
        self.assign()
        self.project["status"] = "Published"

        archived = copy.deepcopy(self.state)
        archived["projects"][0].update({
            "archived": True,
            "archivedAt": "2026-12-31T12:00:00Z"
        })

        self.assertIsNone(
            server.archive_transition_error(
                self.state, archived
            )
        )

        self.assertIsNone(
            server.archive_transition_error(
                archived, self.state
            )
        )

        self.assertEqual(
            archived["projects"][0]["defaultCameraPreset"],
            self.snapshot
        )

    def test_archive_and_change_default_blocked(self):
        self.assign()
        self.project["status"] = "Published"

        archived = copy.deepcopy(self.state)
        archived["projects"][0].update({
            "archived": True,
            "archivedAt": "2026-12-31T12:00:00Z"
        })

        archived["projects"][0][
            "defaultCameraPreset"
        ]["settings"]["iso"] = "1600"

        self.assertIsNotNone(
            server.archive_transition_error(
                self.state, archived
            )
        )

    def test_restore_and_remove_default_blocked(self):
        self.assign()
        self.project.update({
            "status": "Published",
            "archived": True,
            "archivedAt": "2026-12-31T12:00:00Z"
        })

        restored = copy.deepcopy(self.state)
        project = restored["projects"][0]

        del project["archived"]
        del project["archivedAt"]
        del project["defaultCameraPreset"]

        self.assertIsNotNone(
            server.archive_transition_error(
                self.state, restored
            )
        )


if __name__ == "__main__":
    unittest.main(verbosity=2)
