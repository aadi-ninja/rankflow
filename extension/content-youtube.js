// ==========================
// RankFlow Content Script — YouTube
// ==========================
// Save buttons on every video and Short in lists, plus a floating button on
// the watch page and in the Shorts player. Also adds the "Sort by Views" toolbar.

(function () {
  "use strict";

  const CARDS = [
    "ytd-video-renderer",
    "ytd-rich-item-renderer",
    "ytd-grid-video-renderer",
    "ytd-compact-video-renderer",
    "ytd-playlist-video-renderer",
    "yt-lockup-view-model",
    "ytm-shorts-lockup-view-model-v2",
    "ytm-shorts-lockup-view-model",
  ].join(",");

  // ---- Reading the page ----

  // Clean link without playlist, timestamp or tracking parts
  function cleanUrl(href) {
    const url = new URL(href, location.origin);
    const short = url.pathname.match(/^\/shorts\/([\w-]{11})/);
    if (short) return `https://www.youtube.com/shorts/${short[1]}`;
    const id = url.pathname === "/watch" && url.searchParams.get("v");
    return id ? `https://www.youtube.com/watch?v=${id}` : null;
  }

  function cardUrl(card) {
    for (const link of card.querySelectorAll("a[href*='/watch?'], a[href*='/shorts/']")) {
      const url = cleanUrl(link.href);
      if (!url) continue;
      // A mix or playlist tile is not a single video
      if (link.href.includes("list=") && card.querySelector("yt-collection-thumbnail-view-model")) return null;
      return url;
    }
    return null;
  }

  function cardTitle(card) {
    const el = card.querySelector("#video-title, h3");
    return el?.getAttribute("title")?.trim() || el?.textContent?.trim() || "";
  }

  function cardViews(card) {
    const text = card.innerText || "";
    // Newer layouts show just "6.3M" on its own line, without the word "views"
    const bare = text.split("\n").map((l) => l.trim())
      .find((l) => /^\d[\d.,]*\s?(k|m|b|lakh|crore|l|cr)?$/i.test(l));
    return RankFlow.parseViews(text.replace(cardTitle(card), "")) || RankFlow.parseCount(bare);
  }

  function thumbnailFor(url) {
    return `https://i.ytimg.com/vi/${url.slice(-11)}/hqdefault.jpg`;
  }

  // The Shorts player does not show views, so read them from the video's own page
  async function fetchDetails(url) {
    try {
      const res = await fetch(`/watch?v=${url.slice(-11)}`, { signal: AbortSignal.timeout(5000) });
      const html = await res.text();
      const details = html.match(/"videoDetails":\{.*?"viewCount":"(\d+)"/s);
      const title = html.match(/<meta name="title" content="([^"]*)"/)?.[1] || "";
      const decoder = document.createElement("textarea");
      decoder.innerHTML = title;
      return { viewCount: Number(details?.[1] || 0), title: decoder.value };
    } catch {
      return { viewCount: 0, title: "" };
    }
  }

  async function currentVideoClip(url) {
    const details = await fetchDetails(url);
    return {
      title: details.title || document.title.replace(/^\(\d+\)\s*/, "").replace(/ - YouTube$/, ""),
      viewCount: details.viewCount || RankFlow.parseViews(document.querySelector("ytd-watch-metadata #info")?.textContent),
      thumbnailUrl: thumbnailFor(url),
    };
  }

  // ---- Save buttons ----

  function addCardButton(card) {
    if (card.parentElement?.closest(CARDS)) return; // a card inside a card
    const existing = card.querySelector(".rf-save-btn");
    if (existing) {
      if (cardUrl(card)) existing.rfSync?.();
      else existing.remove();
      return;
    }
    if (!cardUrl(card)) return;

    const btn = RankFlow.createSaveButton({
      platform: "YouTube",
      className: "rf-save-btn rf-card-btn",
      getUrl: () => cardUrl(card),
      getClip: (url) => ({
        title: cardTitle(card),
        viewCount: cardViews(card),
        thumbnailUrl: thumbnailFor(url),
      }),
    });
    (card.querySelector("#meta, #details") || card).appendChild(btn);
  }

  RankFlow.start((sessionActive) => {
    injectToolbar();
    if (!sessionActive) return;
    document.querySelectorAll(CARDS).forEach(addCardButton);
    if (cleanUrl(location.href)) {
      RankFlow.showFloatingButton({
        platform: "YouTube",
        getUrl: () => cleanUrl(location.href),
        getClip: currentVideoClip,
      });
    } else {
      RankFlow.hideFloatingButton();
    }
  });

  // ---- Toolbar ----

  function isListPage() {
    const path = location.pathname;
    return path === "/" || path === "/results" || path.startsWith("/@") || path.startsWith("/hashtag");
  }

  function injectToolbar() {
    const existing = document.querySelector(".rf-toolbar");
    if (!isListPage()) {
      existing?.remove();
      return;
    }
    if (existing) return;

    const toolbar = document.createElement("div");
    toolbar.className = "rf-toolbar";
    toolbar.innerHTML = `
      <div class="rf-toolbar-logo">R</div>
      <div class="rf-toolbar-divider"></div>
      <button class="rf-sort-btn" id="rf-sort-views">📊 Sort by Views</button>
    `;
    document.body.appendChild(toolbar);
    toolbar.querySelector("#rf-sort-views").addEventListener("click", sortByViews);
  }

  function sortByViews() {
    const container = document.querySelector(
      "ytd-section-list-renderer #contents, ytd-rich-grid-renderer #contents"
    );
    if (!container) return;

    const videos = Array.from(container.querySelectorAll("ytd-video-renderer, ytd-rich-item-renderer"))
      .map((el) => ({ el, views: cardViews(el) }))
      .sort((a, b) => b.views - a.views);

    for (const { el, views } of videos) {
      container.appendChild(el);
      addViewLabel(el, views);
    }

    const btn = document.getElementById("rf-sort-views");
    btn?.classList.add("rf-active");
    if (btn) btn.textContent = "✅ Sorted by Views";
  }

  function addViewLabel(el, views) {
    if (el.querySelector(".rf-view-label")) return;
    const thumb = el.querySelector("ytd-thumbnail, #thumbnail, yt-thumbnail-view-model");
    if (!thumb) return;
    if (getComputedStyle(thumb).position === "static") thumb.style.position = "relative";
    const label = document.createElement("div");
    label.className = "rf-view-label";
    label.textContent = "👁 " + RankFlow.formatCount(views);
    thumb.appendChild(label);
  }
})();
