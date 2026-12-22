import copy
import unittest

from server import valid_state, archive_transition_error


def project(status='Published'):
    return {
        'id': 'project-1',
        'title': 'Smoke and Bone test fixture',
        'type': 'YouTube video',
        'status': status,
        'date': '2026-12-22',
        'description': 'Original production notes',
        'shots': [
            {'id': 'shot-1', 'text': 'Hero shot', 'done': True}
        ],
        'checklist': [],
    }


def workspace(p):
    return {
        'projects': [p],
        'equipment': [],
        'events': [],
    }


def archived(p):
    result = copy.deepcopy(p)
    result['archived'] = True
    result['archivedAt'] = '2026-12-22T16:00:00.000Z'
    return result


class ProjectArchiveTests(unittest.TestCase):

    def test_legacy_compatibility(self):
        self.assertTrue(valid_state(workspace(project())))

    def test_valid_archive(self):
        self.assertTrue(valid_state(workspace(archived(project()))))

    def test_invalid_archive_flag(self):
        p = project()
        p['archived'] = 'true'
        self.assertFalse(valid_state(workspace(p)))

    def test_invalid_timestamp(self):
        p = archived(project())
        p['archivedAt'] = 'invalid'
        self.assertFalse(valid_state(workspace(p)))

    def test_missing_timestamp(self):
        p = archived(project())
        del p['archivedAt']
        self.assertFalse(valid_state(workspace(p)))

    def test_unpublished_archive(self):
        self.assertFalse(
            valid_state(workspace(archived(project('Editing'))))
        )

    def test_archive_preserves_content(self):
        p = project()
        self.assertIsNone(
            archive_transition_error(
                workspace(p), workspace(archived(p))
            )
        )

    def test_archived_project_read_only(self):
        p = archived(project())
        changed = copy.deepcopy(p)
        changed['title'] = 'Modified title'
        self.assertIsNotNone(
            archive_transition_error(
                workspace(p), workspace(changed)
            )
        )

    def test_archived_project_delete_blocked(self):
        self.assertIsNotNone(
            archive_transition_error(
                workspace(archived(project())),
                {'projects': [], 'equipment': [], 'events': []}
            )
        )

    def test_restore_preserves_content(self):
        p = project()
        self.assertIsNone(
            archive_transition_error(
                workspace(archived(p)), workspace(p)
            )
        )

    def test_restore_and_edit_blocked(self):
        p = project()
        changed = copy.deepcopy(p)
        changed['description'] = 'Changed notes'
        self.assertIsNotNone(
            archive_transition_error(
                workspace(archived(p)), workspace(changed)
            )
        )

    def test_unchanged_archive_allowed(self):
        p = archived(project())
        self.assertIsNone(
            archive_transition_error(
                workspace(p), workspace(copy.deepcopy(p))
            )
        )

    def test_archive_and_edit_blocked(self):
        p = project()
        changed = archived(p)
        changed['shots'][0]['done'] = False
        self.assertIsNotNone(
            archive_transition_error(
                workspace(p), workspace(changed)
            )
        )


if __name__ == '__main__':
    unittest.main(verbosity=2)
