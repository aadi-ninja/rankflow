"""Keeps yt-dlp loaded, so a download does not have to wait for it to start.

Reads one JSON object per line:  {"id": "...", "args": [yt-dlp arguments], "seconds": 300}
Writes one JSON object per line: {"id", "percent"} while loading,
{"id", "file": "..."} when a file is complete, and at the end
{"id", "ok": true, "info": {...}} or {"id", "ok": false, "error": "...", "late": true}
"""
import json
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor

import yt_dlp

answers = sys.stdout
sys.stdout = sys.stderr  # nothing else may write into the answers
lock = threading.Lock()
KEEP = ("id", "title", "description", "uploader", "channel", "duration", "webpage_url", "view_count", "like_count", "comment_count", "thumbnail", "width", "height", "upload_date")


def answer(message):
    with lock:
        answers.write(json.dumps(message) + "\n")
        answers.flush()


class Quiet:
    def __init__(self):
        self.errors = []

    def debug(self, message):
        pass

    info = warning = debug

    def error(self, message):
        if "Deprecated Feature" not in message:
            self.errors.append(message)


def work(job):
    log = Quiet()
    highest = 0
    end = time.monotonic() + job.get("seconds", 300)

    def progress(state):
        nonlocal highest
        if time.monotonic() > end:
            raise yt_dlp.utils.DownloadCancelled("The download took too long.")
        total = state.get("total_bytes") or state.get("total_bytes_estimate")
        percent = int(100 * state.get("downloaded_bytes", 0) / total) if total else 0
        if percent > highest:
            highest = min(percent, 100)
            answer({"id": job["id"], "percent": highest})
        if state.get("status") == "finished":
            answer({"id": job["id"], "file": state.get("filename")})

    try:
        options = yt_dlp.parse_options(["--ignore-config", *job["args"]])
        settings = {**options.ydl_opts, "logger": log, "progress_hooks": [progress], "noprogress": True, "quiet": True}
        with yt_dlp.YoutubeDL(settings) as ydl:
            info = ydl.extract_info(options.urls[0], download=not options.ydl_opts.get("simulate"))
            if info and info.get("entries"):
                info = next(iter(info["entries"]), None)
        if not info:
            raise RuntimeError("; ".join(log.errors) or "No video was found at this link.")
        result = {"ok": True, "info": {key: info.get(key) for key in KEEP}}
    except BaseException as error:  # yt-dlp also uses SystemExit for wrong arguments
        result = {"ok": False, "error": str(error) or "; ".join(log.errors), "late": time.monotonic() > end}
    # Only now, because the files of a stopped download stay open until the error is forgotten
    answer({"id": job["id"], **result})


if __name__ == "__main__":
    # Load the parts for these sites now, not during the first download
    for name in ("Youtube", "TikTok", "Instagram", "Reddit", "Facebook"):
        yt_dlp.extractor.get_info_extractor(name)
    answer({"ready": yt_dlp.version.__version__})
    with ThreadPoolExecutor(max_workers=12) as pool:
        for line in sys.stdin:
            if line.strip():
                pool.submit(work, json.loads(line))
