# RankFlow

A tool for people who make ranking Shorts. It runs on your own PC and has two parts: a **website** (localhost:3000) and a **Chrome extension** with save buttons.

New here? Read [README_FIRST.txt](README_FIRST.txt).

## What it does

| Page | What it is for |
|---|---|
| **Today** | Five topics to make today, and which watched channels have a hit |
| **Discover** | New channels with big views, the fastest videos, hot topics, top channels |
| **Clip Finder** | Paste ranking videos. It cuts them into clips, joins the ones that repeat, and opens each in Google Lens. Click a video to watch it with every cut marked. The clips viewers liked most come first, with their place on the card (needs your YouTube key). When YouTube does not hand out a video, the page watches it in YouTube's own player instead (needs the extension) |
| **Library** | All topics and clips of you and your team, with the views, likes and comments of each, and ideas for its label. Sorted by likes or views. Download a clip, or a whole topic in this order, with the number in the name of every file |
| **Bulk Download** | Paste up to 100 links from TikTok, Instagram, YouTube, Reddit and Facebook. They download together and are saved in order, in Downloads or a folder you choose. When YouTube refuses for a while, those videos wait and come by themselves while the page is open |
| **Channels** | Your channels with advice made from your own numbers (make again, stop, how long), your rivals and what works for them |
| **Plan** | Which topic goes on which channel and when, with a warning for repeats |

In Today and Discover, click any topic to see who made it, whether you made it before, and to copy a title request for Claude. **Most viewed** or **Newest** sorts its Shorts, and next to it you choose how old they may be. Shorts under 10K views are left out.

A clip that could not be downloaded gets a **Copy link** button, to paste its link into another downloader.

**Copy for Claude** on a topic in the Library makes one picture with all its clips: eight moments of each, and the ideas for its label and for short texts that build its story, from the comments of the clip (TikTok and YouTube). Paste it into Claude together with your finished video, and Claude knows which clip is which, in whatever order you cut them.

## Working together

A team shares one library. In the Library, **Work together** starts a team and gives you a message for your friends: the download, the steps, and the team code. After that:

- Everybody sees and downloads all topics and clips of the team. Each one shows who found it, and new ones appear by themselves.
- In the extension, everybody can start a topic or add to one of a friend. Before clips go into a topic that already has some, it asks whether to add to it or to start a new one.
- Everybody deletes only what is theirs. The owner of the team can delete everything, remove people, and gets a new code when they do.
- Leaving a team deletes nothing. Everybody keeps their own topics.
- Something deleted by mistake? Settings, **Copy of your library**, brings it back for 30 days.

## Morning message

Turn it on under Settings. Windows then starts `scripts/morning.mjs` every day at 6:00 (task "RankFlow morning message"). It works while RankFlow is closed. What it did last is in `tools/morning.log`. For the phone it uses the free app ntfy. One message costs about 1,600 points.

## Costs

- **YouTube key** (needed for Today, Discover and Channels): free, 10,000 points a day. A new list for Today costs about 800 points. Results are saved, so opening a page again costs nothing.
- **Google Lens** (for finding where a clip came from): free, no key needed.

## Where things are kept

- Topics and clips: in the Supabase database. Once a day RankFlow copies them to `web/data/backup` on this PC, because the free database has no copies of its own.
- Channels, plan, searches, pictures, split videos and the morning message (with your YouTube key while it is on): in `web/data` on this PC. Up to 60 split videos are kept.
- Views, likes and comments of clips: in `web/data/details.json`, asked for again after 14 days. The small pictures for Claude: in `web/data/strips`, for 60 days.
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
database                 the Supabase database: run 1, 2 and 3 in this order for a new one
```

The database files can be run again at any time. `2-team.sql` only adds things. `3-lock.sql` ends versions before 1.4, so everybody updates first. Always run `2-team.sql` again right before it.

`cd web && npm run dev` starts it with live changes. `npm test` checks the parts that work without the internet, and that no other website can use the routes in `web/src/app/api`.
