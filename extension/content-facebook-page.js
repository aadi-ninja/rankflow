// ==========================
// RankFlow — Facebook video ID reader
// ==========================
// Runs in the page's own world (see "world": "MAIN" in manifest.json), because
// Facebook keeps the ID of a feed video only in its player's React data. The ID
// is copied to a data attribute that content-facebook.js can read.

(function () {
  "use strict";

  function videoId(video) {
    const key = Object.keys(video).find((k) => k.startsWith("__reactFiber$"));
    let fiber = key && video[key];
    for (let i = 0; fiber && i < 40; i++, fiber = fiber.return) {
      const props = fiber.memoizedProps;
      const meta =
        props?.coreVideoPlayerMetaData ||
        props?.coreVideoPlayerProps?.coreVideoPlayerMetaData ||
        props?.children?.props?.coreVideoPlayerMetaData;
      if (meta?.videoFBID) return String(meta.videoFBID);
    }
    return null;
  }

  // Repeated, because Facebook reuses the same <video> for different clips
  setInterval(() => {
    for (const video of document.querySelectorAll("video")) {
      const id = videoId(video);
      if (id && video.dataset.rfVideoId !== id) video.dataset.rfVideoId = id;
      else if (!id && video.dataset.rfVideoId) delete video.dataset.rfVideoId;
    }
  }, 500);
})();
