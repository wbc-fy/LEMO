"""Synthetic fixtures only."""
from contextlib import redirect_stderr
from io import StringIO
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import warnings

from scripts import inject_sms as sms

ID = "fixture-id-00000000"
SECRET = "fixture-secret-00000000"


class InputTest(unittest.TestCase):
    def test_no_default_or_inline_credentials(self):
        out = StringIO()
        with patch.object(sms, "install") as install, redirect_stderr(out):
            for args in ([], ["--apply", SECRET]):
                with patch.object(sms.sys, "argv", ["script", *args]):
                    self.assertEqual(sms.main(), 1)
            install.assert_not_called()
        self.assertNotIn(SECRET, out.getvalue())

    def test_no_pipe(self):
        with patch.object(sms, "install") as install, redirect_stderr(StringIO()), \
                patch.object(sms.sys, "argv", ["script", "--apply"]), \
                patch.object(sms.sys, "stdin", StringIO(SECRET)), \
                patch.object(sms.sys, "platform", "linux"), \
                patch.object(sms.os, "geteuid", return_value=0, create=True), \
                patch.object(sms.os, "getegid", return_value=0, create=True):
            self.assertEqual(sms.main(), 1)
            install.assert_not_called()

    def test_reject_ambiguous_or_populated(self):
        for line in ("LEMO_SMS_ENABLED=1", "LEMO_SMS_ENABLED=$FLAG",
                     "LEMO_SMS_SECRET=existing", "LEMO_SMS_ID=existing",
                     "LEMO_SMS_ID=\nLEMO_SMS_ID=", "export LEMO_SMS_SECRET=",
                     "OTHER=`ambiguous`", "OTHER=x\vLEMO_SMS_ID=",
                     "OTHER=$LEMO_SMS_SECRET", "OTHER='multi\nline'", "OTHER=x\\"):
            with self.assertRaises(ValueError):
                sms.prepare(line.encode())

    def test_preserve_other_settings(self):
        keep = b"# hello\r\nLEMO_SMS_KEY=fixture\r\nOTHER='x y'\r\n"
        self.assertEqual(sms.prepare(keep + b"LEMO_SMS_ID=\nLEMO_SMS_SECRET=''\n"
                                     b"LEMO_SMS_ENABLED=0 # off\n"), keep.decode())

    def test_hidden_prompts(self):
        for answers in ([ID, SECRET], [ID + "$"], [ID, ID, SECRET, SECRET, "cancel"]):
            with patch.object(sms.getpass, "getpass", side_effect=answers):
                with self.assertRaises(ValueError):
                    sms.prompt()
        with patch.object(sms.getpass, "getpass", side_effect=lambda _: warnings.warn(
                "echo", sms.getpass.GetPassWarning)):
            with self.assertRaises(sms.getpass.GetPassWarning):
                sms.prompt()


@unittest.skipUnless(os.name == "posix", "Linux file protections")
class InstallTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name).resolve() / ".env"
        self.path.write_bytes(b"OTHER=fixture")
        self.path.chmod(0o600)

    def test_first_install_only(self):
        with patch.object(sms.getpass, "getpass", side_effect=[ID, ID, SECRET, SECRET, "INSTALL"]):
            sms.install(self.path)
            with self.assertRaises(ValueError):
                sms.install(self.path)
        self.assertEqual(self.path.stat().st_mode & 0o777, 0o600)
        self.assertEqual(self.path.read_text(), "OTHER=fixture\nLEMO_SMS_ENABLED=0\n"
                         f"LEMO_SMS_ID='{ID}'\nLEMO_SMS_SECRET='{SECRET}'\n")

    def test_unsafe_target(self):
        link = self.path.with_name("link")
        link.symlink_to(self.path)
        with self.assertRaises(OSError):
            sms.install(link)
        self.path.chmod(0o644)
        with self.assertRaises(ValueError):
            sms.install(self.path)
        self.path.chmod(0o600)
        os.link(self.path, self.path.with_name("copy"))
        with self.assertRaises(ValueError):
            sms.install(self.path)

    def test_failed_replace(self):
        with patch.object(sms, "prompt", return_value=(ID, SECRET)), \
                patch.object(sms.os, "replace", side_effect=OSError):
            with self.assertRaises(OSError):
                sms.install(self.path)
        self.assertEqual(self.path.read_bytes(), b"OTHER=fixture")
        self.assertEqual(list(self.path.parent.iterdir()), [self.path])

    def test_concurrent_update(self):
        def edit():
            self.path.write_bytes(b"OTHER=changed")
            return ID, SECRET
        with patch.object(sms, "prompt", side_effect=edit):
            with self.assertRaises(ValueError):
                sms.install(self.path)
        self.assertEqual(self.path.read_bytes(), b"OTHER=changed")
