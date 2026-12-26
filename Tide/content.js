(() => {
  let enabled = true,
    video,
    timer;
  chrome.storage.local.get({ float: true }).then((s) => (enabled = s.float));
  chrome.storage.onChanged.addListener((c) => {
    if (c.float) {
      enabled = c.float.newValue;
      if (!enabled) host.remove();
    }
  });
  function scan() {
    let scan = [];
    for (const v of document.querySelectorAll("video")) {
      for (const el of [v, ...v.querySelectorAll("source")]) {
        const url = el.currentSrc || el.src;
        if (/^https?:/.test(url))
          scan.push({
            url,
            mime: el.type || "",
            title: document.title,
            height: v.videoHeight,
            duration: Number.isFinite(v.duration) ? v.duration : 0,
            poster: v.poster,
          });
      }
    }
    if (scan.length && chrome.runtime?.id)
      chrome.runtime.sendMessage({ scan }).catch(() => {});
  }
  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(scan, 160);
  }
  for (const e of ["loadedmetadata", "play", "loadstart"])
    document.addEventListener(e, schedule, true);
  new MutationObserver((list) => {
    if (
      list.some(
        (m) =>
          m.target.matches?.("video,source") ||
          [...m.addedNodes].some(
            (n) => n.matches?.("video,source") || n.querySelector?.("video"),
          ),
      )
    )
      schedule();
  }).observe(document, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["src"],
  });
  scan();
  const host = document.createElement("div"),
    button = document.createElement("button");
  host.attachShadow({ mode: "closed" }).append(button);
  host.style.cssText = "all:initial;position:fixed;z-index:2147483647";
  button.style.cssText =
    "cursor:pointer;background:#075c57;color:white;border:0;border-radius:9px;padding:9px 14px;font:600 13px sans-serif";
  button.textContent = "↓  下载视频";
  button.onclick = (e) => {
    if (e.isTrusted) chrome.runtime.sendMessage({ open: true });
  };
  document.addEventListener(
    "pointermove",
    (e) => {
      if (!enabled || e.target === host) return;
      video =
        e.target.closest?.("video") ||
        [...document.querySelectorAll("video")].find((v) => {
          const b = v.getBoundingClientRect();
          return (
            b.left < e.clientX &&
            b.right > e.clientX &&
            b.top < e.clientY &&
            b.bottom > e.clientY
          );
        });
      if (!video) return host.remove();
      const b = video.getBoundingClientRect();
      if (b.width < 200) return host.remove();
      host.style.top = Math.max(8, b.top + 12) + "px";
      host.style.left = b.right - 115 + "px";
      if (!host.isConnected) document.documentElement.append(host);
    },
    { passive: true },
  );
  addEventListener("scroll", () => host.remove(), true);
})();
