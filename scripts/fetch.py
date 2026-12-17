#!/usr/bin/env python3
"""Fetch cover, highest chapter and its release date for every title in the library.

Sources: MangaUpdates (main, and covers) and MangaDex (second opinion).
Reads the list from your Google Sheet and writes the results back to it. Standard library only.
Logs never include titles, because the logs of a public repository are public.
"""
import datetime as dt
import html
import difflib
import json
import os
import pathlib
import re
import time
import urllib.parse
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
WEB = ROOT / "web"
MU = "https://api.mangaupdates.com/v1"
MD = "https://api.mangadex.org"
AGENT = "manhwa-tracker (+https://github.com/likith66/manhwa-tracker)"
NOT_COMICS = {"Novel", "Artbook", "Doujinshi"}
MATCH = 0.82
BATCH = 4
STALE = dt.timedelta(hours=5)


def request(url, body=None):
    data = json.dumps(body).encode() if body is not None else None
    headers = {"User-Agent": AGENT}
    if data:
        headers["Content-Type"] = "application/json"
    for attempt in range(3):
        time.sleep(1.0 * (attempt * 4 + 1))  # be polite to free APIs
        try:
            with urllib.request.urlopen(urllib.request.Request(url, data, headers), timeout=30) as res:
                return json.loads(res.read())
        except Exception:
            if attempt == 2:
                raise


def normalise(text):
    text = re.sub(r"\([^)]*\)", "", text.lower())
    text = re.sub(r"['’]", "", text)
    words = re.sub(r"[^a-z0-9]+", " ", text).split()
    return " ".join(w for w in words if w not in ("the", "a", "an"))


def similarity(a, b):
    return difflib.SequenceMatcher(None, normalise(a), normalise(b)).ratio()


def base36(number):
    digits, out = "0123456789abcdefghijklmnopqrstuvwxyz", ""
    while number:
        number, rest = divmod(number, 36)
        out = digits[rest] + out
    return out or "0"


def chapter_number(text):
    """'199-200' -> 200, 'S2 45' -> 45, 'Extra' -> None."""
    text = re.sub(r"\b(s|season|v|vol\.?)\s*\d+", " ", str(text or ""), flags=re.I)
    numbers = [float(n) for n in re.findall(r"\d+(?:\.\d+)?", text)]
    if not numbers:
        return None
    best = max(numbers)
    return int(best) if best.is_integer() else best


def highest(releases):
    """releases: [(chapter, 'YYYY-MM-DD')]. Returns the top chapter and its first release date."""
    valid = [(c, d) for c, d in releases if c is not None]
    if not valid:
        return None, None
    top = max(c for c, _ in valid)
    dates = [d for c, d in valid if c == top and d]
    return top, (min(dates) if dates else None)


def status_count(status):
    """The chapter total MangaUpdates states, e.g. '250 Chapters (Ongoing)'."""
    found = re.search(r"(\d+)\s+Chapters", status, re.I)
    return int(found.group(1)) if found else None


