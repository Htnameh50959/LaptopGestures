"""Which release is offered, and what is refused."""
import hashlib
import io
import os
import sys
import tempfile
import unittest
from unittest import mock

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "packaging"))
import updates  # noqa: E402

REPO, NAME = "Someone/Thing", "thing"


def release(version, repo=REPO, name=NAME, digest="sha256:" + "a" * 64, tag="linux-v", **more):
    return {"tag_name": tag + version, "body": "**New**\n- One\n\n## Install\nrun this", "assets": [{
        "name": f"{name}_{version}_all.deb", "digest": digest,
        "browser_download_url": f"https://github.com/{repo}/releases/download/{tag}{version}/x.deb"}], **more}


class Pick(unittest.TestCase):
    def pick(self, *releases, have="1.1.0"):
        found = updates.pick(list(releases), have, REPO, NAME)
        return found and found["version"]

    def test_the_newest(self):
        self.assertEqual(self.pick(release("1.2.0"), release("1.10.0"), release("1.9.0")), "1.10.0")

    def test_nothing_newer(self):
        self.assertIsNone(self.pick(release("1.1.0"), release("1.0.0"), release("2.0.0", tag="windows-v"), release("3.0", draft=True)))

    def test_refused(self):
        self.assertIsNone(self.pick(release("2.0.0", repo="Other/Thing"), release("2.0.0", name="other"),
                                    release("2.0.0", digest="None"), release("2.0.0; rm")))
        self.assertIsNone(updates.pick({"message": "rate limit"}, "1.0", REPO, NAME))

    def test_notes(self):
        self.assertEqual(updates.pick([release("2.0")], "1.0", REPO, NAME)["notes"], "New\n• One")


class Download(unittest.TestCase):
    def test_only_what_was_announced(self):
        with tempfile.TemporaryDirectory() as folder:
            for content, fits in (b"good", True), (b"bad", False):
                update = {"url": "https://x", "sha256": hashlib.sha256(b"good").hexdigest()}
                with mock.patch.object(updates, "fetch", return_value=io.BytesIO(content)):
                    if fits:
                        self.assertTrue(updates.download(update, folder))
                    else:
                        self.assertRaises(ValueError, updates.download, update, folder)


if __name__ == "__main__":
    unittest.main()
