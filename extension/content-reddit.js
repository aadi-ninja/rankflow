// ==========================
// RankFlow Content Script — Reddit
// ==========================
// A save button under every video post in feeds, and a floating button on a
// post's own page. Works on www.reddit.com and old.reddit.com.

(function () {
  "use strict";

  const VIDEO_LINK = /v\.redd\.it|youtube\.com|youtu\.be|streamable\.com|tiktok\.com|instagram\.com\/(reel|p)|facebook\.com|fb\.watch|\.mp4|\.gifv/i;
  const buttons = new WeakMap(); // post element -> its button

  // Both designs keep what we need in attributes of the post element
  function readPost(el) {
    const isOld = el.matches(".thing");
    const get = (name) => el.getAttribute(isOld ? `data-${name}` : name) || "";
    const media = isOld ? get("url") : get("content-href");
    const player = el.querySelector("shreddit-player, shreddit-player-2, video");
    const image = [...el.querySelectorAll("img")].find((i) => /preview\.redd\.it|redditmedia/.test(i.src));

    return {
      permalink: get("permalink"),
      media,
      isVideo: get("post-type") === "video" || !!player || VIDEO_LINK.test(media),
      title: isOld ? el.querySelector("a.title")?.textContent : get("post-title"),
      score: Number(get("score")) || 0,
      thumbnail: player?.getAttribute("poster") || image?.src || "",
    };
  }

  // Keeps the direct video address behind the "#": the post link still opens as
  // normal, and the downloader can use it if Reddit refuses the post itself.
  function postUrl(el) {
    const { permalink, media, isVideo } = readPost(el);
    if (!isVideo || !permalink.includes("/comments/")) return null;
    const direct = media.match(/v\.redd\.it\/\w+/);
    return new URL(permalink, "https://www.reddit.com").href + (direct ? `#${direct[0]}` : "");
  }

  function clipFrom(el) {
    const post = readPost(el);
    return { title: post.title?.trim(), viewCount: post.score, thumbnailUrl: post.thumbnail };
  }

  // The post whose own page this is, if any
  function pagePost() {
    const id = location.pathname.match(/\/comments\/(\w+)/)?.[1];
    if (!id) return null;
    const posts = [...document.querySelectorAll("shreddit-post, .thing.link")];
    return posts.find((p) => readPost(p).permalink.includes(`/comments/${id}`)) || null;
  }

  function addPostButton(post) {
    const existing = buttons.get(post);
    if (existing?.isConnected) {
      existing.rfSync();
      return;
    }
    if (!postUrl(post)) return;

    const btn = RankFlow.createSaveButton({
      platform: "Reddit",
      className: "rf-save-btn rf-card-btn",
      getUrl: () => postUrl(post),
      getClip: () => clipFrom(post),
    });
    // Next to the new post element, not inside it: it only shows children it knows
    if (post.matches(".thing")) (post.querySelector(".entry") || post).appendChild(btn);
    else post.after(btn);
    buttons.set(post, btn);
  }

  RankFlow.start((sessionActive) => {
    if (!sessionActive) return;
    const main = pagePost();
    if (main && postUrl(main)) {
      RankFlow.showFloatingButton({
        platform: "Reddit",
        getUrl: () => { const p = pagePost(); return p && postUrl(p); },
        getClip: () => clipFrom(pagePost()),
      });
    } else {
      RankFlow.hideFloatingButton();
    }
    document.querySelectorAll("shreddit-post, .thing.link").forEach((p) => {
      if (p !== main) addPostButton(p);
    });
  });
})();