def clean_text(text, limit=900):
    """A readable synopsis: no markup, no source credit, cut at a sentence."""
    text = html.unescape(re.sub(r"<br\s*/?>", "\n", text or "", flags=re.I))
    text = re.sub(r"<[^>]+>|\[/?[a-z]+\]", "", text)
    text = re.sub(r"\n?\s*\(?(?:source|translated)[^\n]*$", "", text.strip(), flags=re.I)
    text = re.sub(r"\n{3,}", "\n\n", text).strip()
    if len(text) <= limit:
        return text
    cut = text[:limit]
    stop = max(cut.rfind(". "), cut.rfind("! "), cut.rfind("? "))
    return (cut[: stop + 1] if stop > limit // 2 else cut.rsplit(" ", 1)[0] + "…")


def about(series):
    """What helps decide whether to start a series."""
    cats = sorted(series.get("categories") or [], key=lambda c: -(c.get("votes") or 0))
    people = []
    for a in series.get("authors") or []:
        if a.get("name") and a["name"] not in people:
            people.append(a["name"])
    rating = series.get("bayesian_rating")
    return {
        "description": clean_text(series.get("description")),
        "genres": [g["genre"] for g in series.get("genres") or [] if g.get("genre")],
        "tags": [c["category"] for c in cats if c.get("category")][:8],
        "rating": round(float(rating), 1) if rating else None,
        "votes": series.get("rating_votes") or None,
        "year": series.get("year") or None,
        "authors": people[:3],
    }


def run_state(status):
    """The part of the status that is about chapters; printed volumes can still be coming out."""
    if status_count(status):
        status = re.sub(r"\d+\s+Volumes?[^()\n]*\([^)]*\)", "", status, flags=re.I)
    return status.lower()


def carried_on(latest, stated, date):
    """Has a finished series really continued? Creator's notes and extras go a little past the total."""
    if not stated or not latest or latest <= stated:
        return False
    recent = bool(date) and date >= (dt.date.today() - dt.timedelta(days=62)).isoformat()
    return recent or latest - stated > 10


def mu_search(entry):
    """Return (best_id_or_None, candidates)."""
    names = [n for n in (entry.get("alt"), entry["title"]) if n]
    found = {}
    for name in names:
        results = request(f"{MU}/series/search", {"search": name, "perpage": 15}).get("results", [])
        for rank, result in enumerate(results):
            record = result.get("record", {})
            if record.get("type") in NOT_COMICS:
                continue
            titles = [t for t in (record.get("title"), result.get("hit_title")) if t]
            score = max(similarity(n, t) for n in names for t in titles)
            score += 0.02 if record.get("type") == "Manhwa" else 0
            score -= rank * 0.001
            sid = record.get("series_id")
            if sid and score > found.get(sid, {}).get("score", 0):
                found[sid] = {"muId": str(sid), "title": record.get("title"), "type": record.get("type"),
                              "year": record.get("year"), "url": record.get("url"), "score": round(score, 3)}
        if any(c["score"] >= 0.99 for c in found.values()):
            break
    candidates = sorted(found.values(), key=lambda c: -c["score"])[:6]
    best = candidates[0]["muId"] if candidates and candidates[0]["score"] >= MATCH else None
    return best, candidates


def mu_details(sid):
    series = request(f"{MU}/series/{sid}")
    body = {"search": str(sid), "search_type": "series", "perpage": 40, "orderby": "date", "asc": "desc"}
    rows = request(f"{MU}/releases/search", body).get("results", [])
    releases = [(chapter_number(r["record"].get("chapter")), r["record"].get("release_date")) for r in rows]
    return series, releases


def md_find(sid, names):
    params = [("limit", "10"), ("title", names[0])]
    params += [("contentRating[]", r) for r in ("safe", "suggestive", "erotica")]
    mangas = request(f"{MD}/manga?{urllib.parse.urlencode(params)}").get("data", [])
    slug = base36(int(sid))
    for manga in mangas:  # MangaDex links its entries to MangaUpdates: the safest match
        if (manga["attributes"].get("links") or {}).get("mu") == slug:
            return manga
    for manga in mangas:
        attr = manga["attributes"]
        if attr.get("originalLanguage") not in ("ko", "zh", "zh-hk") or (attr.get("links") or {}).get("mu"):
            continue
        titles = list(attr.get("title", {}).values())
        titles += [v for alt in attr.get("altTitles", []) for v in alt.values()]
        if any(similarity(n, t) >= 0.93 for n in names for t in titles):
            return manga
    return None


def md_releases(mid):
    params = [("translatedLanguage[]", "en"), ("order[chapter]", "desc"), ("limit", "30")]
    params += [("contentRating[]", r) for r in ("safe", "suggestive", "erotica")]
    rows = request(f"{MD}/manga/{mid}/feed?{urllib.parse.urlencode(params)}").get("data", [])
    return [(chapter_number(r["attributes"].get("chapter")), (r["attributes"].get("publishAt") or "")[:10] or None)
            for r in rows]


def lookup(entry, previous):
    sid = str(entry.get("muId") or "")
    candidates = previous.get("candidates", [])
    if not sid:
        if previous.get("muId") and previous.get("query") == entry["title"]:
            sid = previous["muId"]
        else:
            sid, candidates = mu_search(entry)
    if not sid:
        return {"query": entry["title"], "muId": None, "candidates": candidates}

    series, mu_rows = mu_details(sid)
    names = [n for n in (series.get("title"), entry.get("alt"), entry["title"]) if n]
    md_rows, md_url = [], None
    try:
        manga = md_find(sid, names)
        if manga:
            md_url = f"https://mangadex.org/title/{manga['id']}"
            md_rows = md_releases(manga["id"])
    except Exception as error:  # MangaDex is optional
        print(f"MangaDex skipped: {error}")

    latest, date = highest(mu_rows + md_rows)
    seen = [d for _, d in mu_rows + md_rows if d]  # any release at all, even extras and unnumbered ones
    activity = max(seen) if seen else None
    image = (series.get("image") or {}).get("url") or {}
    status = series.get("status") or ""
    stated = status_count(status)
    state = run_state(status)
    if stated and (latest is None or stated > latest):  # official releases often go unlogged
        latest, date = stated, None
    if latest is None:
        latest = series.get("latest_chapter") or None
    return {
        "query": entry["title"],
        "muId": sid,
        "name": series.get("title"),
        "type": series.get("type"),
        "latest": latest,
        "date": date,
        "activity": activity,
        "completed": "complete" in state and "ongoing" not in state
                     and not carried_on(latest, stated, date),  # a sequel season
        "onHiatus": "hiatus" in state,
        "status": status,
        **about(series),
        "cover": image.get("original") or image.get("thumb"),  # MangaDex forbids linking to its covers
        "url": series.get("url"),
        "mdUrl": md_url,
        "candidates": candidates,
    }


def sheet(action, **extra):
    config = (WEB / "config.js").read_text()
    url = re.search(r"apiUrl:\s*'([^']+)'", config).group(1)
    reply = request(url, {"key": os.environ["APP_KEY"], "action": action, **extra})
    if not reply.get("ok"):
        raise SystemExit(f"The sheet refused the request: {reply.get('error')}")
    return reply


def is_due(item, now):
    checked = item.get("checkedAt")
    if not checked or (item.get("info") or {}).get("error"):
        return True
    return now - dt.datetime.fromisoformat(checked.replace("Z", "+00:00")) > STALE


def check_all(label, items, force, now, save_action):
    """Look up what is due in one list and post it back in batches."""
    due = [i for i in items if force or is_due(i, now)]
    print(f"{len(due)} of {len(items)} {label} to check", flush=True)
    results, failed = [], 0
    for number, item in enumerate(due, 1):
        previous = item.get("info") or {}
        try:
            info = lookup(item, previous)
        except Exception as error:
            failed += 1
            print(f"{label.capitalize()} {number} failed: {error}", flush=True)
            info = {**previous, "error": str(error)}
        results.append({"id": item["id"], "title": item["title"], "muId": str(item.get("muId") or ""), "info": info,
                        "checkedAt": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")})
        if len(results) == BATCH or number == len(due):  # the page fills in as batches arrive
            sheet(save_action, results=results)
            print(f"Saved {number} of {len(due)} {label}", flush=True)
            results = []
    return len(due), failed


def main():
    if not os.environ.get("APP_KEY"):
        raise SystemExit("Add the APP_KEY repository secret: Settings -> Secrets and variables -> Actions")
    reply = sheet("list")
    if (reply.get("version") or 0) < 3:
        raise SystemExit("Update Code.gs in Apps Script and deploy a new version")
    now = dt.datetime.now(dt.timezone.utc)
    force = os.environ.get("FORCE") == "true"
    due, failed = check_all("titles", reply["items"], force, now, "store")
    if reply.get("wishlist") is not None:  # needs Code.gs version 4
        more, bad = check_all("wishlist titles", reply["wishlist"], force, now, "wstore")
        due, failed = due + more, failed + bad
    if due and failed == due:
        raise SystemExit("Every lookup failed")


if __name__ == "__main__":
    main()
