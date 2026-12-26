function biliPoster() {
  const src = document.querySelector?.('meta[property="og:image"]')?.content;
  if (!src || src.length > 4096) return;
  try {
    return new URL(src, document.baseURI).href;
  } catch {}
}
// Chrome may serve media from memory before the worker sees its headers.
if (typeof PerformanceObserver !== "undefined") {
  const seen = new Set();
  const observer = new PerformanceObserver((list) => {
    if (!chrome.runtime?.id) {
      observer.disconnect();
      return;
    }
    const resources = [];
    for (const { name } of list.getEntries()) {
      if (!/\.m4s(?:\?|$)/i.test(name) || seen.has(name) || name.length > 8192)
        continue;
      resources.push(name);
      seen.add(name);
      if (seen.size > 128) seen.delete(seen.values().next().value);
    }
    if (resources.length)
      chrome.runtime
        .sendMessage({
          resources: resources.slice(-40),
          poster: biliPoster(),
          title: document.title.slice(0, 160),
        })
        .catch(() => {});
  });
  observer.observe({ type: "resource", buffered: true });
}
// Parse only JSON, never execute page scripts.
(() => {
  const script = [...document.scripts].find(
    (s) => !s.src && /^\s*(?:window\.)?__playinfo__\s*=/.test(s.textContent),
  );
  if (!script) return;
  try {
    const raw = script.textContent
      .replace(/^\s*(?:window\.)?__playinfo__\s*=\s*/, "")
      .trim()
      .replace(/;$/, "");
    if (raw.length > 3000000) return;
    const info = JSON.parse(raw);
    if (info.code !== undefined && info.code !== 0) return;
    if (info.data?.dash)
      chrome.runtime
        .sendMessage({
          bili: {
            dash: info.data.dash,
            is_drm: info.data.is_drm,
            drm_tech_type: info.data.drm_tech_type,
          },
          poster: biliPoster(),
          title: document.title,
        })
        .catch(() => {});
  } catch {
    /* The player may use a different bootstrap format. */
  }
})();
