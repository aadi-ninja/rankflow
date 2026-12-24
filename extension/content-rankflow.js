// Runs on RankFlow's own page. The page says who is signed in, so nobody has to
// copy a key by hand. This script only takes the key and never gives it out.
(() => {
  const version = chrome.runtime.getManifest().version;
  const tell = (answer) => window.postMessage({ to: "rankflow-page", version, ...answer }, location.origin);

  window.addEventListener("message", async ({ source, origin, data }) => {
    if (source !== window || origin !== location.origin || data?.to !== "rankflow-extension") return;
    const { key, account, newest } = data;
    tell(await chrome.runtime.sendMessage({ type: "PAGE", key, account, newest }).catch(() => ({ error: "Load this page again." })));
  });

  tell({ here: true });
})();
