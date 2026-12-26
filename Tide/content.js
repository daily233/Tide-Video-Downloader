(() => {
  let enabled = false,
    video,
    timer,
    idle;
  const host = document.createElement("div");
  host.setAttribute("data-tide-float", "");
  const shadow = host.attachShadow({ mode: "closed" });
  host.style.cssText =
    "all:initial!important;position:fixed!important;display:block!important;z-index:2147483647!important;pointer-events:auto!important";
  const style = document.createElement("style");
  style.textContent = `
    div {display:flex;align-items:center;border-radius:7px;overflow:hidden;background:#075c57ee;box-shadow:0 1px 5px #0004}
    button {box-sizing:border-box;height:26px;width:54px;cursor:pointer;color:#fff;background:none;border:0;padding:0;font:600 12px/1 system-ui,sans-serif}
    button+button {width:23px;font:16px/1 sans-serif;border-left:1px solid #ffffff45}
    button:hover,button:focus-visible {background:#ffffff30;outline-offset:-2px}
  `;
  const bar = document.createElement("div");
  const button = document.createElement("button"),
    close = document.createElement("button");
  button.textContent = "↓ 下载";
  button.title = "定位并勾选当前视频";
  close.textContent = "×";
  close.title = "关闭所有网页的悬浮按钮，可在潮汐设置中恢复";
  close.setAttribute("aria-label", "关闭悬浮按钮");
  bar.append(button, close);
  shadow.append(style, bar);
  function hide() {
    clearTimeout(idle);
    host.remove();
    video = null;
  }
  function setEnabled(value) {
    enabled = value;
    if (!enabled) hide();
  }
  let changed = false;
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.float) {
      changed = true;
      setEnabled(changes.float.newValue ?? true);
    }
  });
  chrome.storage.local.get({ float: true }).then((s) => {
    if (!changed) setEnabled(s.float);
  });
  function describe(v, el = v) {
    return {
      url: el.currentSrc || el.src,
      mime: el.type || "",
      title: document.title.slice(0, 200),
      height: v.videoHeight,
      duration: Number.isFinite(v.duration) ? v.duration : 0,
      poster: v.poster.length <= 4096 ? v.poster : "",
    };
  }
  function scan() {
    if (!chrome.runtime?.id) return hide();
    const scan = [];
    for (const v of document.querySelectorAll("video")) {
      for (const el of [v, ...v.querySelectorAll("source")]) {
        const item = describe(v, el);
        if (/^https?:/.test(item.url)) scan.push(item);
      }
    }
    if (scan.length) chrome.runtime.sendMessage({ scan }).catch(() => {});
  }
  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(scan, 160);
  }
  for (const e of ["loadedmetadata", "play", "loadstart"])
    document.addEventListener(e, schedule, true);
  new MutationObserver((list) => {
    if (video && !video.isConnected) hide();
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
    attributeFilter: ["src", "poster"],
  });
  scan();

  function currentCid(v) {
    if (!/(^|\.)bilibili\.com$/i.test(location.hostname)) return "";
    const params = new URL(location.href).searchParams;
    const cid = v.closest("[data-cid]")?.dataset.cid || params.get("cid");
    if (/^\d+$/.test(cid)) return cid;
    // Multiple episodes can share a page. Use the initial state only if
    // the URL still identifies the same BVID and episode.
    const bvid = location.pathname.match(/\/video\/(BV\w+)/i)?.[1];
    if (!bvid || document.querySelectorAll("video").length !== 1) return "";
    try {
      const script = [...document.scripts].find(
        (s) =>
          !s.src && /^\s*window\.__INITIAL_STATE__\s*=/.test(s.textContent),
      );
      if (!script) return "";
      const state = JSON.parse(
        script.textContent
          .replace(/^\s*window\.__INITIAL_STATE__\s*=\s*/, "")
          .split(/;\s*(?:\(function|!function|$)/)[0],
      );
      const data = state.videoData;
      if (data?.bvid === bvid) {
        const part = Number(params.get("p") || 1);
        return String(
          data.pages?.find((p) => p.page === part)?.cid ??
            (part === 1 ? data.cid : "") ??
            "",
        );
      }
    } catch {}
    return "";
  }
  close.onclick = (e) => {
    e.stopPropagation();
    if (!e.isTrusted) return;
    setEnabled(false);
    if (chrome.runtime?.id)
      chrome.storage.local.set({ float: false }).catch(() => {});
  };
  button.onclick = (e) => {
    e.stopPropagation();
    if (!e.isTrusted || !video?.isConnected || !chrome.runtime?.id)
      return hide();
    const v = video;
    const sources = [...v.querySelectorAll("source[src]")];
    const item = describe(
      v,
      !v.currentSrc && !v.src && sources.length === 1 ? sources[0] : v,
    );
    const focus = {
      url: item.url?.slice(0, 8192),
      cid: currentCid(v),
      duration: item.duration,
      single: document.querySelectorAll("video").length === 1,
    };
    hide();
    chrome.runtime
      .sendMessage({ open: true, focus, scan: [item] })
      .catch(() => {});
  };
  function hover(e) {
    if (!enabled || !chrome.runtime?.id) return hide();
    clearTimeout(idle);
    if (e.target === host) return;
    const target =
      document
        .elementsFromPoint(e.clientX, e.clientY)
        .find((el) => el.localName === "video") ||
      [...document.querySelectorAll("video")].find((v) => {
        const b = v.getBoundingClientRect();
        return (
          b.left < e.clientX &&
          b.right > e.clientX &&
          b.top < e.clientY &&
          b.bottom > e.clientY &&
          v.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
        );
      });
    if (!target) return hide();
    const b = target.getBoundingClientRect();
    if (b.width < 140 || b.height < 50 || b.right < 85 || b.bottom < 34)
      return hide();
    video = target;
    host.style.setProperty("top", Math.max(5, b.top + 8) + "px", "important");
    host.style.setProperty(
      "left",
      Math.min(innerWidth, b.right) - 85 + "px",
      "important",
    );
    if (!host.isConnected) document.documentElement.append(host);
    idle = setTimeout(hide, 2500);
  }
  document.addEventListener("pointermove", hover, {
    capture: true,
    passive: true,
  });
  document.addEventListener(
    "pointerout",
    (e) => {
      if (!e.relatedTarget) hide();
    },
    true,
  );
  document.addEventListener("visibilitychange", hide);
  document.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Escape") hide();
    },
    true,
  );
  for (const name of ["scroll", "resize", "blur", "pagehide"])
    window.addEventListener(name, hide);
  document.addEventListener("scroll", hide, true);
})();
