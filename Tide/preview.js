// Inline previews decode only video frames. Never hand the full URL to a
// browser player until the user explicitly opens the dialog.
const previewSeconds = 3,
  previewLimit = 2 * 1024 * 1024;
async function previewSource(M, url, ext, signal) {
  let remaining = previewLimit,
    requests = 0;
  async function read(url, offset, length) {
    signal.throwIfAborted();
    if (!web(url) || remaining <= 0 || ++requests > 36)
      throw Error("预览已达读取上限");
    let limit = Math.min(remaining, length);
    remaining -= limit;
    const response = await fetch(url, {
      credentials: "omit",
      signal,
      headers:
        offset == null
          ? {}
          : { Range: `bytes=${offset}-${offset + limit - 1}` },
    });
    const range = /^bytes (\d+)-(\d+)\/(\d+)$/i.exec(
      response.headers.get("content-range") || "",
    );
    if (
      !response.ok ||
      !response.body ||
      (response.status === 206 && (!range || +range[1] !== (offset || 0))) ||
      (offset && response.status !== 206)
    )
      throw Error("无法分段读取");
    // Some hosts ignore Range. Stop the response stream at the same limit.
    if (offset === 0 && response.status === 200 && ext !== "m3u8") {
      // Without seeking only a prefix is usable, including for fast-start MP4.
      remaining += limit;
      limit = Math.min(remaining, 1024 * 1024);
      remaining -= limit;
    }
    const reader = response.body.getReader();
    const data = new Uint8Array(limit);
    let used = 0,
      done = false;
    try {
      while (used < limit) {
        const chunk = await reader.read();
        if (chunk.done) {
          done = true;
          break;
        }
        const part = chunk.value.subarray(0, limit - used);
        data.set(part, used);
        used += part.length;
      }
    } finally {
      if (!done) reader.cancel().catch(() => {});
    }
    remaining += limit - used;
    if (!used || (range && !Number.isSafeInteger(+range[3])))
      throw Error("预览数据为空");
    return {
      bytes: data.subarray(0, used),
      size: range ? +range[3] : used,
      base: response.url,
    };
  }
  if (ext === "m3u8") {
    const load = (address) =>
      playlist(address, signal, 0, async (u) => {
        const result = await read(u, null, 512 * 1024);
        return [new TextDecoder().decode(result.bytes), result.base];
      });
    let v = (await load(url)).findLast((v) => !v.separate);
    if (v && !v.parts) v = (await load(v.url))[0];
    if (!v?.parts) throw Error("不支持该播放列表");
    const chunks = [];
    async function append(p) {
      const chunk = await read(
        p.url,
        p.range?.offset,
        p.range?.length ?? remaining,
      );
      chunks.push(chunk.bytes);
    }
    if (v.init) await append(v.init);
    let seconds = 0;
    for (const p of v.parts.slice(0, 6)) {
      if (seconds >= previewSeconds || !remaining) break;
      await append(p);
      seconds += p.duration;
    }
    return new M.BlobSource(new Blob(chunks));
  }
  if (ext === "dash") await biliHeaders();
  // Small cached ranges also cover MP4 files with the index at the end.
  const block = 128 * 1024;
  const first = await read(url, 0, block);
  if (first.bytes.length === first.size) return new M.BufferSource(first.bytes);
  const pages = new Map([[0, first]]);
  return new M.CustomSource({
    getSize: () => first.size,
    async read(start, end) {
      if (end - start > previewLimit) throw Error("索引过大");
      const bytes = new Uint8Array(end - start);
      for (let pos = start; pos < end;) {
        signal.throwIfAborted();
        const base = pos - (pos % first.bytes.length);
        if (!pages.has(base))
          pages.set(
            base,
            read(url, base, Math.min(first.bytes.length, first.size - base)),
          );
        const page = await pages.get(base);
        const part = page.bytes.subarray(pos - base, end - base);
        if (!part.length) throw Error("预览分段不完整");
        bytes.set(part, pos - start);
        pos += part.length;
      }
      return bytes;
    },
  });
}

async function drawPreview(tile, url, ext, signal) {
  const M = await import("./vendor/mediabunny.min.mjs");
  const source = await previewSource(M, url, ext, signal);
  const input = new M.Input({
    source,
    formats: [M.MP4, M.WEBM, M.QTFF, M.MATROSKA, M.MPEG_TS],
  });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) return;
    const sink = new M.CanvasSink(track, {
      width: 320,
      height: 180,
      fit: "contain",
      poolSize: 2,
    });
    const start = await track.getFirstTimestamp();
    const times = Array.from(
      { length: previewSeconds * 10 },
      (_, i) => start + i / 10,
    );
    const canvas = el("canvas");
    canvas.width = 320;
    canvas.height = 180;
    const ctx = canvas.getContext("2d", { alpha: false });
    let begun;
    for await (const frame of sink.canvasesAtTimestamps(times)) {
      signal.throwIfAborted();
      if (!frame) continue;
      begun ??= performance.now();
      const delay =
        (frame.timestamp - start) * 1000 - (performance.now() - begun);
      if (delay > 0) await sleep(Math.min(delay, 150));
      signal.throwIfAborted();
      ctx.drawImage(frame.canvas, 0, 0);
      if (!canvas.parentNode) tile.append(canvas);
      if (performance.now() - begun >= previewSeconds * 1000) break;
    }
  } finally {
    input.dispose();
  }
}

