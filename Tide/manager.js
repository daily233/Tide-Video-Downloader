const jobs = new Map(),
  running = new Map();
let config,
  busy = false,
  filter = "全部";
const active = (j) =>
  ["等待中", "下载中", "已暂停", "合并中", "保存中"].includes(j.state);
function save(j) {
  return session.set({ ["job" + j.id]: j });
}
async function assemble(j, ctrl) {
  const signal = ctrl.signal;
  let v = best(await playlist(j.url, signal, config.retries), config);
  if (v.separate) throw Error("不支持独立音轨");
  if (v.height) j.height = v.height;
  if (!v.parts) v = (await playlist(v.url, signal, config.retries))[0];
  if (!v.parts) throw Error("不支持多层主列表");
  const chunks = [];
  const fetchPart = (p) => get(p.url, signal, config.retries, p.range);
  let mux;
  if (v.init) {
    const init = await fetchPart(v.init);
    if (!["ftyp", "moov"].includes(String.fromCharCode(...init.slice(4, 8))))
      throw Error("未知初始化格式");
    chunks.push(init);
  } else {
    mux = new muxjs.mp4.Transmuxer();
    mux.on("data", (e) => {
      if (!chunks.length) chunks.push(e.initSegment);
      chunks.push(e.data);
    });
  }
  j.total = v.parts.length;
  for (let i = 0; i < j.total; i += config.parallel) {
    while (j.state === "已暂停") {
      signal.throwIfAborted();
      await sleep(200);
    }
    signal.throwIfAborted();
    const batch = await Promise.all(
      v.parts.slice(i, i + config.parallel).map(fetchPart),
    );
    for (const buf of batch) {
      signal.throwIfAborted();
      if (mux) {
        if (buf[0] !== 71) throw Error("仅支持 MPEG-TS 或 fMP4 分片");
        const before = chunks.length;
        mux.push(buf);
        mux.flush();
        if (before === chunks.length) throw Error("转封装失败，请检查编码");
      } else {
        if (
          !["styp", "moof", "sidx", "emsg", "prft", "free"].includes(
            String.fromCharCode(...buf.slice(4, 8)),
          )
        )
          throw Error("未知 MP4 分片");
        chunks.push(buf);
      }
      j.bytes += buf.length;
      j.done++;
    }
  }
  while (j.state === "已暂停") {
    signal.throwIfAborted();
    await sleep(200);
  }
  signal.throwIfAborted();
  return URL.createObjectURL(new Blob(chunks, { type: "video/mp4" }));
}
async function finish(j, state, error = "") {
  if (!running.has(j.id)) return;
  const r = running.get(j.id);
  r.ctrl.abort();
  if (r.blob) URL.revokeObjectURL(r.blob);
  running.delete(j.id);
  if (r.blob) await r.cleanup?.();
  j.state = state;
  j.error = error;
  j.speed = 0;
  if (state === "已完成") {
    const { title, id, created, bytes, downloadId, height, ext } = j;
    await local.set({
      ["log" + id]: {
        title,
        id,
        created,
        bytes,
        downloadId,
        height,
        ext,
        state,
      },
    });
    await session.remove("job" + j.id);
    if (config.notify)
      chrome.notifications
        .create({
          type: "basic",
          iconUrl: "128.png",
          title: "下载完成",
          message: title,
        })
        .catch(() => {});
  } else await save(j);
  render();
}
async function start(j) {
  const r = { ctrl: new AbortController(), last: Date.now(), bytes: 0 };
  running.set(j.id, r);
  Object.assign(j, {
    state: "下载中",
    bytes: 0,
    done: 0,
    total: 0,
    error: "",
    downloadId: null,
  });
  try {
    await save(j);
    const hls = j.ext === "m3u8";
    if (hls || j.ext === "dash") {
      r.blob = hls ? await assemble(j, r.ctrl) : await combineDash(j, r);
      r.ctrl.signal.throwIfAborted();
      j.state = "保存中";
    }
    r.ctrl.signal.throwIfAborted();
    const filename =
      (config.folder ? clean(config.folder) + "/" : "") +
      clean(j.title) +
      (j.height ? "_" + j.height + "p" : "") +
      "." +
      (hls || j.ext === "dash" ? "mp4" : j.ext);
    const id = await chrome.downloads.download({
      url: r.blob || j.url,
      filename,
      conflictAction: "uniquify",
    });
    if (r.ctrl.signal.aborted) {
      await chrome.downloads.cancel(id);
      return;
    }
    j.downloadId = id;
    await save(j);
  } catch (e) {
    if (!r.ctrl.signal.aborted) await finish(j, "失败", e.message);
  }
}
async function tick() {
  if (busy) return;
  busy = true;
  try {
    for (const j of jobs.values()) {
      if (j.state === "等待中" && running.size < config.jobs) start(j);
      const r = running.get(j.id);
      if (!r) continue;
      if (j.downloadId != null) {
        const [d] = await chrome.downloads.search({ id: j.downloadId });
        if (running.get(j.id) !== r) continue;
        if (!d || d.state === "interrupted") {
          await finish(
            j,
            d?.error === "USER_CANCELED" ? "已取消" : "失败",
            d?.error || "下载记录丢失",
          );
          continue;
        }
        j.bytes = d.bytesReceived;
        j.total = d.totalBytes;
        j.done = j.bytes;
        if (d.state === "complete") {
          await finish(j, "已完成");
          continue;
        }
        j.state = d.paused ? "已暂停" : r.blob ? "保存中" : "下载中";
      }
      const now = Date.now();
      if (now - r.last >= 950) {
        j.speed = Math.max(0, ((j.bytes - r.bytes) * 1000) / (now - r.last));
        r.last = now;
        r.bytes = j.bytes;
      }
    }
    render();
  } finally {
    busy = false;
  }
}
async function control(j, action) {
  if (action === "删除") {
    jobs.delete(j.id);
    await session.remove("job" + j.id);
    await local.remove("log" + j.id);
  } else if (action === "重试") {
    Object.assign(j, {
      state: "等待中",
      error: "",
      total: 0,
      bytes: 0,
      downloadId: null,
    });
    await save(j);
  } else if (action === "取消") {
    if (j.downloadId != null) await chrome.downloads.cancel(j.downloadId);
    if (running.has(j.id)) await finish(j, "已取消");
    else {
      j.state = "已取消";
      await save(j);
    }
  } else {
    if (j.downloadId != null)
      await chrome.downloads[action === "暂停" ? "pause" : "resume"](
        j.downloadId,
      );
    j.state = action === "暂停" ? "已暂停" : "下载中";
  }
  render();
}
const cards = new Map();
function render() {
  for (const [id, c] of cards)
    if (!jobs.has(id)) {
      c.preview?.dispose();
      c.remove();
      cards.delete(id);
    }
  let count = 0;
  for (const j of jobs.values()) {
    let c = cards.get(j.id);
    if (!c) {
      c = el("article");
      cards.set(j.id, c);
      $("#list").prepend(c);
    }
    c.hidden =
      filter !== "全部" &&
      !(filter === "进行中" ? active(j) : filter === j.state);
    if (c.hidden) continue;
    count++;
    if (c.dataset.state !== j.state) {
      c.dataset.state = j.state;
      c.replaceChildren();
      const row = el("div", null, "row", c);
      if (j.url) {
        c.preview ??= makePreview(row, j.ext);
        row.append(c.preview.tile);
        c.preview.update(
          j,
          () => j.url,
          !["已暂停", "已取消", "失败"].includes(j.state),
        );
      } else
        el("div", j.ext === "m3u8" ? "HLS" : j.ext.toUpperCase(), "tile", row);
      const info = el("div", null, "grow", row);
      el("strong", j.title, "cut", info);
      el("small", null, "", info);
      el("b", j.state, "", row);
      const progress = el("progress", null, "", c);
      progress.hidden = !active(j);
      const bar = el("div", null, "row end", c);
      function action(t) {
        btn(bar, t, () => control(j, t));
      }
      if (active(j)) {
        if (["下载中", "已暂停"].includes(j.state))
          action(j.state === "已暂停" ? "继续" : "暂停");
        action("取消");
      } else {
        if (j.state === "已完成")
          btn(
            bar,
            "打开文件夹",
            () => chrome.downloads.show(j.downloadId),
            "primary",
          );
        else if (j.url) action("重试");
        action("删除");
      }
    }
    const p = c.querySelector("progress");
    if (j.total > 0) {
      p.max = j.total;
      p.value = j.done || 0;
    } else p.removeAttribute("value");
    const eta =
      j.speed && j.done > 0 && j.total > j.done
        ? duration(((j.total / j.done - 1) * j.bytes) / j.speed)
        : "";
    c.querySelector("small").textContent = [
      new Date(j.created).toLocaleString("zh-CN"),
      j.height && j.height + "p",
      j.bytes && bytes(j.bytes),
      active(j) && j.total > 0 && Math.floor((100 * j.done) / j.total) + "%",
      j.ext === "m3u8" &&
        j.downloadId == null &&
        j.total &&
        j.done + "/" + j.total + " 片",
      j.speed && bytes(j.speed) + "/s",
      eta && "剩余约 " + eta,
      j.error,
    ]
      .filter(Boolean)
      .join(" · ");
  }
  $("#empty").hidden = !!count;
  $("#count").textContent = running.size;
}
async function init() {
  await clearDashFiles().catch(console.warn);
  config = await settings();
  const all = await local.get();
  for (const [k, j] of Object.entries(all))
    if (k.startsWith("log")) {
      if (Date.now() - j.created > config.days * 86400000)
        await local.remove(k);
      else jobs.set(j.id, j);
    }
  for (const [k, j] of Object.entries(await session.get()))
    if (k.startsWith("job")) {
      if (active(j) && j.state !== "等待中") {
        if (j.downloadId != null)
          running.set(j.id, {
            ctrl: new AbortController(),
            last: Date.now(),
            bytes: 0,
          });
        else {
          j.state = "失败";
          j.error = "管理页关闭，需重新下载";
        }
      }
      jobs.set(j.id, j);
    }
  chrome.storage.onChanged.addListener(async (ch, a) => {
    if (a === "local") {
      config = await settings();
      return;
    }
    for (const [k, { newValue: j }] of Object.entries(ch))
      if (k.startsWith("job") && j && !jobs.has(j.id)) jobs.set(j.id, j);
    tick();
  });
  for (const name of ["全部", "进行中", "已完成", "失败", "已取消"])
    btn(
      $("#tabs"),
      name,
      (b) => {
        filter = name;
        for (const t of $("#tabs").children)
          t.className = t === b ? "primary" : "";
        render();
      },
      name === filter ? "primary" : "",
    );
  addEventListener("beforeunload", (e) => {
    if (
      [...jobs.values()].some(
        (j) => active(j) && ["m3u8", "dash"].includes(j.ext),
      )
    ) {
      e.preventDefault();
      e.returnValue = true;
    }
  });
  setInterval(tick, 500);
  tick();
  await new Promise(() => {});
}
navigator.locks.request("tide-manager", { ifAvailable: true }, (lock) =>
  lock ? init() : ($("#empty").textContent = "下载管理已在其他标签页打开。"),
);
