"""RC.14 project modification metadata regression tests."""

import copy
import unittest
from datetime import datetime, timezone

from server import (
    apply_project_modified_metadata,
    project_modified_datetime
)


class ProjectModifiedTests(unittest.TestCase):

    def setUp(self):
        self.now = datetime(
            2026, 12, 29, 12, 0, 0,
            tzinfo=timezone.utc
        )

        self.old = '2026-12-28T12:00:00.000000Z'
        self.new = '2026-12-29T12:00:00.000000Z'

        self.before = {
            'projects': [
                {
                    'id': 'a',
                    'title': 'Existing project',
                    'shots': [],
                    'checklist': [],
                    'modifiedAt': self.old
                },
                {
                    'id': 'b',
                    'title': 'Legacy project',
                    'shots': [],
                    'checklist': []
                }
            ]
        }

        self.after = copy.deepcopy(self.before)

    def apply(self):
        return apply_project_modified_metadata(
            self.before, self.after, self.now
        )['projects']

    def test_unchanged(self):
        self.assertEqual(self.apply(), self.before['projects'])

    def test_title_edit(self):
        self.after['projects'][0]['title'] = 'Updated'
        rows = self.apply()
        self.assertEqual(rows[0]['modifiedAt'], self.new)
        self.assertNotIn('modifiedAt', rows[1])

    def test_shot_edit(self):
        self.after['projects'][0]['shots'].append({
            'id': 'shot-1', 'text': 'Hero shot', 'done': False
        })
        self.assertEqual(self.apply()[0]['modifiedAt'], self.new)

    def test_checklist_edit(self):
        self.after['projects'][1]['checklist'].append({
            'id': 'task-1', 'text': 'Prepare lighting', 'done': True
        })
        self.assertEqual(self.apply()[1]['modifiedAt'], self.new)

    def test_new_project(self):
        self.after['projects'].append({
            'id': 'c', 'title': 'New project'
        })
        self.assertEqual(self.apply()[2]['modifiedAt'], self.new)

    def test_forged_timestamp(self):
        self.after['projects'][0]['modifiedAt'] = (
            '2099-01-01T00:00:00Z'
        )
        self.assertEqual(self.apply()[0]['modifiedAt'], self.old)

    def test_reorder(self):
        self.after['projects'].reverse()
        rows = self.apply()
        self.assertEqual(rows[0]['id'], 'b')
        self.assertNotIn('modifiedAt', rows[0])
        self.assertEqual(rows[1]['modifiedAt'], self.old)

    def test_archive(self):
        self.after['projects'][0]['archived'] = True
        self.after['projects'][0]['archivedAt'] = self.new
        self.assertEqual(self.apply()[0]['modifiedAt'], self.new)

    def test_same_clock(self):
        self.before['projects'][0]['modifiedAt'] = self.new
        self.after = copy.deepcopy(self.before)
        self.after['projects'][0]['title'] = 'Updated again'

        stamp = self.apply()[0]['modifiedAt']

        self.assertGreater(
            project_modified_datetime(stamp),
            project_modified_datetime(self.new)
        )

    def test_invalid_timestamp(self):
        for value in (
            None, 123, '', 'invalid',
            '2026-02-30T12:00:00Z'
        ):
            self.assertIsNone(project_modified_datetime(value))

    def test_original_state_unchanged(self):
        original = copy.deepcopy(self.before)
        self.after['projects'][0]['title'] = 'Changed'
        self.apply()
        self.assertEqual(self.before, original)


    def test_extreme_timestamp_recovery(self):
        self.before['projects'][0]['modifiedAt'] = (
            '9999-12-31T23:59:59.999999Z'
        )
        self.after = copy.deepcopy(self.before)
        self.after['projects'][0]['title'] = 'Updated'

        self.assertEqual(
            self.apply()[0]['modifiedAt'],
            self.new
        )

    def test_backward_clock(self):
        self.before['projects'][0]['modifiedAt'] = (
            '2026-12-30T12:00:00.000000Z'
        )
        self.after = copy.deepcopy(self.before)
        self.after['projects'][0]['title'] = 'Updated'

        self.assertEqual(
            self.apply()[0]['modifiedAt'],
            '2026-12-30T12:00:00.000001Z'
        )


if __name__ == '__main__':
    unittest.main(verbosity=2)
