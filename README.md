# RankFlow

A tool for people who make ranking Shorts. It runs on your own PC and has two parts: a **website** (localhost:3000) and a **Chrome extension** with save buttons.

New here? Read [README_FIRST.txt](README_FIRST.txt).

## What it does

| Page | What it is for |
|---|---|
| **Today** | Five topics to make today, and which watched channels have a hit |
| **Discover** | New channels with big views, the fastest videos, hot topics, top channels |
| **Clip Finder** | Paste ranking videos. It cuts them into clips, joins the ones that repeat, and opens each in Google Lens. Click a video to watch it with every cut marked |
| **Library** | Clips saved with the extension, one by one or all of a topic in order. Delete clips and topics you don't need |
| **Channels** | Your channels with advice made from your own numbers (make again, stop, how long), your rivals and what works for them |
| **Plan** | Which topic goes on which channel and when, with a warning for repeats |

Click any topic to see who made it, whether you made it before, and to copy a title request for Claude.

## Morning message

Turn it on under Settings. Windows then starts `scripts/morning.mjs` every day at 6:00 (task "RankFlow morning message"). It works while RankFlow is closed. What it did last is in `tools/morning.log`. For the phone it uses the free app ntfy. One message costs about 1,600 points.

## Costs

- **YouTube key** (needed for Today, Discover and Channels): free, 10,000 points a day. A new list for Today costs about 800 points. Results are saved, so opening a page again costs nothing.
- **Google Lens** (for finding where a clip came from): free, no key needed.

## Where things are kept

- Topics and clips: in the Supabase database.
- Channels, plan, searches, split videos and the morning message (with your YouTube key while it is on): in `web/data` on this PC. Up to 60 split videos are kept.
- `tools/yt-dlp`: RankFlow's own video downloader, updated once a day when RankFlow starts.

## Instagram

Some Instagram videos need a login. Save your cookies as `web/cookies.txt`. This file is like a password: never share it. Git leaves it out.

## For developers

```
Install-RankFlow.bat     the one file a new user needs
Start-RankFlow.bat       starts and updates RankFlow
scripts/rankflow.mjs     what both of them do
web/src                  the website (Next.js)
web/engine               splitting and comparing videos, in the background
extension                the Chrome extension
supabase-schema.sql      a new database
supabase-lock.sql        closes the database, so users only reach their own things
supabase-unlock.sql      undoes that
```

`cd web && npm run dev` starts it with live changes.
