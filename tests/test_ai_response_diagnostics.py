import unittest
from agent30 import response_incomplete_reason as reason


class ResponseDiagnosticsTests(unittest.TestCase):

    def test_complete(self):
        self.assertIsNone(reason(
            {"status": "completed"}, "Complete"
        ))

    def test_token_budget(self):
        self.assertEqual(reason({
            "status": "incomplete",
            "incomplete_details": {
                "reason": "max_output_tokens"
            }
        }, "Partial"), "max_output_tokens")

    def test_content_filter(self):
        self.assertEqual(reason({
            "status": "incomplete",
            "incomplete_details": {
                "reason": "content_filter"
            }
        }, "Partial"), "content_filter")

    def test_unknown_reason(self):
        self.assertEqual(reason(
            {"status": "incomplete"}, "Partial"
        ), "provider_incomplete")

    def test_local_character_limit(self):
        self.assertEqual(reason(
            {"status": "completed"}, "x"*24001
        ), "local_character_limit")

    def test_exact_boundary(self):
        self.assertIsNone(reason(
            {"status": "completed"}, "x"*24000
        ))

    def test_provider_failure(self):
        self.assertEqual(reason(
            {"status": "failed"}, "Partial"
        ), "provider_not_completed")

    def test_legacy_compatibility(self):
        self.assertIsNone(reason({}, "Complete"))


if __name__ == "__main__":
    unittest.main(verbosity=2)
