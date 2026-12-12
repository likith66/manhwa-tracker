#!/usr/bin/env python3
"""Fetch cover, highest chapter and its release date for every title in the library.

Sources: MangaUpdates (main) and MangaDex (second opinion and better covers).
Writes web/data/series.json and web/covers/. Standard library only.
"""
import datetime as dt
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
DATA = WEB / "data" / "series.json"
COVERS = WEB / "covers"
MU = "https://api.mangaupdates.com/v1"
MD = "https://api.mangadex.org"
AGENT = "manhwa-tracker (+https://github.com/likith66/manhwa-tracker)"
NOT_COMICS = {"Novel", "Artbook", "Doujinshi"}
MATCH = 0.82


def request(url, body=None, raw=False):
    data = json.dumps(body).encode() if body is not None else None
    headers = {"User-Agent": AGENT}
    if data:
        headers["Content-Type"] = "application/json"
    for attempt in range(3):
        time.sleep(1.0 * (attempt * 4 + 1))  # be polite to free APIs
        try:
            with urllib.request.urlopen(urllib.request.Request(url, data, headers), timeout=30) as res:
                payload = res.read()
            return payload if raw else json.loads(payload)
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
    params = [("limit", "10"), ("includes[]", "cover_art"), ("title", names[0])]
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


def save_cover(sid, urls):
    target = COVERS / f"{sid}.jpg"
    if not target.exists():
        for url in urls:
            try:
                data = request(url, raw=True)
            except Exception as error:
                print(f"  cover failed: {error}")
                continue
            if 0 < len(data) <= 600_000:
                COVERS.mkdir(parents=True, exist_ok=True)
                target.write_bytes(data)
                break
    return f"covers/{sid}.jpg" if target.exists() else None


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
    md_rows, md_cover, md_url = [], None, None
    try:
        manga = md_find(sid, names)
        if manga:
            md_url = f"https://mangadex.org/title/{manga['id']}"
            md_rows = md_releases(manga["id"])
            for rel in manga.get("relationships", []):
                name = rel.get("attributes", {}).get("fileName") if rel["type"] == "cover_art" else None
                if name:
                    md_cover = f"https://uploads.mangadex.org/covers/{manga['id']}/{name}.512.jpg"
    except Exception as error:  # MangaDex is optional
        print(f"  MangaDex skipped: {error}")

    latest, date = highest(mu_rows + md_rows)
    image = (series.get("image") or {}).get("url") or {}
    status = series.get("status") or ""
    stated = status_count(status)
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
        "completed": bool(re.search(r"complete", status, re.I)) and not re.search(r"ongoing", status, re.I)
                     and not (stated and latest and latest > stated),  # a sequel season carried on
        "onHiatus": bool(re.search(r"hiatus", status, re.I)),
        "status": status,
        "cover": save_cover(sid, [u for u in (md_cover, image.get("original"), image.get("thumb")) if u]),
        "url": series.get("url"),
        "mdUrl": md_url,
        "candidates": candidates,
    }


def load_library():
    """The Google Sheet when configured, plus the seed list otherwise."""
    config = (WEB / "config.js").read_text()
    url = re.search(r"apiUrl:\s*'([^']*)'", config)
    key = os.environ.get("APP_KEY")
    if url and url.group(1) and key:
        reply = request(url.group(1), {"key": key, "action": "list"})
        if not reply.get("ok"):
            raise SystemExit(f"Sheet refused the request: {reply.get('error')}")
        if reply["items"]:
            return reply["items"]
    return json.loads((WEB / "data" / "library.json").read_text())


def main():
    old = json.loads(DATA.read_text())["series"] if DATA.exists() else {}
    library = load_library()
    result, failed = {}, []
    for entry in library:
        previous = old.get(entry["id"], {})
        try:
            result[entry["id"]] = lookup(entry, previous)
        except Exception as error:
            print(f"  FAILED {entry['title']}: {error}")
            failed.append(entry["title"])
            if previous:
                result[entry["id"]] = previous
        info = result.get(entry["id"], {})
        print(f"{entry['title']} (read {entry.get('read')}) -> {info.get('name')} "
              f"ch {info.get('latest')} on {info.get('date')}", flush=True)
    used = {v.get("cover") for v in result.values()}
    for old_cover in COVERS.glob("*.jpg"):
        if f"covers/{old_cover.name}" not in used:
            old_cover.unlink()
    now = dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")
    DATA.write_text(json.dumps({"updatedAt": now, "series": result}, indent=1, ensure_ascii=False) + "\n")
    if library and len(failed) == len(library):
        raise SystemExit("Every lookup failed")


if __name__ == "__main__":
    main()
