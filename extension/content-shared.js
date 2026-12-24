// ==========================
// RankFlow — shared content script helpers
// ==========================
// Loaded before the script of every site (see manifest.json).

const RankFlow = (() => {
  "use strict";

  let topic = null; // the id of the open topic
  const savedClips = new Map(); // video url -> clip id, only for the open topic
  const notes = new Map(); // video url -> what its buttons say while something happens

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

  // ---- Videos ----

  // The video that takes up most of the screen
  function mainVideo() {
    const onScreen = (v) => {
      const r = v.getBoundingClientRect();
      const w = Math.min(r.right, innerWidth) - Math.max(r.left, 0);
      const h = Math.min(r.bottom, innerHeight) - Math.max(r.top, 0);
      return Math.max(0, w) * Math.max(0, h);
    };
    return [...document.querySelectorAll("video")].sort((a, b) => onScreen(b) - onScreen(a))[0];
  }

  // A small still from the video, for when there is no picture of it
  function captureFrame(video) {
    if (!video?.videoWidth) return "";
    try {
      const canvas = document.createElement("canvas");
      canvas.width = 360;
      canvas.height = Math.round((360 * video.videoHeight) / video.videoWidth);
      canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL("image/jpeg", 0.7);
    } catch {
      return "";
    }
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

  // Shows the note if there is one, "✅ Saved", or "Save Clip" with the icon of the site
  function setButtonLabel(btn, platform, saved, note) {
    const icon = !note && !saved && ICONS[platform];
    const where = btn.classList.contains("rf-float-save") ? " to RankFlow" : "";
    const text = note || (saved ? "✅ Saved" : icon ? "Save Clip" : "💾 Save Clip") + where;
    btn.classList.toggle("rf-saved", saved && !note);
    if (btn.textContent === text) return; // unchanged, so do not disturb the page
    if (icon) btn.replaceChildren(createIcon(platform), text);
    else btn.textContent = text;
  }

  // ---- Save button ----

  const BUTTONS = ".rf-save-btn, .rf-float-save";

  function setNote(url, note) {
    if (note) notes.set(url, note);
    else notes.delete(url);
    document.querySelectorAll(BUTTONS).forEach((btn) => btn.rfSync?.());
  }

  async function saveOrRemove(url, platform, getClip) {
    if (!url) throw new Error("Open the video first");
    const id = savedClips.get(url);
    if (id) {
      setNote(url, "⏳ Removing...");
      await send({ type: "DELETE_CLIP", clipId: id });
      savedClips.delete(url);
      return;
    }
    setNote(url, "⏳ Saving...");
    const into = topic; // somebody may choose another topic before the clip is saved
    const clip = await getClip(url);
    const saved = await send({
      type: "SAVE_CLIP",
      topicId: into,
      clip: { ...clip, url, platform, title: (clip.title || `${platform} video`).slice(0, 200) },
    });
    if (into === topic) savedClips.set(url, saved.id);
  }

  /**
   * getUrl() is asked every time, never remembered: these sites reuse the same
   * page elements for different videos while you scroll.
   * getClip(url) returns { title, viewCount, thumbnailUrl } and may be async.
   */
  function createSaveButton({ platform, className, getUrl, getClip }) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = className;

    btn.rfSync = () => {
      const url = getUrl(), saved = savedClips.has(url), note = notes.get(url);
      setButtonLabel(btn, platform, saved, note);
      btn.title = note || (saved ? "Click to remove from RankFlow" : "Save to the open topic in RankFlow");
    };

    btn.addEventListener("click", async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const url = getUrl();
      if (notes.has(url)) return;
      try {
        await saveOrRemove(url, platform, getClip);
      } catch (err) {
        setNote(url, "❌ " + err.message);
        await new Promise((r) => setTimeout(r, 4000));
      }
      setNote(url, null);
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
      btn = createSaveButton({ className: "rf-float-save", ...options });
      document.body.appendChild(btn);
    }
    btn.rfSync();
  }

  function hideFloatingButton() {
    document.querySelector(".rf-float-save")?.remove();
  }

  // ---- Page watching ----

  /**
   * Runs update(sessionActive) now, on topic changes, and as the page changes.
   * refreshMs also repeats it on a timer, for changes the page does not announce.
   */
  function start(update, { refreshMs } = {}) {
    const run = () => {
      update(!!topic);
      if (!topic) document.querySelectorAll(BUTTONS).forEach((btn) => btn.remove());
    };

    // At most one run per 300ms, however busy the page is
    let pending = false;
    const schedule = () => {
      if (pending) return;
      pending = true;
      setTimeout(() => { pending = false; run(); }, 300);
    };

    chrome.runtime.onMessage.addListener((msg) => {
      if (msg.type !== "SESSION_STARTED" && msg.type !== "SESSION_ENDED") return;
      topic = msg.session?.id || null;
      savedClips.clear();
      run();
    });

    send({ type: "GET_SESSION" })
      .then((session) => { topic = session?.id || null; })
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

  return { parseCount, parseViews, formatCount, mainVideo, captureFrame, createSaveButton, showFloatingButton, hideFloatingButton, start };
})();
