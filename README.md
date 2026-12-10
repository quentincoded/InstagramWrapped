# Instagram Wrapped

A Spotify-Wrapped-style year in review for your Instagram data. It runs fully offline in your browser, so your data never leaves your computer.

## 1. Export your Instagram data

1. Instagram (app or instagram.com) → **Profile** → **☰ menu** → **Accounts Center**
2. **Your information and permissions** → **Export your information** (formerly "Download your information")
3. **Create export** → choose your Instagram account → **Export to device**
4. Options:
   - **Customize information:** All available information
   - **Date range:** All time
   - **Format: JSON** (required; the HTML format can't be analysed)
   - **Media quality:** Low (smaller download)
5. **Start export**. Instagram emails you when it's ready (minutes to ~2 days).
6. Download the ZIP file(s) from the same page. Large accounts get several parts.

## 2. Open the dashboard

Double-click `index.html` (Chrome, Edge, Firefox or Safari). Then drop the ZIP file(s) in, or pick the unzipped folder.
No install and no server needed.

- **Wrapped**: story slides (tap or use the arrow keys). On the last slide, **Download image** saves the summary card as a 1080×1920 PNG (story format). The dashboard has the same button.
- **Dashboard**: monthly activity, a GitHub-style daily grid (days with no recorded activity and your longest break), a weekday × hour heatmap, top accounts, top chats and follower growth
- **Time on reels (estimate)**: the export has no watch time, so the number is estimated. Reels you liked, saved, commented on or shared in DMs give a minimum. Your liked reels × "you like 1 in N reels you watch" (default: 1 in 2) × the average reel length give the estimate. You can change both assumptions, and if your export contains `videos_watched.json`, you can calibrate N from your own data.
- **Data check**: which export files were recognized and how many records each has. Look here first if something seems missing.

## Try it without your own data

```bash
python3 tools/make_sample_export.py sample_instagram_export.zip
```
This writes a fake export in the real format. Drop it into the page.

## Files

- `js/zip.js`: tiny ZIP reader (native `DecompressionStream`, ZIP64). It reads only the JSON files, never the photos and videos.
- `js/parser.js`: recognizes the export files and handles Instagram's format variants and broken UTF-8 text.
- `js/stats.js`: computes the Wrapped numbers per year.
- `js/share.js`: draws the summary card PNG.
- `js/charts.js`, `js/app.js`, `css/style.css`: the UI.
