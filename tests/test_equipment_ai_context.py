"""EQ-001: Archive-aware AI equipment context."""

import copy
import unittest

from agent30 import context


class EquipmentAIContextTests(unittest.TestCase):

    def setUp(self):
        self.active = {
            'id': 'active-1',
            'name': 'Active camera',
            'category': 'Camera',
            'condition': 'Ready',
            'notes': 'Active equipment notes'
        }

        self.archived = {
            'id': 'archived-1',
            'name': 'Retired camera',
            'category': 'Camera',
            'condition': 'Ready',
            'notes': 'Historical equipment notes',
            'archived': True,
            'archivedAt': '2026-12-29T12:00:00Z'
        }

        self.state = {
            'equipment': [self.active, self.archived]
        }

    def test_archived_equipment_excluded(self):
        result = context(self.state, {})
        self.assertEqual(len(result['equipment']), 1)
        self.assertEqual(
            result['equipment'][0]['name'],
            'Active camera'
        )

    def test_notes_consent_preserved(self):
        result = context(self.state, {})
        self.assertNotIn('notes', result['equipment'][0])

        result = context(self.state, {}, notes=True)
        self.assertEqual(
            result['equipment'][0]['notes'],
            self.active['notes']
        )

    def test_original_records_preserved(self):
        original = copy.deepcopy(self.state)
        context(self.state, {}, notes=True)
        self.assertEqual(self.state, original)

    def test_restored_equipment_available(self):
        restored = copy.deepcopy(self.archived)
        restored.pop('archived')
        restored.pop('archivedAt')

        result = context(
            {'equipment': [self.active, restored]},
            {}
        )

        self.assertEqual(len(result['equipment']), 2)

    def test_filter_before_context_limit(self):
        result = context({
            'equipment': [self.archived] * 60 + [self.active]
        }, {})

        self.assertEqual(len(result['equipment']), 1)
        self.assertEqual(
            result['equipment'][0]['name'],
            'Active camera'
        )

    def test_all_archived_inventory(self):
        result = context(
            {'equipment': [self.archived]},
            {}
        )

        self.assertEqual(result['equipment'], [])

    def test_empty_inventory(self):
        self.assertEqual(context({}, {})['equipment'], [])


if __name__ == '__main__':
    unittest.main(verbosity=2)
