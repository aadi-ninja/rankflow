// ==========================
// RankFlow — shared content script helpers
// ==========================
// Loaded before the YouTube, Reddit, Facebook and Instagram scripts (see manifest.json).

const RankFlow = (() => {
  "use strict";

  const savedClips = new Map(); // video url -> clip id
  let sessionActive = false;

  // ---- Numbers ----

  const MULTIPLIERS = { k: 1e3, m: 1e6, b: 1e9, l: 1e5, lakh: 1e5, cr: 1e7, crore: 1e7 };
  const COUNT = "(\\d[\\d.,]*)\\s*(lakh|crore|cr|k|m|b|l)?s?";

  // "1.2M", "12,345", "3.4 lakh" (Indian English) -> number
  function parseCount(text) {
    const match = (text || "").trim().match(new RegExp(`${COUNT}(?![a-z])`, "i"));
    if (!match) return 0;
    const number = parseFloat(match[1].replace(/,/g, ""));
    return Math.floor(number * (MULTIPLIERS[match[2]?.toLowerCase()] || 1)) || 0;
  }

  // Finds "1.2M views" in a block of text
  function parseViews(text) {
    const match = (text || "").match(new RegExp(`${COUNT}\\s*(?:views|plays)\\b`, "i"));
    return match ? parseCount(match[0].replace(/\s*(views|plays)$/i, "")) : 0;
  }

  function formatCount(n) {
    if (n >= 1e9) return (n / 1e9).toFixed(1) + "B";
    if (n >= 1e6) return (n / 1e6).toFixed(1) + "M";
    if (n >= 1e3) return (n / 1e3).toFixed(1) + "K";
    return String(n);
  }

  // ---- Talking to the background script ----

  async function send(message) {
    let response;
    try {
      response = await chrome.runtime.sendMessage(message);
    } catch {
      // Happens on tabs left open while the extension was reloaded or updated
      throw new Error("Refresh this page");
    }
    if (response?.error) throw new Error(response.error);
    return response;
  }

  function changeClipCount(by) {
    chrome.storage.local.get("clipCount", (data) => {
      chrome.storage.local.set({ clipCount: Math.max(0, (data.clipCount || 0) + by) });
    });
  }

  // ---- Site icons ----

  // Each icon is a list of [svg tag, attributes], drawn in a 24x24 box
  const ICONS = {
    YouTube: [
      ["rect", { x: 1, y: 4.5, width: 22, height: 15, rx: 4.5, fill: "#FF0000" }],
      ["path", { d: "M10 8.6v6.8l5.8-3.4z", fill: "#fff" }],
    ],
    Facebook: [
      ["circle", { cx: 12, cy: 12, r: 11, fill: "#1877F2" }],
      ["path", { d: "M13.6 23v-8h2.7l.5-3.3h-3.2V9.6c0-1 .5-1.8 1.9-1.8h1.4V5c-.3 0-1.3-.2-2.4-.2-2.6 0-4.2 1.5-4.2 4.3v2.6H7.4V15h2.9v8z", fill: "#fff" }],
    ],
    Instagram: [
      ["rect", { x: 1, y: 1, width: 22, height: 22, rx: 6, fill: "#E1306C" }],
      ["rect", { x: 5, y: 5, width: 14, height: 14, rx: 4.2, fill: "none", stroke: "#fff", "stroke-width": 1.8 }],
      ["circle", { cx: 12, cy: 12, r: 3.3, fill: "none", stroke: "#fff", "stroke-width": 1.8 }],
      ["circle", { cx: 16.1, cy: 7.9, r: 1.1, fill: "#fff" }],
    ],
    Reddit: [
      ["circle", { cx: 12, cy: 12, r: 11, fill: "#FF4500" }],
      ["path", { d: "M12 9.5l1-4 3 .7", fill: "none", stroke: "#fff", "stroke-width": 1.2, "stroke-linecap": "round" }],
      ["circle", { cx: 16.6, cy: 6.4, r: 1.3, fill: "#fff" }],
      ["circle", { cx: 5.8, cy: 11.8, r: 1.7, fill: "#fff" }],
      ["circle", { cx: 18.2, cy: 11.8, r: 1.7, fill: "#fff" }],
      ["ellipse", { cx: 12, cy: 13.7, rx: 6.3, ry: 4.4, fill: "#fff" }],
      ["circle", { cx: 9.6, cy: 13, r: 1.1, fill: "#FF4500" }],
      ["circle", { cx: 14.4, cy: 13, r: 1.1, fill: "#FF4500" }],
      ["path", { d: "M9.7 15.6c1.3 1 3.3 1 4.6 0", fill: "none", stroke: "#FF4500", "stroke-width": 0.9, "stroke-linecap": "round" }],
    ],
  };

  function createIcon(platform) {
    const make = (tag, attributes) => {
      const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
      for (const [name, value] of Object.entries(attributes)) el.setAttribute(name, value);
      return el;
    };
    const svg = make("svg", { viewBox: "0 0 24 24", class: "rf-site-icon", "aria-hidden": "true" });
    svg.append(...ICONS[platform].map(([tag, attributes]) => make(tag, attributes)));
    return svg;
  }

  // Shows "Save Clip" with the icon of the site, or the saved text
  function setButtonLabel(btn, platform, saved) {
    const long = !btn.classList.contains("rf-card-btn");
    const text = (saved ? "✅ Saved" : "Save Clip") + (long ? " to RankFlow" : "");
    btn.classList.toggle("rf-saved", saved);
    if (btn.textContent === text) return; // unchanged, so do not disturb the page
    if (saved) btn.textContent = text;
    else btn.replaceChildren(createIcon(platform), text);
  }

  // ---- Save button ----

  /**
   * getUrl() is asked every time, never remembered: these sites reuse the same
   * page elements for different videos while you scroll.
   * getClip(url) returns { title, viewCount, thumbnailUrl } and may be async.
   */
  function createSaveButton({ platform, className, getUrl, getClip }) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = className;
    let busy = false;

    btn.rfSync = () => {
      if (busy) return;
      const saved = savedClips.has(getUrl());
      setButtonLabel(btn, platform, saved);
      btn.title = saved ? "Click to remove from RankFlow" : "Save to your RankFlow session";
    };

    btn.addEventListener("click", async (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (busy) return;

      const url = getUrl();
      if (!url) return;
      busy = true;
      try {
        if (savedClips.has(url)) {
          btn.textContent = "⏳ Removing...";
          await send({ type: "DELETE_CLIP", clipId: savedClips.get(url) });
          savedClips.delete(url);
          changeClipCount(-1);
        } else {
          btn.textContent = "⏳ Saving...";
          const clip = await getClip(url);
          const saved = await send({
            type: "SAVE_CLIP",
            clip: { ...clip, url, platform, title: (clip.title || `${platform} video`).slice(0, 200) },
          });
          savedClips.set(url, saved.id);
          changeClipCount(1);
        }
      } catch (err) {
        console.warn("[RankFlow] Could not save clip:", err.message);
        btn.textContent = "❌ " + err.message;
        btn.title = err.message;
        await new Promise((r) => setTimeout(r, 4000));
      }
      busy = false;
      btn.rfSync();
    });

    // Stop the site from also treating the press as a click on the video
    for (const type of ["mousedown", "mouseup", "pointerdown", "pointerup"]) {
      btn.addEventListener(type, (e) => e.stopPropagation());
    }

    btn.rfSync();
    return btn;
  }

  // One button fixed to the corner, for pages that show a single main video
  function showFloatingButton(options) {
    let btn = document.querySelector(".rf-float-save");
    if (!btn) {
      btn = createSaveButton({ ...options, className: "rf-float-save" });
      document.body.appendChild(btn);
    }
    btn.rfSync();
  }

  function hideFloatingButton() {
    document.querySelector(".rf-float-save")?.remove();
  }

  // ---- Page watching ----

  /**
   * Runs update(sessionActive) now, on session changes, and as the page changes.
   * refreshMs also repeats it on a timer, for changes the page does not announce.
   */
  function start(update, { refreshMs } = {}) {
    const run = () => {
      update(sessionActive);
      if (!sessionActive) {
        document.querySelectorAll(".rf-save-btn, .rf-float-save").forEach((b) => b.remove());
      }
    };

    // At most one run per 300ms, however busy the page is
    let pending = false;
    const schedule = () => {
      if (pending) return;
      pending = true;
      setTimeout(() => { pending = false; run(); }, 300);
    };

    chrome.runtime.onMessage.addListener((msg) => {
      if (msg.type === "SESSION_STARTED") sessionActive = true;
      else if (msg.type === "SESSION_ENDED") sessionActive = false;
      else return;
      savedClips.clear();
      run();
    });

    send({ type: "GET_SESSION" })
      .then((session) => { sessionActive = !!session?.id; })
      .catch(() => {})
      .finally(() => {
        run();
        new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
        let lastUrl = location.href;
        setInterval(() => {
          if (location.href !== lastUrl) { lastUrl = location.href; schedule(); }
        }, 500);
        if (refreshMs) setInterval(schedule, refreshMs);
      });
  }

  return { parseCount, parseViews, formatCount, setButtonLabel, createSaveButton, showFloatingButton, hideFloatingButton, start };
})();
