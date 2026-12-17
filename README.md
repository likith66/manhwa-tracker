# Manhwa tracker

Tracks the last chapter you read, shows the cover, the highest available chapter and its release date,
and marks a series as Hiatus when nothing new has appeared for more than two months.

The page is on GitHub Pages and your list lives in a Google Sheet. Chapter data comes from
[MangaUpdates](https://www.mangaupdates.com) and [MangaDex](https://mangadex.org). Both refuse requests from
Google's servers, so a GitHub Action fetches it and stores it in the Sheet, at about 06:00 and 18:00 IST and,
with a token, whenever you open the page and the data is more than 6 hours old.
Without a passphrase the page shows a sample list.

**Wishlist:** the third page (swipe the title). Titles you want to read live in their own `Wishlist` tab of the Sheet.
The check adds a synopsis, genres, rating, year and authors from MangaUpdates. *Start reading* moves a title to the
Library with nothing read. Needs `Code.gs` version 4.

## Set up

1. In your Sheet, open **Extensions → Apps Script** and paste `apps-script/Code.gs`.
2. **Project Settings → Script properties**: `APP_KEY` = a long passphrase.
3. New: **Deploy → New deployment → Web app** (Execute as *Me*, access *Anyone*).
   Updating: **Deploy → Manage deployments → edit → Version: New version**, which keeps the same URL.
4. The URL goes in `web/config.js`.
5. In this repository: **Settings → Secrets and variables → Actions**, add the secret `APP_KEY` (same passphrase).
6. To fetch when you open the page: create a [fine-grained token](https://github.com/settings/personal-access-tokens/new)
   for this repository only, with **Actions: Read and write**, and add it as the script property `GH_TOKEN`.
