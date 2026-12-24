// ==========================
// RankFlow Content Script — TikTok
// ==========================
// Save buttons on every video in lists, a floating button when one video is open,
// and a toolbar that sorts a list by its numbers.

(function () {
  "use strict";

  const VIDEO = /^.*\/(?:video|photo)\/(\d+)/;
  const LINKS = "a[href*='/video/'], a[href*='/photo/']";
  const CARDS = [
    '[data-e2e="search_top-item"]',
    '[data-e2e="search-card-desc"]',
    '[data-e2e="user-post-item"]',
    '[data-e2e="recommend-list-item-container"]',
    '[data-e2e="feed-video"]',
    '[class*="DivItemContainer"]',
    '[class*="DivVideoCardContainer"]',
    ".tiktok-ws4x78-DivVideoContainer",
  ].join(",");
  const PLAYER = 'section[class*="SectionActionBarContainer"], [data-e2e="like-icon"]';
  const CAPTION = '[data-e2e="search-card-video-caption"], [data-e2e="browse-video-desc"], [data-e2e="video-desc"]';
  const VIEWS = '[data-e2e="video-views"]'; // on profiles
  const LIKES = '[data-e2e="search-card-like-container"] strong'; // a search only shows likes

  let sorted = false;
  let lastUrl = location.href;

  // ---- Reading the page ----

  const textOf = (el) => el?.textContent.replace(/\s+/g, " ").trim() || "";
  const cleanUrl = (href) => new URL(href, location.origin).href.match(VIDEO)?.[0] || null;

  function videosIn(el) {
    const ids = [...el.querySelectorAll(LINKS)].map((a) => a.href.match(VIDEO)?.[1]).filter(Boolean);
    return new Set(ids).size;
  }

  // Goes up from an element while the parent still holds only that one video
  function wholeCard(el, count = videosIn) {
    while (el.parentElement && el.parentElement !== document.body && count(el.parentElement) <= 1) {
      el = el.parentElement;
    }
    return el;
  }

  const cardUrl = (card) => cleanUrl(card.querySelector(LINKS)?.href || location.href);

  // The link of the open video. In the feed the address of the page does not name
  // the video, but its player does: id="xgwrapper-0-7312345678901234567"
  function openUrl() {
    const own = cleanUrl(location.href);
    if (own) return own;
    const player = RankFlow.mainVideo()?.closest("[id^='xgwrapper-']");
    const id = player?.id.match(/\d{15,}$/)?.[0];
    const author = player?.closest('[data-e2e="recommend-list-item-container"], article')
      ?.querySelector("a[href*='/@']")?.href.match(/\/@[\w.-]+/)?.[0];
    return id ? `https://www.tiktok.com${author || "/@_"}/video/${id}` : null;
  }

  // TikTok writes everything about a video into its page: text, real views and picture
  async function readVideo(url) {
    const id = url.match(VIDEO)[1];
    const readFrom = (page) => {
      const data = JSON.parse(page.getElementById("__UNIVERSAL_DATA_FOR_REHYDRATION__")?.textContent || "{}");
      const item = data.__DEFAULT_SCOPE__?.["webapp.video-detail"]?.itemInfo?.itemStruct;
      return item?.id === id ? item : null;
    };
    try {
      let item = readFrom(document);
      if (!item) {
        const res = await fetch(url, { signal: AbortSignal.timeout(3000) });
        item = readFrom(new DOMParser().parseFromString(await res.text(), "text/html"));
      }
      return {
        title: item.desc?.trim(),
        viewCount: Number(item.stats?.playCount) || 0,
        thumbnailUrl: item.video?.cover || item.video?.originCover || item.imagePost?.cover?.imageURL?.urlList?.[0],
      };
    } catch {
      return {}; // then what the page shows has to do
    }
  }

  // The page title is the caption only on a video's own page, not in a search
  function pageTitle() {
    const title = document.title.replace(/ \| TikTok$/, "");
    return /TikTok Search$|^TikTok\b|\(@[\w.-]+\)$/.test(title) ? "" : title;
  }

  async function clipFrom(url, shown) {
    const real = await readVideo(url);
    const author = url.match(/@[\w.-]{2,}/)?.[0];
    return {
      title: real.title || shown.title || (author ? `TikTok by ${author}` : ""),
      viewCount: real.viewCount || shown.viewCount,
      thumbnailUrl: real.thumbnailUrl || shown.thumbnailUrl,
    };
  }

  const openClip = (url) => clipFrom(url, {
    title: textOf(document.querySelector('[data-e2e="browse-video-desc"], [data-e2e="video-desc"]')) || pageTitle(),
    viewCount: 0,
    thumbnailUrl: RankFlow.mainVideo()?.getAttribute("poster") || RankFlow.captureFrame(RankFlow.mainVideo()),
  });

  function cardClip(card, url) {
    const whole = wholeCard(card);
    // Not the faces of the authors
    const image = [...whole.querySelectorAll("img")].find((i) => i.src.startsWith("https:") && !/avt-|100:100/.test(i.src) && i.width > 50);
    return clipFrom(url, {
      title: textOf(whole.querySelector(CAPTION)) || image?.alt.split(" created by ")[0],
      viewCount: RankFlow.parseCount(textOf(whole.querySelector(VIEWS))),
      thumbnailUrl: whole.querySelector("video")?.getAttribute("poster") || image?.src,
    });
  }

  // ---- Save buttons ----

  function addCardButton(card) {
    const existing = card.querySelector(".rf-save-btn");
    if (existing) return existing.rfSync?.();
    if (!cardUrl(card)) return;

    const like = card.querySelector('[data-e2e="like-icon"], button[aria-label="Like"]');
    const place = card.querySelector('section[class*="SectionActionBarContainer"], [data-e2e="search-card-like-container"], [data-e2e="video-author-avatar"]')
      || like?.closest('section, div[class*="ActionItemContainer"]')
      || card;
    if (getComputedStyle(place).position === "static") place.style.position = "relative";
    place.appendChild(RankFlow.createSaveButton({
      platform: "TikTok",
      className: "rf-save-btn",
      getUrl: () => cardUrl(card),
      getClip: (url) => cardClip(card, url),
    }));
  }

  RankFlow.start((sessionActive) => {
    injectToolbar();
    noticeNewList();
    if (sessionActive) {
      document.querySelectorAll(CARDS).forEach(addCardButton);
      if (cleanUrl(location.href) || document.querySelector(PLAYER)) {
        RankFlow.showFloatingButton({ platform: "TikTok", getUrl: openUrl, getClip: openClip });
      } else {
        RankFlow.hideFloatingButton();
      }
    }
    placeNewVideos();
  }, { refreshMs: 1000 }); // the feed moves on without changing the page

  // ---- Toolbar ----

  function setSortLabel() {
    const btn = document.getElementById("rf-sort-views");
    const word = document.querySelector(VIEWS) ? "Views" : "Likes";
    const text = sorted ? `✅ Sorted by ${word}` : `📊 Sort by ${word}`;
    btn.classList.toggle("rf-active", sorted);
    if (btn.textContent !== text) btn.textContent = text;
  }

  function injectToolbar() {
    if (!document.querySelector(".rf-toolbar")) {
      const toolbar = document.createElement("div");
      toolbar.className = "rf-toolbar";
      toolbar.innerHTML = `
        <div class="rf-toolbar-logo">R</div>
        <div class="rf-toolbar-divider"></div>
        <button class="rf-sort-btn" id="rf-sort-views"></button>
      `;
      document.body.appendChild(toolbar);
      document.getElementById("rf-sort-views").addEventListener("click", sortList);
    }
    setSortLabel();
  }

  // A new search is a new list, so it starts unsorted. Opening a video is not.
  function noticeNewList() {
    if (location.href === lastUrl) return;
    if (!cleanUrl(location.href) && !cleanUrl(lastUrl)) sorted = false;
    lastUrl = location.href;
    setSortLabel();
  }

  // The list, and one entry per video: { el, count, icon }. "el" is always a direct
  // child of the list, so a card is never split into its parts.
  function findGrid() {
    const counts = new Map(); // element -> number of different videos in it
    const count = (el) => {
      if (!counts.has(el)) counts.set(el, videosIn(el));
      return counts.get(el);
    };

    const grids = new Map(); // list -> Set of its cards
    for (const link of document.querySelectorAll(LINKS)) {
      const el = wholeCard(link, count);
      const grid = el.parentElement;
      if (!grid || grid === document.body) continue;
      if (!grids.has(grid)) grids.set(grid, new Set());
      grids.get(grid).add(el);
    }

    const [grid, cards] = [...grids].sort((a, b) => b[1].size - a[1].size)[0] || [];
    if (!grid || cards.size < 2) return null;

    const videos = [...cards].map((el) => {
      const views = el.querySelector(VIEWS);
      const number = views || el.querySelector(LIKES) || el.querySelector("strong");
      return { el, icon: views ? "👁" : "❤", count: RankFlow.parseCount(textOf(number)) };
    });
    return { grid, videos };
  }

  function sortList() {
    const found = findGrid();
    if (!found) return;
    const { grid, videos } = found;

    videos.sort((a, b) => b.count - a.count);
    const canOrder = /grid|flex/.test(getComputedStyle(grid).display);
    videos.forEach((video, i) => {
      // Reorder with CSS where possible. Moving the elements themselves makes
      // TikTok lose track of them.
      if (canOrder) video.el.style.order = i + 1;
      else grid.appendChild(video.el);
      addCountLabel(video);
    });
    sorted = true;
    setSortLabel();
  }

  // Videos loaded while scrolling go after the sorted ones, highest number first.
  // Without this they would jump to the top of the page.
  function placeNewVideos() {
    const found = sorted && findGrid();
    if (!found) return;
    const placed = found.videos.filter((v) => v.el.style.order);
    if (!placed.length) return;
    let last = Math.max(...placed.map((v) => Number(v.el.style.order)));
    found.videos
      .filter((v) => !v.el.style.order)
      .sort((a, b) => b.count - a.count)
      .forEach((video) => {
        video.el.style.order = ++last;
        addCountLabel(video);
      });
  }

  function addCountLabel({ el, icon, count }) {
    if (el.querySelector(".rf-view-label")) return;
    // Label the card itself. Changing the position of the box around the image
    // collapses it, which is what turned every preview black.
    if (getComputedStyle(el).position === "static") el.style.position = "relative";

    const label = document.createElement("div");
    label.className = "rf-view-label";
    label.textContent = `${icon} ${RankFlow.formatCount(count)}`;
    el.appendChild(label);
  }
})();
