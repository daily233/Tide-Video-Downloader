(async () => {
  const version = chrome.runtime.getManifest().version;
  const root = $("#updates");
  const link =
    "https://github.com/daily233/Tide-Video-Downloader/releases/latest";
  const open = () => chrome.tabs.create({ url: link });
  if (!root) {
    const { updateStatus: u } = await local.get("updateStatus");
    if (
      u?.current === version &&
      ["available", "busy", "error", "installing"].includes(u.state)
    ) {
      const item = el(
        "button",
        u.state === "error" ? "更新检查异常 · 查看设置" : u.message + " · 查看",
        "update-link",
      );
      item.onclick = () => chrome.runtime.openOptionsPage();
      $("header").after(item);
    }
    return;
  }
  const managed = await fetch(chrome.runtime.getURL("installed.json"), {
    cache: "no-store",
  })
    .then((r) => r.json())
    .then((v) => v.host === "com.daily233.tide")
    .catch(() => false);
  const heading = el("div", null, "row", root);
  el("strong", "软件更新 · v" + version, "", heading);
  btn(heading, "GitHub 发布页 ↗", open);
  const row = el("label", "更新方式", "row", root);
  const mode = el("select", null, "", row);
  if (managed) mode.add(new Option("自动检查并安装", "auto"));
  mode.add(new Option("仅提醒", "notify"));
  mode.add(new Option("关闭自动检查", "off"));
  const prefs = await local.get({
    updateMode: managed ? "auto" : "notify",
    updateStatus: null,
  });
  mode.value =
    !managed && prefs.updateMode === "auto" ? "notify" : prefs.updateMode;
  mode.onchange = async () => {
    await local.set({ updateMode: mode.value });
    toast("更新方式已保存");
  };
  el(
    "small",
    managed
      ? "每 12 小时检查 GitHub 正式版。自动安装会重载扩展，下载期间暂缓。"
      : "每 12 小时检查 GitHub 正式版。当前为手动安装版，Windows 可运行安装助手启用自动升级。",
    "",
    root,
  );
  const status = el("p", null, "", root);
  status.setAttribute("role", "status");
  const actions = el("div", null, "row", root);
  const time = el("small", null, "grow", actions);
  const check = btn(
    actions,
    "检查更新",
    async () => {
      check.disabled = true;
      try {
        const ok = await chrome.runtime.sendMessage({ update: "check" });
        if (!ok) toast("请重新打开设置后再试");
      } finally {
        check.disabled = false;
      }
    },
    "primary",
  );
  mode.addEventListener("change", label);
  function label() {
    check.textContent =
      managed && mode.value === "auto" ? "检查并安装" : "检查更新";
  }
  label();
  function show(u) {
    status.textContent = u?.current === version ? u.message : "尚未检查";
    time.textContent = u?.time
      ? "上次检查 " + new Date(u.time).toLocaleString("zh-CN")
      : "";
  }
  show(prefs.updateStatus);
  chrome.storage.onChanged.addListener((c, a) => {
    if (a === "local" && c.updateStatus) show(c.updateStatus.newValue);
  });
})();
