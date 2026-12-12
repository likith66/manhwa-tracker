# Manhwa tracker

Tracks the last chapter you read, shows the cover, the highest available chapter and its release date,
and marks a series as Hiatus when nothing new has appeared for more than two months.

Chapter data comes from [MangaUpdates](https://www.mangaupdates.com) and [MangaDex](https://mangadex.org).
A GitHub Action refreshes it at about 06:00 and 18:00 IST.

## Turn it on

In the repository: **Settings → Pages → Source: GitHub Actions**. Then **Actions → Update chapters and deploy → Run workflow**.

## Sync with a Google Sheet (optional)

Without this, progress stays in the browser you use.

1. Create a Google Sheet, open **Extensions → Apps Script**, and paste `apps-script/Code.gs`.
2. In **Project Settings → Script properties**, add `APP_KEY` with a long passphrase.
3. **Deploy → New deployment → Web app**. Execute as *Me*, access *Anyone*. Copy the URL.
4. Put the URL in `web/config.js`.
5. In the repository: **Settings → Secrets and variables → Actions**, add the secret `APP_KEY`.
6. On the site, tap **Sync** and enter the passphrase.

An empty sheet is filled with the list in your browser. With sync on, titles you add are fetched at the next run.

Note that the repository and site are public, so `web/data` shows which titles are tracked.
