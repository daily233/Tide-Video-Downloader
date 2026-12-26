// Restrict the playback origin header to this extension's Bilibili media requests.
async function biliHeaders() {
  const rule = {
    id: 210,
    priority: 1,
    action: {
      type: "modifyHeaders",
      requestHeaders: [
        {
          header: "Referer",
          operation: "set",
          value: "https://www.bilibili.com/",
        },
      ],
    },
    condition: {
      initiatorDomains: [chrome.runtime.id],
      requestDomains: biliDomains,
      resourceTypes: ["xmlhttprequest", "media"],
      urlFilter: ".m4s",
    },
  };
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [rule.id],
    addRules: [rule],
  });
}
async function ready(j, signal) {
  while (j.state === "已暂停") {
    signal.throwIfAborted();
    await sleep(180);
  }
  signal.throwIfAborted();
}
async function rangeChunk(url, start, total, signal) {
  const end = Math.min(start + 4 * 1024 * 1024, total || Infinity) - 1;
  const response = await fetch(url, {
    credentials: "omit",
    headers: { Range: "bytes=" + start + "-" + end },
    signal: AbortSignal.any([signal, AbortSignal.timeout(60000)]),
  });
  if (!response.ok) {
    if ([401, 403, 410].includes(response.status))
      throw Error(
        "地址失效或无权访问（" +
          response.status +
          "），请刷新原页、重新播放后新建任务",
      );
    throw Error("媒体服务器响应 " + response.status);
  }
  if (/text\/|json/i.test(response.headers.get("content-type")))
    throw Error("服务器没有返回媒体数据");
  let size = total,
    count;
  if (response.status === 206) {
    const m = /^bytes (\d+)-(\d+)\/(\d+)$/i.exec(
      response.headers.get("content-range") || "",
    );
    if (
      !m ||
      +m[1] !== start ||
      +m[2] >= +m[3] ||
      +m[2] < start ||
      !Number.isSafeInteger(+m[3])
    )
      throw Error("分段范围异常");
    size = +m[3];
    count = +m[2] - start + 1;
  } else if (start) throw Error("服务器不支持续传");
  const blob = await response.blob();
  if (response.status === 200) size = count = blob.size;
  if (!blob.size || count !== blob.size || (total && total !== size))
    throw Error("轨道长度不匹配，请重新播放");
  return { blob, size };
}
async function downloadTrack(t, j, signal, lengths, index) {
  const urls = [...new Set([t.url, ...(t.backup || [])])].filter(
    (u) => biliTrack(u)?.id === t.id,
  );
  if (!urls.length) throw Error("不支持的媒体来源");
  const parts = [];
  let offset = 0,
    total = 0,
    source = 0;
  do {
    let chunk;
    for (let attempt = 0; ; attempt++) {
      await ready(j, signal);
      try {
        chunk = await rangeChunk(urls[source], offset, total, signal);
        break;
      } catch (e) {
        signal.throwIfAborted();
        if (
          attempt >= Math.max(config.retries, urls.length - 1) ||
          (/无权访问/.test(e.message) && attempt >= urls.length - 1)
        ) {
          throw Error(
            (index ? "音轨" : "画面") +
              "下载失败 · " +
              (e instanceof TypeError
                ? "网络不可用，请刷新视频页后重新添加"
                : e.message),
          );
        }
        source = (source + 1) % urls.length;
        await sleep(400 * (attempt + 1));
      }
    }
    total = lengths[index] = chunk.size;
    parts.push(chunk.blob);
    offset += chunk.blob.size;
    j.bytes += chunk.blob.size;
    j.done = j.bytes;
    if (lengths.every(Boolean)) j.total = lengths[0] + lengths[1];
  } while (offset < total);
  return new Blob(parts, { type: index ? "audio/mp4" : "video/mp4" });
}
async function dashDirectory() {
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle("tide-mux", { create: true });
}
async function clearDashFiles() {
  const dir = await dashDirectory();
  for await (const name of dir.keys())
    if (/^[\da-f-]{36}\.mp4$/.test(name)) await dir.removeEntry(name);
}
async function combineDash(j, r) {
  const signal = r.ctrl.signal;
  const v = biliTrack(j.video.url),
    a = biliTrack(j.audio.url);
  if (!v || !a || v.group !== a.group || v.id === a.id)
    throw Error("无法匹配同一分集的音视频");
  await biliHeaders();
  const lengths = [0, 0];
  const blobs = await Promise.all(
    [j.video, j.audio].map((t, i) => downloadTrack(t, j, signal, lengths, i)),
  );
  await ready(j, signal);
  j.state = "合并中";
  const M = await import("./vendor/mediabunny.min.mjs");
  const inputs = blobs.map(
    (blob) =>
      new M.Input({
        formats: [new M.Mp4InputFormat()],
        source: new M.BlobSource(blob),
      }),
  );
  let output, writable;
  try {
    const tracks = await Promise.all([
      inputs[0].getPrimaryVideoTrack(),
      inputs[1].getPrimaryAudioTrack(),
    ]);
    if (tracks.some((t) => !t)) throw Error("缺少画面或声音，请切换画质再试");
    j.height = await tracks[0].getDisplayHeight();
    const durations = await Promise.all(tracks.map((t) => t.computeDuration()));
    if (Math.abs(durations[0] - durations[1]) > 3)
      throw Error("音视频时长不匹配，请刷新原页面");
    const codecs = await Promise.all(tracks.map((t) => t.getCodec()));
    if (!codecs[0] || !codecs[1])
      throw Error("不支持此编码，请尝试 H.264 和 AAC");
    const sources = [
      new M.EncodedVideoPacketSource(codecs[0]),
      new M.EncodedAudioPacketSource(codecs[1]),
    ];
    signal.throwIfAborted();
    const dir = await dashDirectory(),
      name = j.id + ".mp4";
    const file = await dir.getFileHandle(name, { create: true });
    r.cleanup = () => dir.removeEntry(name).catch(() => {});
    writable = await file.createWritable();
    output = new M.Output({
      format: new M.Mp4OutputFormat({ fastStart: false }),
      target: new M.StreamTarget(writable, {
        chunked: true,
        chunkSize: 4194304,
      }),
    });
    output.addVideoTrack(sources[0]);
    output.addAudioTrack(sources[1]);
    await output.start();
    await Promise.all(
      tracks.map(async (track, i) => {
        const decoderConfig = await track.getDecoderConfig();
        let first = true;
        for await (const packet of new M.EncodedPacketSink(track).packets()) {
          signal.throwIfAborted();
          await sources[i].add(packet, first ? { decoderConfig } : undefined);
          first = false;
        }
        if (first) throw Error("空轨道，无法合并");
        sources[i].close();
      }),
    );
    await output.finalize();
    signal.throwIfAborted();
    return URL.createObjectURL(await file.getFile());
  } catch (e) {
    if (output && output.state !== "finalized")
      await output.cancel().catch(() => {});
    if (writable && !writable.locked) await writable.abort().catch(() => {});
    await r.cleanup?.();
    if (e.name === "QuotaExceededError")
      throw Error("本地临时空间不足，请清理磁盘后重试");
    throw e;
  } finally {
    inputs.forEach((i) => i.dispose());
  }
}
