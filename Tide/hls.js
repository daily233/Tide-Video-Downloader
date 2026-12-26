function resolveUrl(path, base) {
  const url = new URL(path, base);
  if (!web(url.href) || url.username || url.password)
    throw Error("无效的媒体地址");
  return url.href;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function get(url, signal, retries = 1, range, text = false) {
  for (let i = 0; ; i++) {
    signal?.throwIfAborted();
    try {
      const headers = range
        ? {
            Range:
              "bytes=" + range.offset + "-" + (range.offset + range.length - 1),
          }
        : {};
      const r = await fetch(url, {
        headers,
        credentials: "omit",
        signal: AbortSignal.any([
          AbortSignal.timeout(30000),
          ...(signal ? [signal] : []),
        ]),
      });
      if (!r.ok || (range && r.status !== 206))
        throw Error("服务器响应 " + r.status);
      if (text) {
        if (+r.headers.get("content-length") > 8388608)
          throw Error("播放列表过大");
        return [await r.text(), r.url];
      }
      const b = new Uint8Array(await r.arrayBuffer());
      if (!b.length || (range && b.length !== range.length))
        throw Error("分片不完整");
      return b;
    } catch (e) {
      if (i >= retries || signal?.aborted) throw e;
      await sleep(400 * (i + 1));
    }
  }
}
async function playlist(url, signal, retries, readText) {
  const [raw, base] = readText
    ? await readText(url)
    : await get(url, signal, retries, null, true);
  if (!raw.trim().startsWith("#EXTM3U")) throw Error("无效的播放列表");
  if (/^#EXT-X-(?:SESSION-)?KEY:(?!METHOD=NONE\s*$)/im.test(raw))
    throw Error("不支持加密视频");
  const p = new m3u8Parser.Parser();
  p.push(raw);
  p.end();
  const m = p.manifest;
  if (m.playlists?.length) {
    return m.playlists
      .map((v) => {
        const a = v.attributes || {},
          height = a.RESOLUTION?.height || 0,
          rate = a.BANDWIDTH || 0;
        const separate = Object.values(
          m.mediaGroups?.AUDIO?.[a.AUDIO] || {},
        ).some((x) => x.uri);
        return {
          url: resolveUrl(v.uri, base),
          height,
          rate,
          separate,
          label:
            [
              height && height + "p",
              rate && Math.round(rate / 1000) + " kb/s",
              separate && "独立音轨不支持",
            ]
              .filter(Boolean)
              .join(" · ") || "原画",
        };
      })
      .sort((a, b) => b.height - a.height || b.rate - a.rate);
  }
  if (!m.endList) throw Error("仅支持点播，无法下载直播");
  if (!m.segments.length) throw Error("播放列表为空");
  if (m.segments.some((x) => x.key || x.gap || x.discontinuity))
    throw Error("不支持加密、缺失或不连续分片");
  const part = (x) => ({ url: resolveUrl(x.uri, base), range: x.byterange });
  const init = m.segments[0].map;
  if (m.segments.some((x) => JSON.stringify(x.map) !== JSON.stringify(init)))
    throw Error("不支持多段初始化轨道");
  return [
    {
      url,
      label: "原始画质",
      duration: m.segments.reduce((a, x) => a + x.duration, 0),
      init: init && part(init),
      parts: m.segments.map((s) => ({ ...part(s), duration: s.duration })),
    },
  ];
}
function best(list, s) {
  return (
    list.find((v) => !v.separate && (!+s.quality || v.height <= +s.quality)) ||
    list.filter((v) => !v.separate).at(-1) ||
    list[0]
  );
}
