"""WF-002 — Production classification regression tests."""

import copy
import datetime as dt
import unittest

import server
import agent30


PRODUCTION_TYPES = (
    "Photography",
    "Videography",
    "Hybrid",
)


class ProductionClassificationTests(unittest.TestCase):

    def setUp(self):
        self.state = copy.deepcopy(server.EMPTY)

        self.state["projects"].append({
            "id": "wf002-project",
            "title": "Synthetic production",
            "type": "Other",
            "status": "Planning",
            "date": "",
            "description": "Private creative notes",
            "shots": [
                {
                    "id": "wf002-shot",
                    "text": "Capture product detail",
                    "done": False
                }
            ],
            "checklist": []
        })

        self.project = self.state["projects"][0]

    def test_legacy_unclassified(self):
        self.assertTrue(server.valid_state(self.state))
        self.assertNotIn("productionType", self.project)

    def test_valid_classifications(self):
        for value in PRODUCTION_TYPES:
            with self.subTest(value=value):
                self.project["productionType"] = value
                self.assertTrue(
                    server.valid_state(self.state)
                )

    def test_invalid_classifications(self):
        for value in (
            "", "Unclassified", "Unknown",
            "photography", None, True, 123, [], {}
        ):
            with self.subTest(value=value):
                self.project["productionType"] = value
                self.assertFalse(
                    server.valid_state(self.state)
                )

    def test_classification_independent_of_content_type(self):
        for production in PRODUCTION_TYPES:
            for content in (
                "YouTube video",
                "YouTube Short",
                "TikTok",
                "Instagram Reel",
                "Other"
            ):
                with self.subTest(
                    production=production,
                    content=content
                ):
                    self.project["productionType"] = production
                    self.project["type"] = content
                    self.assertTrue(
                        server.valid_state(self.state)
                    )

    def test_classification_independent_of_status(self):
        for production in PRODUCTION_TYPES:
            for status in (
                "Planning", "Filming",
                "Editing", "Ready", "Published"
            ):
                with self.subTest(
                    production=production,
                    status=status
                ):
                    self.project["productionType"] = production
                    self.project["status"] = status
                    self.assertTrue(
                        server.valid_state(self.state)
                    )

    def test_archived_classification_valid(self):
        self.project.update({
            "productionType": "Hybrid",
            "status": "Published",
            "archived": True,
            "archivedAt": "2026-12-30T12:00:00Z"
        })

        self.assertTrue(server.valid_state(self.state))

    def test_archive_restore_preserves_classification(self):
        for value in PRODUCTION_TYPES:
            with self.subTest(value=value):
                active = copy.deepcopy(self.state)
                active["projects"][0].update({
                    "productionType": value,
                    "status": "Published"
                })

                archived = copy.deepcopy(active)
                archived["projects"][0].update({
                    "archived": True,
                    "archivedAt": "2026-12-30T12:00:00Z"
                })

                self.assertIsNone(
                    server.archive_transition_error(
                        active, archived
                    )
                )

                self.assertIsNone(
                    server.archive_transition_error(
                        archived, active
                    )
                )

    def test_archived_classification_edit_blocked(self):
        archived = copy.deepcopy(self.state)
        archived["projects"][0].update({
            "productionType": "Photography",
            "status": "Published",
            "archived": True,
            "archivedAt": "2026-12-30T12:00:00Z"
        })

        changed = copy.deepcopy(archived)
        changed["projects"][0]["productionType"] = "Hybrid"

        self.assertIsNotNone(
            server.archive_transition_error(
                archived, changed
            )
        )

    def test_archive_and_reclassify_blocked(self):
        active = copy.deepcopy(self.state)
        active["projects"][0].update({
            "productionType": "Photography",
            "status": "Published"
        })

        changed = copy.deepcopy(active)
        changed["projects"][0].update({
            "productionType": "Hybrid",
            "archived": True,
            "archivedAt": "2026-12-30T12:00:00Z"
        })

        self.assertIsNotNone(
            server.archive_transition_error(
                active, changed
            )
        )

    def test_restore_and_reclassify_blocked(self):
        active = copy.deepcopy(self.state)
        active["projects"][0].update({
            "productionType": "Photography",
            "status": "Published"
        })

        archived = copy.deepcopy(active)
        archived["projects"][0].update({
            "archived": True,
            "archivedAt": "2026-12-30T12:00:00Z"
        })

        changed = copy.deepcopy(active)
        changed["projects"][0]["productionType"] = "Hybrid"

        self.assertIsNotNone(
            server.archive_transition_error(
                archived, changed
            )
        )

    def test_general_assistant_context(self):
        for value in PRODUCTION_TYPES:
            with self.subTest(value=value):
                self.project["productionType"] = value

                context = agent30.context(self.state, {})

                self.assertEqual(
                    context["projects"][0]["productionType"],
                    value
                )

    def test_scoped_assistant_context(self):
        for value in PRODUCTION_TYPES:
            with self.subTest(value=value):
                self.project["productionType"] = value

                context = agent30.project_context(
                    self.state, self.project["id"]
                )

                self.assertEqual(
                    context["project"]["productionType"],
                    value
                )

    def test_legacy_assistant_context(self):
        general = agent30.context(self.state, {})
        scoped = agent30.project_context(
            self.state, self.project["id"]
        )

        self.assertEqual(
            general["projects"][0]["productionType"], ""
        )

        self.assertEqual(
            scoped["project"]["productionType"], ""
        )

    def test_notes_consent_preserved(self):
        self.project["productionType"] = "Photography"

        for notes in (False, True):
            with self.subTest(notes=notes):
                general = agent30.context(
                    self.state, {}, notes=notes
                )["projects"][0]

                scoped = agent30.project_context(
                    self.state,
                    self.project["id"],
                    notes=notes
                )["project"]

                for context in (general, scoped):
                    self.assertEqual(
                        context["productionType"],
                        "Photography"
                    )

                    if notes:
                        self.assertEqual(
                            context["description"],
                            self.project["description"]
                        )
                    else:
                        self.assertNotIn(
                            "description", context
                        )

    def test_classification_change_updates_modified(self):
        self.project["productionType"] = "Photography"
        self.project["modifiedAt"] = "2026-12-29T12:00:00Z"

        proposed = copy.deepcopy(self.state)

        proposed["projects"][0]["productionType"] = "Hybrid"

        server.apply_project_modified_metadata(
            self.state,
            proposed,
            now=dt.datetime(
                2026, 12, 30, 12, 0,
                tzinfo=dt.timezone.utc
            )
        )

        updated = proposed["projects"][0]

        self.assertGreater(
            server.project_modified_datetime(
                updated["modifiedAt"]
            ),
            server.project_modified_datetime(
                self.project["modifiedAt"]
            )
        )

        self.assertEqual(
            updated["productionType"], "Hybrid"
        )

        self.assertEqual(
            self.project["productionType"], "Photography"
        )

        self.assertEqual(
            updated["shots"], self.project["shots"]
        )


if __name__ == "__main__":
    unittest.main(verbosity=2)
