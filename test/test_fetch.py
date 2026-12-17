import json
import pathlib
import sys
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
        def fake(url, body=None):
            if url.endswith("/series/search"):
                return {"results": [
                    {"record": {"series_id": 1, "title": "Nano Machine", "type": "Novel"}},
                    {"record": {"series_id": 36, "title": "Nano Machine", "type": "Manhwa"}}]}
            if url.endswith("/releases/search"):
                return {"results": [{"record": {"chapter": "300", "release_date": "2026-11-01"}}]}
            if "/series/36" in url:
                return {"title": "Nano Machine", "status": "Ongoing", "image": {"url": {"thumb": "https://img/t.jpg"}}}
            if "/feed" in url:
                return {"data": [{"attributes": {"chapter": "301", "publishAt": "2026-12-01T00:00:00+00:00"}}]}
            return {"data": [{"id": "x", "attributes": {"links": {"mu": "10"}}, "relationships": []}]}

        real = fetch.request
        fetch.request = fake
        try:
            got = fetch.lookup({"id": "n", "title": "Nano machine"}, {})
        finally:
            fetch.request = real
        self.assertEqual((got["muId"], got["latest"], got["date"], got["completed"]), ("36", 301, "2026-12-01", False))
        self.assertEqual(got["cover"], "https://img/t.jpg")
        json.dumps(got)


class RunState(unittest.TestCase):
    def test_print_volumes_do_not_keep_a_finished_series_open(self):
        state = fetch.run_state("**Digital** 222 Chapters (Complete)\n\n**S3:** 28 Chapters (183~210)\n\n**Print** 10 Volumes (Ongoing)")
        self.assertIn("complete", state)
        self.assertNotIn("ongoing", state)

    def test_volume_only_status_is_kept(self):
        self.assertIn("complete", fetch.run_state("12 Volumes (Complete)"))
        self.assertIn("ongoing", fetch.run_state("100 Chapters (Complete)\nS2: 20 Chapters (Ongoing)"))


class CarriedOn(unittest.TestCase):
    def test_old_extras_do_not_reopen_a_finished_series(self):
        self.assertFalse(fetch.carried_on(269, 268, "2024-12-01"))

    def test_new_or_many_extra_chapters_do(self):
        self.assertTrue(fetch.carried_on(269, 268, fetch.dt.date.today().isoformat()))
        self.assertTrue(fetch.carried_on(300, 268, "2024-12-01"))


class About(unittest.TestCase):
    def test_synopsis_is_cleaned_and_cut(self):
        text = "A boy wakes up.<br /><br />He <b>fights</b> &amp; wins.<br />(Source: Somewhere)"
        self.assertEqual(fetch.clean_text(text), "A boy wakes up.\n\nHe fights & wins.")
        long = "Sentence one. " * 100
        out = fetch.clean_text(long, limit=100)
        self.assertTrue(out.endswith("."))
        self.assertLessEqual(len(out), 100)

    def test_about_collects_what_helps_you_choose(self):
        series = {"description": "Hi", "genres": [{"genre": "Action"}, {"genre": "Drama"}],
                  "categories": [{"category": "A", "votes": 1}, {"category": "B", "votes": 9}],
                  "bayesian_rating": 8.37, "rating_votes": 120, "year": "2020",
                  "authors": [{"name": "X"}, {"name": "Y"}, {"name": "X"}]}
        info = fetch.about(series)
        self.assertEqual(info["genres"], ["Action", "Drama"])
        self.assertEqual(info["tags"], ["B", "A"])
        self.assertEqual((info["rating"], info["votes"], info["year"]), (8.4, 120, "2020"))
        self.assertEqual(info["authors"], ["X", "Y"])


if __name__ == "__main__":
    unittest.main()
