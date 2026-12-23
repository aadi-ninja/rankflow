// ==========================
// RankFlow Content Script — Facebook
// ==========================
// A save button on top of every video in feeds, groups, pages and Watch, and a
// floating button when the page itself is a single Reel or video.

(function () {
  "use strict";

  const buttons = new WeakMap(); // <video> -> its button

  // ---- Reading the page ----

  // The link of the page itself, when that page is one single video
  function pageUrl() {
    const { pathname, search } = location;
    const reel = pathname.match(/^\/reel\/(\d+)/);
    if (reel) return `https://www.facebook.com/reel/${reel[1]}`;
    const video = pathname.match(/^\/[^/]+\/videos\/(?:[^/]+\/)?(\d+)/);
    const id = video?.[1] || (/^\/watch(\/live)?\/?$/.test(pathname) && new URLSearchParams(search).get("v"));
    return id ? `https://www.facebook.com/watch/?v=${id}` : null;
  }

  function videoUrl(video) {
    const id = video.dataset.rfVideoId || video.closest("[data-video-id]")?.dataset.videoId;
    if (!/^\d+$/.test(id || "")) return null;
    return location.pathname.startsWith("/reel/")
      ? `https://www.facebook.com/reel/${id}`
      : `https://www.facebook.com/watch/?v=${id}`;
  }

  function isVisible(video) {
    const r = video.getBoundingClientRect();
    return r.width >= 180 && r.height >= 140;
  }

  function mainVideo() {
    const onScreen = (v) => {
      const r = v.getBoundingClientRect();
      const w = Math.min(r.right, innerWidth) - Math.max(r.left, 0);
      const h = Math.min(r.bottom, innerHeight) - Math.max(r.top, 0);
      return Math.max(0, w) * Math.max(0, h);
    };
    return [...document.querySelectorAll("video")].sort((a, b) => onScreen(b) - onScreen(a))[0];
  }

  // Goes outwards from the video until it reaches the caption of its post
  function describe(video) {
    let title = "";
    let viewCount = 0;
    let el = video?.parentElement;
    for (let i = 0; el && el !== document.body && i < 30; i++, el = el.parentElement) {
      if (!title) {
        const texts = [...el.querySelectorAll('[dir="auto"]')]
          .filter((t) => !t.closest('[role="button"], button, a, .rf-save-btn'))
          .map((t) => t.innerText.replace(/\s+/g, " ").trim())
          .filter((t) => t.length > 12);
        title = texts.sort((a, b) => b.length - a.length)[0] || "";
      }
      viewCount ||= RankFlow.parseViews(el.innerText);
      if (el.getAttribute("role") === "article" || (title && viewCount)) break;
    }
    return { title, viewCount };
  }

  // A small still from the video. Facebook's own image links stop working after a while.
  function captureFrame(video) {
    if (!video?.videoWidth) return "";
    try {
      const canvas = document.createElement("canvas");
      canvas.width = 240;
      canvas.height = Math.round((240 * video.videoHeight) / video.videoWidth);
      canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL("image/jpeg", 0.7);
    } catch {
      return "";
    }
  }

  function clipFrom(video) {
    const { title, viewCount } = describe(video);
    const pageTitle = document.title.replace(/^\(\d+\)\s*/, "").replace(/\s*\|\s*Facebook$/, "");
    return {
      title: title || (pageTitle !== "Facebook" ? pageTitle : ""),
      viewCount,
      thumbnailUrl: captureFrame(video),
    };
  }

  // ---- Save buttons ----

  // The outermost box that is still exactly the player, so the button sits above its controls
  function playerBox(video) {
    const size = video.getBoundingClientRect();
    let box = null;
    for (let el = video.parentElement; el && el !== document.body; el = el.parentElement) {
      const r = el.getBoundingClientRect();
      if (Math.abs(r.width - size.width) > 60 || Math.abs(r.height - size.height) > 60) break;
      if (getComputedStyle(el).position !== "static") box = el;
    }
    return box;
  }

  function addVideoButton(video) {
    const existing = buttons.get(video);
    if (existing?.isConnected) {
      existing.rfSync();
      return;
    }
    if (!isVisible(video) || !videoUrl(video)) return;
    const box = playerBox(video);
    if (!box) return;

    const btn = RankFlow.createSaveButton({
      platform: "Facebook",
      className: "rf-save-btn rf-card-btn rf-over-video",
      getUrl: () => videoUrl(video),
      getClip: () => clipFrom(video),
    });
    box.appendChild(btn);
    buttons.set(video, btn);
  }

  RankFlow.start((sessionActive) => {
    if (!sessionActive) return;
    if (pageUrl()) {
      document.querySelectorAll(".rf-over-video").forEach((b) => b.remove());
      RankFlow.showFloatingButton({
        platform: "Facebook",
        getUrl: pageUrl,
        getClip: () => clipFrom(mainVideo()),
      });
    } else {
      RankFlow.hideFloatingButton();
      document.querySelectorAll("video").forEach(addVideoButton);
    }
  }, { refreshMs: 1000 }); // video IDs arrive a moment after the video itself
})();
