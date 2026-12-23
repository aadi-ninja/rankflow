// ==========================
// RankFlow Content Script — TikTok
// ==========================
// Injects "Save Clip" buttons and a "Sort by Views" toolbar on TikTok search pages.

(function () {
  "use strict";

  let sessionActive = false;
  let sorted = false;
  const savedUrls = new Map(); // url -> clipId

  // Check initial session state
  chrome.runtime.sendMessage({ type: "GET_SESSION" }, (session) => {
    sessionActive = !!(session && session.id);
    init();
  });

  // Listen for session changes
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === "SESSION_STARTED") {
      sessionActive = true;
      injectSaveButtons();
    }
    if (msg.type === "SESSION_ENDED") {
      sessionActive = false;
      removeSaveButtons();
    }
  });

  function init() {
    injectToolbar();
    if (sessionActive) {
      injectSaveButtons();
    }
    observeNewVideos();
  }

  // ---- Toolbar ----

  function injectToolbar() {
    if (document.querySelector(".rf-toolbar")) return;

    const toolbar = document.createElement("div");
    toolbar.className = "rf-toolbar";
    toolbar.innerHTML = `
      <div class="rf-toolbar-logo">R</div>
      <div class="rf-toolbar-divider"></div>
      <button class="rf-sort-btn" id="rf-sort-views">📊 Sort by Views</button>
    `;
    document.body.appendChild(toolbar);

    document.getElementById("rf-sort-views").addEventListener("click", () => {
      sortByViews();
    });
  }

  // The search grid, and one entry per video: { el, views }. "el" is always a
  // direct child of the grid, so a card is never split into its parts.
  function findGrid() {
    const counts = new Map(); // element -> number of different videos in it
    const videoCount = (el) => {
      if (!counts.has(el)) {
        const ids = Array.from(el.querySelectorAll("a[href*='/video/'], a[href*='/photo/']"))
          .map((a) => a.href.match(/\/(?:video|photo)\/(\d+)/)?.[1])
          .filter(Boolean);
        counts.set(el, new Set(ids).size);
      }
      return counts.get(el);
    };

    // From each video link, go up while the parent still holds only that video
    const grids = new Map(); // grid element -> Set of its cards
    for (const link of document.querySelectorAll("a[href*='/video/'], a[href*='/photo/']")) {
      let el = link;
      while (el.parentElement && el.parentElement !== document.body && videoCount(el.parentElement) <= 1) {
        el = el.parentElement;
      }
      const grid = el.parentElement;
      if (!grid || grid === document.body) continue;
      if (!grids.has(grid)) grids.set(grid, new Set());
      grids.get(grid).add(el);
    }

    const [grid, cards] = [...grids].sort((a, b) => b[1].size - a[1].size)[0] || [];
    if (!grid || cards.size < 2) return null;

    const videos = [...cards].map((el) => ({
      el,
      views: parseViewCount(
        el.querySelector('[data-e2e="video-views"], [data-e2e="search-card-like-container"] strong, strong')?.textContent
      ),
    }));
    return { grid, videos };
  }

  function sortByViews() {
    const found = findGrid();
    if (!found) return;
    const { grid, videos } = found;

    videos.sort((a, b) => b.views - a.views);
    const canOrder = /grid|flex/.test(getComputedStyle(grid).display);
    videos.forEach(({ el, views }, i) => {
      // Reorder with CSS where possible. Moving the elements themselves makes
      // TikTok lose track of them.
      if (canOrder) el.style.order = i + 1;
      else grid.appendChild(el);
      addViewLabel(el, views);
    });

    sorted = true;
    const btn = document.getElementById("rf-sort-views");
    if (btn) {
      btn.classList.add("rf-active");
      btn.textContent = "✅ Sorted by Views";
    }
  }

  // Videos loaded while scrolling go after the sorted ones, highest views first.
  // Without this they would jump to the top of the page.
  function placeNewVideos() {
    const found = sorted && findGrid();
    if (!found) return;
    const placed = found.videos.filter((v) => v.el.style.order);
    if (!placed.length) return;
    let last = Math.max(...placed.map((v) => Number(v.el.style.order)));
    found.videos
      .filter((v) => !v.el.style.order)
      .sort((a, b) => b.views - a.views)
      .forEach(({ el, views }) => {
        el.style.order = ++last;
        addViewLabel(el, views);
      });
  }

  // A new search is a new list, so it starts unsorted
  function resetSort() {
    sorted = false;
    const btn = document.getElementById("rf-sort-views");
    if (btn) {
      btn.classList.remove("rf-active");
      btn.textContent = "📊 Sort by Views";
    }
  }

  function parseViewCount(text) {
    if (!text) return 0;
    const clean = text.toLowerCase().replace(/,/g, "").trim();
    const match = clean.match(/([\d.]+)\s*(b|m|k)?/);
    if (!match) return 0;
    let num = parseFloat(match[1]);
    const suffix = match[2];
    if (suffix === "b") num *= 1e9;
    else if (suffix === "m") num *= 1e6;
    else if (suffix === "k") num *= 1e3;
    return Math.floor(num);
  }

  function formatViews(n) {
    if (n >= 1e9) return (n / 1e9).toFixed(1) + "B";
    if (n >= 1e6) return (n / 1e6).toFixed(1) + "M";
    if (n >= 1e3) return (n / 1e3).toFixed(1) + "K";
    return n.toString();
  }

  function addViewLabel(el, views) {
    if (el.querySelector(".rf-view-label")) return;
    // Label the card itself. Changing the position of the box around the image
    // collapses it, which is what turned every preview black.
    if (getComputedStyle(el).position === "static") el.style.position = "relative";

    const label = document.createElement("div");
    label.className = "rf-view-label";
    label.textContent = "👁 " + formatViews(views);
    el.appendChild(label);
  }

  // ---- Save Clip Buttons ----

  function injectSaveButtons() {
    
    // 1. Select search cards and standard feed
    const cards = document.querySelectorAll(
      '[data-e2e="search_top-item"], [data-e2e="search-card-desc"], [data-e2e="user-post-item"], [data-e2e="recommend-list-item-container"], [data-e2e="feed-video"], [class*="DivItemContainer"], [class*="DivVideoCardContainer"], .tiktok-ws4x78-DivVideoContainer'
    );
    for (const el of cards) {
      addSaveButton(el);
    }
    
    // 2. Fullscreen / modal video player — use a fixed-position floating button
    const isVideoPage = window.location.pathname.includes("/video/") || window.location.pathname.includes("/photo/");
    const hasVideoPlayer = document.querySelector('section[class*="SectionActionBarContainer"]') || 
                           document.querySelector('[data-e2e="like-icon"]');
    
    if (isVideoPage || hasVideoPlayer) {
      try {
        injectFullscreenButton();
      } catch(e) {
        console.error("[RankFlow] Could not add the save button:", e.message);
      }
    }
  }

  function injectFullscreenButton() {
    const url = window.location.href.split('?')[0];

    // If the floating button already exists for this URL, do nothing
    const existing = document.getElementById("rf-floating-save");
    if (existing && existing.dataset.rfUrl === url) return;
    
    // Remove stale button from previous video
    if (existing) existing.remove();

    const btn = document.createElement("button");
    btn.id = "rf-floating-save";
    btn.className = "rf-save-btn-fullscreen";
    btn.dataset.rfUrl = url;
    btn.style.cssText = `
      position: fixed;
      bottom: 80px;
      left: 24px;
      z-index: 999999;
      padding: 12px 20px;
      border-radius: 8px;
      background-color: rgba(30, 30, 30, 0.9);
      color: white;
      border: 1px solid rgba(255,255,255,0.2);
      font-weight: bold;
      font-size: 14px;
      cursor: pointer;
      transition: background-color 0.2s, transform 0.1s;
      box-shadow: 0 4px 12px rgba(0,0,0,0.4);
      backdrop-filter: blur(8px);
    `;

    btn.onmouseover = () => { btn.style.backgroundColor = "rgba(60, 60, 60, 0.95)"; btn.style.transform = "scale(1.03)"; };
    btn.onmouseout = () => { btn.style.backgroundColor = "rgba(30, 30, 30, 0.9)"; btn.style.transform = "scale(1)"; };

    if (savedUrls.has(url)) {
      btn.textContent = "✅ Saved to RankFlow";
      btn.style.backgroundColor = "rgba(32, 215, 96, 0.25)";
      btn.style.borderColor = "rgba(32, 215, 96, 0.5)";
    } else {
      btn.textContent = "💾 Save Clip to RankFlow";
    }

    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const currentUrl = window.location.href.split('?')[0];

      if (savedUrls.has(currentUrl)) {
        btn.textContent = "⏳ Removing...";
        btn.disabled = true;
        chrome.runtime.sendMessage(
          { type: "DELETE_CLIP", clipId: savedUrls.get(currentUrl) },
          (response) => {
            btn.disabled = false;
            if (response?.error) {
              btn.textContent = "❌ Error";
              setTimeout(() => { btn.textContent = "✅ Saved to RankFlow"; }, 2000);
            } else {
              savedUrls.delete(currentUrl);
              btn.textContent = "💾 Save Clip to RankFlow";
              btn.style.backgroundColor = "rgba(30, 30, 30, 0.9)";
              btn.style.borderColor = "rgba(255,255,255,0.2)";
              decrementClipCount();
            }
          }
        );
        return;
      }

      btn.textContent = "⏳ Saving...";
      btn.disabled = true;

      const title = document.querySelector('[data-e2e="video-desc"]')?.textContent?.trim() || document.title || "TikTok Video";
      const viewText = document.querySelector('[data-e2e="like-count"]')?.textContent || "0";
      const viewCount = parseViewCount(viewText) * 10;
      
      let thumbnailUrl = "";
      const videoEl = document.querySelector("video");
      if (videoEl) thumbnailUrl = videoEl.getAttribute("poster") || "";
      if (!thumbnailUrl) {
        const og = document.querySelector('meta[property="og:image"]')?.content || "";
        if (og && !og.includes("logo")) thumbnailUrl = og;
      }

      chrome.runtime.sendMessage(
        {
          type: "SAVE_CLIP",
          clip: { url: currentUrl, title: title.substring(0, 200), platform: "TikTok", viewCount, thumbnailUrl },
        },
        (response) => {
          if (response?.error) {
            btn.textContent = "❌ Error";
            setTimeout(() => { btn.textContent = "💾 Save Clip to RankFlow"; btn.disabled = false; }, 2000);
          } else {
            savedUrls.set(currentUrl, response.id);
            btn.textContent = "✅ Saved to RankFlow";
            btn.style.backgroundColor = "rgba(32, 215, 96, 0.25)";
            btn.style.borderColor = "rgba(32, 215, 96, 0.5)";
            incrementClipCount();
          }
        }
      );
    });

    document.body.appendChild(btn);
  }



  function removeSaveButtons() {
    document.querySelectorAll(".rf-save-btn, .rf-save-btn-fullscreen").forEach((btn) => btn.remove());
  }

  function addSaveButton(cardEl) {
    if (cardEl.querySelector(".rf-save-btn")) return;

    // Only match actual video/photo links — never profile links (/@username)
    let link =
      cardEl.querySelector("a[href*='/video/']") ||
      cardEl.querySelector("a[href*='/photo/']");
      
    // If it's a fullscreen TikTok player or feed, grab URL from the window
    let url = link?.href;
    if (!url && (window.location.pathname.includes("/video/") || window.location.pathname.includes("/photo/"))) {
      url = window.location.href;
    }
    
    // Only proceed if we have a valid TikTok video/photo URL
    if (!url || !url.includes("tiktok.com")) return;
    if (!url.includes("/video/") && !url.includes("/photo/")) return;

    const btn = document.createElement("button");
    btn.className = "rf-save-btn";

    if (savedUrls.has(url)) {
      btn.textContent = "✅ Saved";
      btn.classList.add("rf-saved");
    } else {
      btn.textContent = "💾 Save Clip";
    }

    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      
      if (savedUrls.has(url)) {
        // DELETE CLIP
        btn.textContent = "⏳ Removing...";
        btn.disabled = true;
        
        chrome.runtime.sendMessage(
          { type: "DELETE_CLIP", clipId: savedUrls.get(url) },
          (response) => {
            btn.disabled = false;
            if (response?.error) {
              btn.textContent = "❌ Error";
              setTimeout(() => {
                btn.textContent = "✅ Saved";
                btn.classList.add("rf-saved");
              }, 2000);
            } else {
              savedUrls.delete(url);
              btn.textContent = "💾 Save Clip";
              btn.classList.remove("rf-saved");
              decrementClipCount();
            }
          }
        );
        return;
      }

      const title =
        cardEl.querySelector('[data-e2e="search-card-video-caption"], [data-e2e="search-card-desc"]')?.textContent?.trim() ||
        cardEl.querySelector('[data-e2e="video-desc"]')?.textContent?.trim() ||
        cardEl.querySelector("h1[data-e2e='browse-video-desc']")?.textContent?.trim() ||
        link?.textContent?.trim() ||
        "Untitled TikTok";

      const viewText =
        cardEl.querySelector(
          '[data-e2e="search-card-like-container"] strong, strong'
        )?.textContent || "";
      const viewCount = parseViewCount(viewText);
      
      // Extract thumbnail from card image or video poster
      const tempVideo = cardEl.querySelector("video");
      const possibleImgs = Array.from(cardEl.querySelectorAll("img")).filter(img =>
        img.src && !img.src.includes("avt-") && !img.src.includes("100:100")
      );
      // Prioritize large poster images with tiktokcdn URLs (the actual video cover)
      const posterImg = possibleImgs.find(img => img.src && (img.src.includes("-sign") || img.src.includes("tiktokcdn")) && img.width > 50);
      const thumbnailUrl = tempVideo?.getAttribute("poster") || posterImg?.src || possibleImgs[0]?.src || "";

      btn.textContent = "⏳ Saving...";
      btn.disabled = true;

      chrome.runtime.sendMessage(
        {
          type: "SAVE_CLIP",
          clip: {
            url,
            title: title.substring(0, 200),
            platform: "TikTok",
            viewCount,
            thumbnailUrl,
          },
        },
        (response) => {
          if (response?.error) {
            btn.textContent = "❌ Error";
            setTimeout(() => {
              btn.textContent = "💾 Save Clip";
              btn.disabled = false;
            }, 2000);
          } else {
            savedUrls.set(url, response.id);
            btn.textContent = "✅ Saved";
            btn.classList.add("rf-saved");
            incrementClipCount();
          }
        }
      );
    });

    // Where to place the button
    let actionsContainer = cardEl.querySelector(
      'section[class*="SectionActionBarContainer"], [data-e2e="search-card-like-container"], [data-e2e="video-author-avatar"]'
    );
    
    // If we found the section directly, use it
    if (!actionsContainer) {
      actionsContainer = cardEl.querySelector('[data-e2e="search-card-like-container"], [data-e2e="video-author-avatar"]')?.parentElement;
    }
    
    // Fallback: find action buttons by data-e2e and navigate to parent container
    if (!actionsContainer) {
       const likeBtn = cardEl.querySelector('[data-e2e="like-icon"], button[aria-label="Like"]');
       if (likeBtn) actionsContainer = likeBtn.closest('section') || likeBtn.closest('div[class*="ActionItemContainer"]')?.parentElement || likeBtn.parentElement?.parentElement;
    }
    
    if (!actionsContainer) actionsContainer = cardEl;
    
    // Safety check so we don't inject multiple buttons
    if (!actionsContainer.querySelector(".rf-save-btn")) {
       if (getComputedStyle(actionsContainer).position === "static") actionsContainer.style.position = "relative";
       actionsContainer.appendChild(btn);
       // Add some spacing if it's in the vertical sidebar
       if (actionsContainer.style.display === "flex" && actionsContainer.style.flexDirection === "column") {
           btn.style.marginTop = "16px";
           btn.style.alignSelf = "center";
       }
    }
  }

  // ---- Observe new videos ----

  function observeNewVideos() {
    let timeoutId = null;
    const observer = new MutationObserver(() => {
      clearTimeout(timeoutId);
      timeoutId = setTimeout(() => {
        if (!document.querySelector(".rf-toolbar")) injectToolbar();
        if (sessionActive) injectSaveButtons();
        placeNewVideos();
      }, 300); // 300ms debounce
    });
    observer.observe(document.body, { childList: true, subtree: true });

    // Fallback for SPA navigations that don't trigger the observer reliably
    let lastUrl = location.href;
    setInterval(() => {
      if (location.href !== lastUrl) {
        const isNewList = !/\/(video|photo)\//.test(location.pathname + lastUrl);
        lastUrl = location.href;
        if (isNewList) resetSort();
        if (sessionActive) injectSaveButtons();
      } else if (sessionActive) {
         // Even if URL hasn't changed, make sure floating button is there
         const hasPlayer = document.querySelector('[data-e2e="like-icon"]') || 
                           document.querySelector('section[class*="SectionActionBarContainer"]');
         const btn = document.getElementById("rf-floating-save");
         if (hasPlayer && !btn) {
             injectSaveButtons();
         }
      }
    }, 1000);
  }

  function incrementClipCount() {
    chrome.storage.local.get("clipCount", (data) => {
      chrome.storage.local.set({ clipCount: (data.clipCount || 0) + 1 });
    });
  }

  function decrementClipCount() {
    chrome.storage.local.get("clipCount", (data) => {
      const current = data.clipCount || 0;
      chrome.storage.local.set({ clipCount: Math.max(0, current - 1) });
    });
  }
})();
