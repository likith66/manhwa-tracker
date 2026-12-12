import json
import pathlib
import sys
import tempfile
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / "scripts"))
import fetch  # noqa: E402


class Helpers(unittest.TestCase):
    def test_chapter_number(self):
        for text, want in [("200", 200), ("199-200", 200), ("S2 45", 45), ("10.5", 10.5), ("Extra", None), (None, None)]:
            self.assertEqual(fetch.chapter_number(text), want, text)

    def test_highest_uses_first_release_of_top_chapter(self):
        rows = [(5, "2026-03-01"), (6, "2026-05-02"), (6, "2026-04-01"), (None, "2026-09-09")]
        self.assertEqual(fetch.highest(rows), (6, "2026-04-01"))

    def test_matching(self):
        self.assertGreater(fetch.similarity("The Nano Machine", "Nano Machine"), 0.99)
        self.assertLess(fetch.similarity("The Executioner", "The Executioner's Daughter"), fetch.MATCH)

    def test_status_count(self):
        self.assertEqual(fetch.status_count("Prologue + 317 Chapters + S1 Review (Ongoing)"), 317)
        self.assertIsNone(fetch.status_count("Ongoing"))
        self.assertEqual(fetch.similarity("Hero Killer (Beolkkul)", "Hero Killer"), 1.0)

    def test_lookup_end_to_end(self):
        def fake(url, body=None, raw=False):
            if raw:
                return b"jpg"
            if url.endswith("/series/search"):
                return {"results": [
                    {"record": {"series_id": 1, "title": "Nano Machine", "type": "Novel"}},
                    {"record": {"series_id": 36, "title": "Nano Machine", "type": "Manhwa"}}]}
            if url.endswith("/releases/search"):
                return {"results": [{"record": {"chapter": "300", "release_date": "2026-11-01"}}]}
            if "/series/36" in url:
                return {"title": "Nano Machine", "status": "Ongoing", "image": {"url": {"thumb": "t"}}}
            if "/feed" in url:
                return {"data": [{"attributes": {"chapter": "301", "publishAt": "2026-12-01T00:00:00+00:00"}}]}
            return {"data": [{"id": "x", "attributes": {"links": {"mu": "10"}}, "relationships": []}]}

        real, covers = fetch.request, fetch.COVERS
        with tempfile.TemporaryDirectory() as tmp:
            fetch.request, fetch.COVERS = fake, pathlib.Path(tmp)
            try:
                got = fetch.lookup({"id": "n", "title": "Nano machine"}, {})
            finally:
                fetch.request, fetch.COVERS = real, covers
        self.assertEqual((got["muId"], got["latest"], got["date"], got["completed"]), ("36", 301, "2026-12-01", False))
        self.assertEqual(got["cover"], "covers/36.jpg")
        json.dumps(got)


if __name__ == "__main__":
    unittest.main()
