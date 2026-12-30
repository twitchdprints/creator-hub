"""EQ-001: Equipment lifecycle regression tests."""

import copy
import unittest

from server import (
    valid_state,
    valid_equipment_archive,
    equipment_transition_error
)


def equipment():
    return {
        'id': 'camera-1',
        'name': 'Canon EOS R50 V',
        'category': 'Camera',
        'condition': 'Ready',
        'notes': 'Original equipment notes',
        'purchaseCost': '435.00',
        'purchaseDate': '2026-12-15',
        'favorite': True
    }


def workspace(item):
    return {
        'projects': [],
        'equipment': [item],
        'events': []
    }


def archived(item):
    result = copy.deepcopy(item)
    result['archived'] = True
    result['archivedAt'] = '2026-12-29T12:00:00.000Z'
    return result


def intent(action):
    return {
        'equipmentId': 'camera-1',
        'action': action
    }


class EquipmentArchiveTests(unittest.TestCase):

    def test_legacy_equipment(self):
        self.assertTrue(valid_state(workspace(equipment())))

    def test_valid_archived_equipment(self):
        self.assertTrue(
            valid_state(workspace(archived(equipment())))
        )

    def test_invalid_archive_flag(self):
        item = equipment()
        item['archived'] = 'true'
        self.assertFalse(valid_equipment_archive(item))

    def test_missing_archive_timestamp(self):
        item = archived(equipment())
        del item['archivedAt']
        self.assertFalse(valid_equipment_archive(item))

    def test_invalid_archive_timestamp(self):
        item = archived(equipment())
        item['archivedAt'] = 'invalid'
        self.assertFalse(valid_equipment_archive(item))

    def test_active_timestamp_rejected(self):
        item = equipment()
        item['archivedAt'] = '2026-12-29T12:00:00Z'
        self.assertFalse(valid_equipment_archive(item))

    def test_explicit_archive(self):
        item = equipment()
        self.assertIsNone(
            equipment_transition_error(
                workspace(item),
                workspace(archived(item)),
                intent('archive')
            )
        )

    def test_silent_archive_blocked(self):
        item = equipment()
        self.assertIsNotNone(
            equipment_transition_error(
                workspace(item),
                workspace(archived(item))
            )
        )

    def test_archive_and_edit_blocked(self):
        item = equipment()
        changed = archived(item)
        changed['purchaseCost'] = '100.00'

        self.assertIsNotNone(
            equipment_transition_error(
                workspace(item),
                workspace(changed),
                intent('archive')
            )
        )

    def test_archived_equipment_read_only(self):
        item = archived(equipment())
        changed = copy.deepcopy(item)
        changed['notes'] = 'Changed notes'

        self.assertIsNotNone(
            equipment_transition_error(
                workspace(item),
                workspace(changed)
            )
        )

    def test_unchanged_archive_allowed(self):
        item = archived(equipment())

        self.assertIsNone(
            equipment_transition_error(
                workspace(item),
                workspace(copy.deepcopy(item))
            )
        )

    def test_explicit_restore(self):
        item = equipment()

        self.assertIsNone(
            equipment_transition_error(
                workspace(archived(item)),
                workspace(item),
                intent('restore')
            )
        )

    def test_silent_restore_blocked(self):
        item = equipment()

        self.assertIsNotNone(
            equipment_transition_error(
                workspace(archived(item)),
                workspace(item)
            )
        )

    def test_restore_and_edit_blocked(self):
        item = equipment()
        changed = copy.deepcopy(item)
        changed['favorite'] = False

        self.assertIsNotNone(
            equipment_transition_error(
                workspace(archived(item)),
                workspace(changed),
                intent('restore')
            )
        )

    def test_active_deletion_blocked(self):
        self.assertIsNotNone(
            equipment_transition_error(
                workspace(equipment()),
                {'equipment': []}
            )
        )

    def test_archived_deletion_blocked(self):
        self.assertIsNotNone(
            equipment_transition_error(
                workspace(archived(equipment())),
                {'equipment': []}
            )
        )

    def test_wrong_equipment_intent(self):
        item = equipment()

        self.assertIsNotNone(
            equipment_transition_error(
                workspace(item),
                workspace(archived(item)),
                {
                    'equipmentId': 'wrong-id',
                    'action': 'archive'
                }
            )
        )

    def test_unmatched_intent_blocked(self):
        item = equipment()

        self.assertIsNotNone(
            equipment_transition_error(
                workspace(item),
                workspace(copy.deepcopy(item)),
                intent('archive')
            )
        )

    def test_normal_active_edit_allowed(self):
        item = equipment()
        changed = copy.deepcopy(item)
        changed['notes'] = 'Updated notes'

        self.assertIsNone(
            equipment_transition_error(
                workspace(item),
                workspace(changed)
            )
        )


    def test_explicit_archived_deletion(self):
        item = archived(equipment())
        self.assertIsNone(
            equipment_transition_error(
                workspace(item),
                {'equipment': []},
                intent('delete')
            )
        )

    def test_explicit_active_deletion_blocked(self):
        self.assertIsNotNone(
            equipment_transition_error(
                workspace(equipment()),
                {'equipment': []},
                intent('delete')
            )
        )

    def test_historical_project_protects_equipment(self):
        item = archived(equipment())
        before = workspace(item)
        before['projects'] = [{
            'id': 'project-1',
            'archived': True,
            'shots': [{
                'camera': {'body': item['name']}
            }]
        }]

        after = copy.deepcopy(before)
        after['equipment'] = []

        self.assertIsNotNone(
            equipment_transition_error(
                before, after, intent('delete')
            )
        )

    def test_simultaneous_reference_removal_blocked(self):
        item = archived(equipment())
        before = workspace(item)
        before['presets'] = [{
            'id': 'preset-1',
            'camera': item['name']
        }]

        after = copy.deepcopy(before)
        after['equipment'] = []
        after['presets'] = []

        self.assertIsNotNone(
            equipment_transition_error(
                before, after, intent('delete')
            )
        )

    def test_new_reference_blocks_deletion(self):
        item = archived(equipment())
        before = workspace(item)
        after = workspace(item)
        after['equipment'] = []
        after['presets'] = [{
            'id': 'preset-1',
            'camera': item['name']
        }]

        self.assertIsNotNone(
            equipment_transition_error(
                before, after, intent('delete')
            )
        )

    def test_wrong_deletion_id_blocked(self):
        self.assertIsNotNone(
            equipment_transition_error(
                workspace(archived(equipment())),
                {'equipment': []},
                {
                    'equipmentId': 'wrong-id',
                    'action': 'delete'
                }
            )
        )

    def test_multiple_deletions_blocked(self):
        first = archived(equipment())
        second = copy.deepcopy(first)
        second['id'] = 'camera-2'
        second['name'] = 'Second camera'

        self.assertIsNotNone(
            equipment_transition_error(
                {'equipment': [first, second]},
                {'equipment': []},
                intent('delete')
            )
        )


if __name__ == '__main__':
    unittest.main(verbosity=2)
