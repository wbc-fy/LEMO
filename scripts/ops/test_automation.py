import json
import unittest
from unittest.mock import patch

import automation as a


class AutomationTest(unittest.TestCase):
    def setUp(self):
        a.last_action.clear()

    @patch.object(a.http.client, "HTTPConnection")
    def test_admin(self, connection):
        response = connection.return_value.getresponse.return_value
        response.status = 200
        for body, accepted in [(b'{"isAdmin":true,"isBanned":false}', True),
                               (b'{"isAdmin":true,"isBanned":true}', False),
                               (b'{"isAdmin":false}', False)]:
            response.read.return_value = body
            self.assertEqual(a.admin("a"*30), accepted)
        self.assertFalse(a.admin("bad\ninput"))

    @patch.object(a, "command")
    def test_reject(self, execute):
        for k, act in [("images", "run"), ("catalog", "restart"), ("quotes.service", "run")]:
            self.assertEqual(a.change(k, act), "forbidden")
        execute.assert_not_called()

    @patch.object(a, "states", return_value={"ActiveState": "active"})
    @patch.object(a, "command")
    def test_timer_only(self, execute, states):
        self.assertEqual(a.change("market", "run"), "busy")
        self.assertEqual(a.change("market", "pause"), "accepted")
        execute.assert_called_once_with("systemctl", "stop", "lemo-market.timer")
        self.assertEqual(a.change("market", "pause"), "busy")

    @patch.object(a, "states", return_value={"ActiveState":"active"})
    @patch.object(a, "command")
    def test_catalog_rounds(self, execute, states):
        messages = ['{"status":"completed"}', '{"status":"running","batchLimit":8}', '{"status":"failed"}',
                    'Failed with result', '{"status":"running","batchLimit":2}', '{"status":"completed"}',
                    '{"status":"running","batchLimit":2}', '{"status":"deferred"}', 'Finished service']
        execute.return_value = "\n".join(json.dumps(dict(__REALTIME_TIMESTAMP="1000000", MESSAGE=m))
                                         for m in reversed(messages))
        self.assertEqual(a.scheduled("catalog")["rounds"], {
            "full": dict(completed=0, failed=1), "light": dict(completed=1, failed=0)})

    @patch.object(a, "states", return_value={"ActiveState":"active"})
    @patch.object(a, "command")
    def test_redact(self, execute, states):
        execute.return_value = '{"__REALTIME_TIMESTAMP":"1000000","MESSAGE":"Failed to start private info"}'
        row = a.scheduled("market")
        self.assertEqual(row["events"], [{"at":1,"result":"failed"}])
        self.assertNotIn("private", str(row))


if __name__ == "__main__":
    unittest.main()
