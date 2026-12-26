let tab, s, player;
const rows = new Map();
function submit(tasks) {
  return chrome.runtime.sendMessage({ tasks }).then((ok) => {
    if (ok === true) window.close();
    else if (ok?.error) toast(ok.error);
  });
}
$("#manager").onclick = () => submit([]);
$("#batch").onclick = async () => {
  try {
    const jobs = [...rows.values()]
      .filter((r) => r.box.checked)
      .map((r) => r.job());
    if (jobs.length) await submit(jobs);
    else toast("请先勾选视频");
  } catch (e) {
    toast(e.message);
  }
};
function add(x) {
  if (x.ext === "dash") return addBili(x);
  const card = el("article", null, "", $("#list")),
    top = el("div", null, "row", card);
  const box = el("input", null, "", top);
  box.type = "checkbox";
  box.disabled = x.ext === "mpd";
  const tile = el("div", x.ext.toUpperCase(), "tile", top);
  if (web(x.poster)) {
    const im = el("img", null, "", tile);
    im.referrerPolicy = "no-referrer";
    im.src = x.poster;
    im.onerror = () => im.remove();
  }
  const info = el("div", null, "grow", top);
  const title = x.title || tab.title || "视频";
  el("strong", title, "cut", info);
  const meta = el("small", null, "", info);
  const line = el("div", null, "row actions", card);
  let selected, variants;
  function update(y) {
    x = y;
    meta.textContent = [
      new URL(x.url).hostname,
      x.ext.toUpperCase(),
      x.height && x.height + "p",
      x.duration && duration(x.duration),
      x.size && x.ext !== "m3u8" && bytes(x.size),
    ]
      .filter(Boolean)
      .join(" · ");
  }
  update(x);
  const isHls = x.ext === "m3u8";
  if (isHls)
    btn(line, "选画质", async (b) => {
      b.disabled = true;
      b.textContent = "解析中…";
      try {
        variants = await playlist(x.url);
        selected = best(variants, s);
        const select = el("select");
        for (const v of variants) {
          const o = new Option(v.label, v.url);
          o.disabled = !!v.separate;
          select.add(o);
        }
        select.value = selected.url;
        select.onchange = () => {
          selected = variants[select.selectedIndex];
          stats();
        };
        const extra = el("small", null, "", card);
        async function stats() {
          const v = selected;
          extra.textContent = "";
          if (v.separate) {
            extra.textContent = "不支持独立音轨";
            return;
          }
          try {
            const d = v.duration || (await playlist(v.url))[0].duration;
            if (v === selected && d)
              extra.textContent =
                duration(d) +
                (v.rate ? " · 约 " + bytes((d * v.rate) / 8) : "");
          } catch (e) {
            if (v === selected) extra.textContent = e.message;
          }
        }
        b.replaceWith(select);
        stats();
      } finally {
        b.disabled = false;
        b.textContent = "选画质";
      }
    });
  if (x.ext !== "mpd")
    btn(line, "预览", async () => {
      const v = $("video");
      player?.destroy();
      v.removeAttribute("src");
      v.load();
      if (isHls) {
        const variant = selected || best(await playlist(x.url), s);
        if (variant.separate) throw Error("不支持独立音轨");
        if (!variant.parts) await playlist(variant.url);
        player = new Hls({ enableWorker: false });
        player.on(Hls.Events.ERROR, (_, d) => {
          if (d.fatal) toast("当前视频无法预览");
        });
        player.loadSource(variant.url);
        player.attachMedia(v);
      } else v.src = x.url;
      $("dialog").showModal();
      v.play().catch(() => toast("请点击播放或检查视频格式"));
    });
  btn(line, "复制", async () => {
    await navigator.clipboard.writeText(selected?.url || x.url);
    toast("已复制链接");
  });
  function job() {
    if (selected?.separate) throw Error("请选择包含音频的画质");
    return {
      id: crypto.randomUUID(),
      url: selected?.url || x.url,
      title,
      ext: x.ext,
      height: selected?.height || x.height,
      created: Date.now(),
      state: "等待中",
    };
  }
  if (x.ext === "mpd") el("small", "DASH 仅支持复制地址", "", line);
  else btn(line, "↓ 下载", () => submit([job()]), "primary");
  rows.set(x.url, { box, job, update, card, ext: x.ext });
}
$("dialog").onclose = () => {
  player?.destroy();
  $("video").removeAttribute("src");
  $("video").load();
};
$("#close").onclick = () => $("dialog").close();
async function main() {
  s = await settings();
  [tab] = await chrome.tabs.query({ currentWindow: true, active: true });
  if (tab.url && biliPage(tab.url))
    $("#empty p").textContent =
      "请刷新 B 站视频页，播放几秒或切换一次画质。若仍为空，请检查扩展的网站访问权限。";
  const key = "tab" + tab.id;
  const focusKey = "focus" + tab.id;
  const hint = (await session.get(focusKey))[focusKey];
  if (hint) await session.remove(focusKey);
  const focus = hint && Date.now() - hint.time < 10000 ? hint : null;
  let pinned,
    selectedOnce = false;
  function render(data = []) {
    pinned ??= findCurrent(data, focus)?.url;
    const items = data.filter((x) => x.url === pinned || visible(x, s));
    for (const [url, r] of rows)
      if (!items.some((x) => x.url === url && x.ext === r.ext)) {
        r.card.remove();
        rows.delete(url);
      }
    for (const x of items) {
      if (rows.has(x.url)) rows.get(x.url).update(x);
      else add(x);
    }
    const current = rows.get(pinned);
    $("#focusHint").hidden = !focus || !!current;
    if (current) {
      if (!current.card.classList.contains("current")) {
        current.card.classList.add("current");
        const tag = el("b", "当前视频", "current-tag");
        current.card.querySelector("strong").before(tag);
        $("#list").prepend(current.card);
      }
      if (!current.box.disabled && !selectedOnce) {
        current.box.checked = true;
        selectedOnce = true;
      }
    }
    $("#count").textContent = items.length;
    $("#empty").hidden = !!items.length;
    $("#batch").disabled = !items.length;
  }
  chrome.storage.onChanged.addListener((c, a) => {
    if (a === "session" && c[key]) render(c[key].newValue);
  });
  render((await session.get(key))[key]);
}
main();
