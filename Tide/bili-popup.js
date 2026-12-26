function addBili(x) {
  const card = el("article", null, "", $("#list")),
    top = el("div", null, "row", card);
  const box = el("input", null, "", top);
  box.type = "checkbox";
  const preview = makePreview(top, x.ext);
  const info = el("div", null, "grow", top);
  const title = el("strong", null, "cut", info);
  const meta = el("small", null, "", info);
  const line = el("div", null, "row actions", card);
  const select = el("select", null, "grow", line);
  select.title = "选择视频轨道";
  const download = btn(line, "合并下载 MP4", () => submit([job()]), "primary");
  const note = el("small", null, "", card);
  let video, audio, chosen;
  function update(y) {
    x = y;
    title.textContent = x.title || tab.title || "哔哩哔哩视频";
    title.title = title.textContent;
    const vids = [...x.video].sort(
      (a, b) =>
        (b.height || 0) - (a.height || 0) ||
        Number(b.codec === "H.264") - Number(a.codec === "H.264") ||
        (b.rate || 0) - (a.rate || 0),
    );
    audio = [...x.audio].sort(
      (a, b) =>
        Number(b.codec === "AAC") - Number(a.codec === "AAC") ||
        (b.rate || 0) - (a.rate || 0) ||
        Number(!!b.seen) - Number(!!a.seen),
    )[0];
    const eligible = vids.filter(
      (v) => !s.quality || !v.height || v.height <= s.quality,
    );
    video =
      vids.find((v) => v.id === chosen) ||
      eligible.find((v) => v.seen) ||
      eligible[0] ||
      vids.at(-1);
    const sample = vids.findLast((v) => v.codec === "H.264") || vids.at(-1);
    preview.update({ url: sample?.url, poster: x.poster }, () => video?.url);
    select.replaceChildren();
    for (const v of vids) {
      const label = [
        v.height ? v.height + "p" : "轨道 " + v.id.split("-")[2].split(".")[0],
        v.codec,
        v.seen && "已播放",
        v.size && bytes(v.size),
      ]
        .filter(Boolean)
        .join(" · ");
      select.add(new Option(label, v.id));
    }
    if (video) select.value = video.id;
    select.disabled = !video;
    box.disabled = download.disabled = !video || !audio;
    if (box.disabled) box.checked = false;
    meta.textContent = [
      "B 站 · CID " + x.cid,
      x.duration && duration(x.duration),
      video && audio ? "画面 + 声音" : video ? "仅检测到画面" : "仅检测到声音",
    ]
      .filter(Boolean)
      .join(" · ");
    note.textContent = box.disabled
      ? "请播放几秒或切换画质，等待" + (video ? "音频" : "视频") + "轨道。"
      : "将自动合并" + (audio.codec || "") + "音轨。下载时请保留管理页。";
  }
  select.onchange = () => {
    chosen = select.value;
    update(x);
  };
  function job() {
    if (!video || !audio) throw Error("还没有检测到完整的音视频轨道");
    return {
      id: crypto.randomUUID(),
      created: Date.now(),
      state: "等待中",
      ext: "dash",
      title: title.textContent,
      poster: x.poster,
      height: video.height,
      url: video.url,
      video,
      audio,
    };
  }
  update(x);
  rows.set(x.url, { box, job, update, card, preview, ext: x.ext });
}
