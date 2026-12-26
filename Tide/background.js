importScripts("common.js");
importScripts("bili.js");
importScripts("updates.js");
let chain = Promise.resolve();
function serial(fn) {
  chain = chain.then(fn).catch(console.warn);
  return chain;
}
function record(id, item, clear = false, frame = 0) {
  if (id < 0) return;
  serial(async () => {
    const key = "tab" + id,
      s = await settings();
    const data = clear ? [] : (await session.get(key))[key] || [];
    if (item?.tracks) {
      if (!mergeBili(data, item.tracks, frame, item.poster)) return;
    } else if (item) {
      const old = data.find((x) => x.url === item.url);
      item.frames = [...new Set([...(old?.frames || []), frame])];
      if (old) {
        if (!item.ext) item.ext = old.ext;
        Object.assign(old, item);
      } else {
        item.ext ||= "mp4";
        data.unshift(item);
        data.splice(100);
      }
    }
    await session.set({ [key]: data, ...(clear && { ["focus" + id]: null }) });
    const count = data.filter((x) => visible(x, s)).length;
    await chrome.action.setBadgeText({
      tabId: id,
      text: count ? String(count) : "",
    });
  });
}
chrome.action.setBadgeBackgroundColor({ color: "#08796b" });
chrome.webRequest.onBeforeRequest.addListener(
  (d) => {
    record(d.tabId, null, true);
  },
  { urls: ["http://*/*", "https://*/*"], types: ["main_frame"] },
);
chrome.webRequest.onHeadersReceived.addListener(
  (d) => {
    if (
      d.tabId < 0 ||
      d.statusCode >= 300 ||
      d.initiator === "chrome-extension://" + chrome.runtime.id
    )
      return;
    const header = (k) =>
      d.responseHeaders.find((h) => h.name.toLowerCase() === k)?.value || "";
    const ext = format(d.url, header("content-type"));
    const t =
      /\.m4s(?:\?|$)/i.test(d.url) &&
      biliPage(d.initiator) &&
      biliTrack(d.url, header("content-type"));
    if ((!ext && !t) || (ext === "ts" && d.type !== "media")) return;
    const size = Number(
      d.statusCode === 206
        ? header("content-range").split("/")[1]
        : header("content-length"),
    );
    if (t) {
      record(
        d.tabId,
        {
          tracks: [{ ...t, seen: true, ...(size && { size }) }],
        },
        false,
        d.frameId,
      );
      return;
    }
    record(
      d.tabId,
      { url: d.url, ext, ...(size && { size }) },
      false,
      d.frameId,
    );
  },
  {
    urls: ["http://*/*", "https://*/*"],
    types: ["media", "xmlhttprequest", "other"],
  },
  ["responseHeaders"],
);
chrome.tabs.onRemoved.addListener((id) =>
  serial(() => session.remove(["tab" + id, "focus" + id])),
);
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.min)
    session.get().then((all) =>
      Object.keys(all)
        .filter((k) => /^tab\d+$/.test(k))
        .forEach((k) => record(+k.slice(3))),
    );
});
chrome.runtime.onMessage.addListener((m, s, reply) => {
  if (!s.url?.startsWith(chrome.runtime.getURL(""))) {
    if (!s.tab) return;
    if (m.bili && s.frameId === 0 && biliPage(s.url)) {
      const tracks = biliInfo(m.bili, m.title || "");
      if (tracks.length) record(s.tab.id, { tracks, poster: m.poster });
    }
    if (Array.isArray(m.resources) && s.frameId === 0 && biliPage(s.url)) {
      const tracks = m.resources
        .slice(0, 40)
        .map((u) => biliTrack(u))
        .filter(Boolean)
        .map((t) => ({ ...t, cached: true, title: m.title }));
      if (tracks.length) record(s.tab.id, { tracks, poster: m.poster });
    }
    if (m.scan)
      for (const v of m.scan.slice(0, 60)) {
        if (!web(v.url) || v.url.length > 8192 || /\.m4s(?:\?|$)/i.test(v.url))
          continue;
        const ext = format(v.url, v.mime);
        record(s.tab.id, { ...v, ext }, false, s.frameId);
      }
    if (m.open && s.tab.active) {
      serial(async () => {
        const key = "focus" + s.tab.id;
        await session.set({
          [key]: { ...m.focus, frame: s.frameId, time: Date.now() },
        });
        try {
          await chrome.action.openPopup({ windowId: s.tab.windowId });
        } catch (error) {
          await session.remove(key);
          console.warn(error);
        }
      });
    }
    return;
  }
  if (m.tasks) {
    if (applyingUpdate && m.tasks.length) {
      reply({ error: "正在更新，请稍后重试" });
      return;
    }
    serial(async () => {
      try {
        await session.set(
          Object.fromEntries(m.tasks.map((j) => ["job" + j.id, j])),
        );
        const url = chrome.runtime.getURL("manager.html");
        const [ctx] = await chrome.runtime.getContexts({
          documentUrls: [url],
          contextTypes: ["TAB"],
        });
        const tab =
          ctx && ctx.tabId >= 0
            ? { id: ctx.tabId, windowId: ctx.windowId }
            : null;
        if (tab) {
          await chrome.tabs.update(tab.id, { active: true });
          await chrome.windows.update(tab.windowId, { focused: true });
        } else await chrome.tabs.create({ url });
        reply(true);
      } catch (e) {
        reply({ error: e.message });
      }
    });
    return true;
  }
});
