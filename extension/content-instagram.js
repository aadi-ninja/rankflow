// ==========================
// RankFlow Content Script — Instagram
// ==========================
// A floating button wherever a video is on the screen: on a Reel's own page, in the
// feed and in messages.

(function () {
  "use strict";

  const POST = /\/((?:reels?|p|tv)\/(?!audio\/)[\w-]+)/;
  const LINKS = "a[href*='/p/'], a[href*='/reel/'], a[href*='/reels/']";

  const cleanUrl = (href) => {
    const post = new URL(href, location.origin).pathname.match(POST);
    return post ? `https://www.instagram.com/${post[1]}/` : null;
  };

  // The part of the page around the video on the screen
  const box = () => RankFlow.mainVideo()?.closest('article, [role="dialog"]');

  // In the feed and in messages the address of the page says nothing about the video,
  // but its post has a link to itself
  function currentUrl() {
    const own = cleanUrl(location.href);
    if (own) return own;
    const links = [...(box()?.querySelectorAll(LINKS) || []), ...document.querySelectorAll('[role="dialog"] a')];
    return links.map((a) => cleanUrl(a.href)).find(Boolean) || null;
  }

  // What Instagram tells every website that wants to show this post
  async function readPost(url) {
    try {
      const res = await fetch(`/api/v1/oembed/?url=${encodeURIComponent(url)}`, { signal: AbortSignal.timeout(3000) });
      const { title, author_name, thumbnail_url } = await res.json();
      return { caption: title?.replace(/\s+/g, " ").trim(), author: author_name, picture: thumbnail_url };
    } catch {
      return {}; // then what the page shows has to do
    }
  }

  // In messages the name at the top is the person who sent the Reel, not its author
  function shownAuthor() {
    if (location.pathname.startsWith("/direct")) return "";
    const names = (box() || document).querySelectorAll('header a[href*="/"] span, header a, h2 a');
    return [...names].map((el) => el.textContent.trim()).find((name) => name.length > 1) || "";
  }

  // Instagram shows likes, seldom views. The number is next to the heart of the post,
  // the smaller hearts belong to comments.
  function readLikes() {
    const heart = [...(box() || document).querySelectorAll('svg[aria-label="Like"], svg[aria-label="Unlike"]')]
      .find((svg) => svg.getBoundingClientRect().width >= 20);
    for (let el = heart?.parentElement, i = 0; el && i < 8; el = el.parentElement, i++) {
      const number = el.innerText.match(/\d[\d.,]*\s*[KMB]?\b/i);
      if (number) return RankFlow.parseCount(number[0]);
    }
    const text = (box() || document.body).innerText.match(/(\d[\d.,]*\s*[KMB]?)\s*(?:views|plays|likes)\b/i);
    return text ? RankFlow.parseCount(text[1]) : 0;
  }

  async function currentClip(url) {
    // First what is on the screen: it may be another video when the answer is here
    const video = RankFlow.mainVideo();
    const shown = {
      author: shownAuthor(),
      viewCount: readLikes(),
      picture: RankFlow.captureFrame(video) || video?.getAttribute("poster"),
    };
    const post = await readPost(url);
    const author = post.author || shown.author;
    return {
      title: post.caption ? [post.caption.slice(0, 150), author].filter(Boolean).join(" · ") : author && `Post by ${author}`,
      viewCount: shown.viewCount,
      thumbnailUrl: post.picture || shown.picture,
    };
  }

  RankFlow.start((sessionActive) => {
    if (sessionActive && document.querySelector("video")) {
      RankFlow.showFloatingButton({
        platform: "Instagram",
        className: "rf-float-save rf-right", // the left side has Instagram's own menu
        getUrl: currentUrl,
        getClip: currentClip,
      });
    } else {
      RankFlow.hideFloatingButton();
    }
  }, { refreshMs: 1000 }); // the feed moves on without changing the page
})();