const previewDialog = $("dialog");
const largeVideo = previewDialog.querySelector("video");
const previewMessage = previewDialog.querySelector("p");
let player, opened;
async function openPreview(url, ext, poster) {
  if (!web(url) || previewDialog.open || opened) return;
  opened = new AbortController();
  const signal = opened.signal;
  largeVideo.muted = largeVideo.defaultMuted = true;
  largeVideo.poster = poster || "";
  previewMessage.hidden = true;
  previewDialog.showModal();
  schedulePreviews();
  function error() {
    if (signal.aborted) return;
    previewMessage.textContent = "暂时无法预览，请检查视频格式或刷新原网页。";
    previewMessage.hidden = false;
  }
  largeVideo.onerror = error;
  try {
    if (ext === "m3u8") {
      const v = best(await playlist(url, signal), await settings());
      if (v.separate) throw Error();
      if (!v.parts) await playlist(v.url, signal);
      signal.throwIfAborted();
      player = new Hls({ enableWorker: false });
      player.on(Hls.Events.ERROR, (_, d) => {
        if (d.fatal) error();
      });
      player.loadSource(v.url);
      player.attachMedia(largeVideo);
    } else {
      if (ext === "dash") await biliHeaders();
      signal.throwIfAborted();
      largeVideo.src = url;
    }
    await largeVideo.play();
  } catch (e) {
    if (e.name !== "NotAllowedError") error();
  }
}
$("#close").onclick = () => previewDialog.close();
previewDialog.onclose = () => {
  opened?.abort();
  opened = null;
  player?.destroy();
  player = null;
  largeVideo.onerror = null;
  largeVideo.pause();
  largeVideo.removeAttribute("src");
  largeVideo.removeAttribute("poster");
  largeVideo.load();
  schedulePreviews();
};

const previews = new Map();
const previewObserver = new IntersectionObserver((entries) => {
  for (const { target, isIntersecting } of entries) {
    const item = previews.get(target);
    if (item) item.visible = isIntersecting;
  }
  schedulePreviews();
});
document.addEventListener("visibilitychange", schedulePreviews);
let playing = 0;
function schedulePreviews() {
  for (const [tile, item] of previews) {
    if (
      !item.visible ||
      document.hidden ||
      previewDialog.open ||
      !item.enabled ||
      !tile.isConnected
    ) {
      if (item.controller && !tile.querySelector("canvas")) item.done = false;
      item.controller?.abort();
      continue;
    }
    if (item.done || item.controller || playing >= 2) continue;
    item.done = true;
    const ctrl = (item.controller = new AbortController());
    const signal = AbortSignal.any([ctrl.signal, AbortSignal.timeout(10000)]);
    playing++;
    tile.classList.add("sampling");
    drawPreview(tile, item.url, item.ext, signal)
      .catch(() => {
        /* Leave the poster or format visible if decoding fails. */
      })
      .finally(() => {
        ctrl.abort();
        playing--;
        item.controller = null;
        tile.classList.remove("sampling");
        schedulePreviews();
      });
  }
}
function makePreview(parent, ext) {
  const item = { ext };
  const label =
    ext === "dash" ? "B 站" : ext === "m3u8" ? "HLS" : ext.toUpperCase();
  const open = () => openPreview(item.selected(), ext, item.poster);
  const tile = btn(parent, label, open, "tile preview");
  tile.title = "放大预览（默认静音）";
  tile.setAttribute("aria-label", tile.title);
  previews.set(tile, item);
  previewObserver.observe(tile);
  function update(x, selected, enabled = true) {
    item.selected = selected;
    tile.disabled = ext === "mpd" || !web(x.url);
    item.enabled = !tile.disabled && enabled;
    if (item.url !== x.url && (!item.url || !item.done)) {
      item.controller?.abort();
      item.done = false;
      item.url = x.url;
      tile.querySelector("canvas")?.remove();
    }
    if (web(x.poster) && x.poster !== item.poster) {
      item.poster = x.poster;
      tile.querySelector("img")?.remove();
      const img = el("img", null, "", tile);
      img.alt = "";
      img.referrerPolicy = "no-referrer";
      img.loading = "lazy";
      img.onerror = () => img.remove();
      img.src = item.poster;
    }
    schedulePreviews();
  }
  function dispose() {
    previewObserver.unobserve(tile);
    previews.delete(tile);
    item.controller?.abort();
  }
  return { tile, open, update, dispose };
}
