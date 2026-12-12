# Manhwa tracker

Tracks the last chapter you read, shows the cover, the highest available chapter and its release date,
and marks a series as Hiatus when nothing new has appeared for more than two months.

The page is on GitHub Pages. Your list lives in a Google Sheet, and its Apps Script fetches chapter data
from [MangaUpdates](https://www.mangaupdates.com) and [MangaDex](https://mangadex.org) when you open the page
(anything older than 6 hours is checked again). Without a passphrase the page shows a sample list.

## Set up or update the script

1. In your Sheet, open **Extensions → Apps Script** and replace the code with `apps-script/Code.gs`.
2. **Project Settings → Script properties**: `APP_KEY` = a long passphrase.
   Then choose `setup` in the function list, press **Run** and allow access (once).
3. New: **Deploy → New deployment → Web app** (Execute as *Me*, access *Anyone*).
   Updating: **Deploy → Manage deployments → edit → Version: New version**, which keeps the same URL.
4. The URL goes in `web/config.js`.
5. Optional: run `installTrigger` once in the editor to also refresh every 6 hours.

Opening the web app URL in a browser shows whether both sources answer.
