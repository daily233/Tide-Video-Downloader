async function init() {
  const s = await settings(),
    form = $("form");
  for (const [key, label, options] of [
    ["theme", "外观", { auto: "跟随系统", light: "浅色", dark: "深色" }],
    [
      "quality",
      "默认画质上限",
      { 0: "最高", 2160: "2160p", 1080: "1080p", 720: "720p", 480: "480p" },
    ],
    ["folder", "下载目录下的子文件夹"],
    ["jobs", "并行任务数", [1, 6]],
    ["parallel", "并发分片数", [1, 12]],
    ["retries", "分片重试次数", [0, 6]],
    ["min", "隐藏小于此大小的视频（MB）", [0, 100]],
    ["days", "完成记录保留天数", [1, 365]],
    ["float", "视频悬浮入口"],
    ["notify", "下载完成通知"],
  ]) {
    const row = el("label", label, "row", form);
    const select = options && !Array.isArray(options);
    const f = el(select ? "select" : "input", null, "", row);
    f.name = key;
    if (select)
      for (const [v, t] of Object.entries(options)) f.add(new Option(t, v));
    else if (options) {
      f.type = "number";
      [f.min, f.max] = options;
      f.required = true;
    } else if (typeof s[key] === "boolean") {
      f.type = "checkbox";
      f.checked = s[key];
    } else {
      f.placeholder = "默认下载目录";
      f.maxLength = 40;
    }
    f.value = s[key];
  }
  const toggle = form.elements.namedItem("float");
  toggle.onchange = () => local.set({ float: toggle.checked });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.float)
      toggle.checked = changes.float.newValue ?? true;
  });
  el("button", "保存设置", "primary", form);
  form.onsubmit = async (e) => {
    e.preventDefault();
    for (const k in s) {
      const f = form.elements[k];
      s[k] =
        f.type === "checkbox"
          ? f.checked
          : typeof s[k] === "number"
            ? Number(f.value)
            : f.value.trim();
    }
    await local.set(s);
    toast("设置已保存");
  };
}
init();
