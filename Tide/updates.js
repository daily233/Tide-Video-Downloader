// Only the installed Windows copy has a native host marker.
const releaseAPI =
  "https://api.github.com/repos/daily233/Tide-Video-Downloader/releases/latest";
const updaterName = "com.daily233.tide";
const currentVersion = chrome.runtime.getManifest().version;
const interval = 12 * 60;
const alarmName = "tide-update";
let checking;
let applyingUpdate = false;

function compareVersions(a, b) {
  const parts = b.split(".").map(Number);
  for (const [i, n] of a.split(".").entries()) {
    const diff = Number(n) - parts[i];
    if (diff) return diff;
  }
  return 0;
}
async function managedCopy() {
  try {
    const response = await fetch(chrome.runtime.getURL("installed.json"), {
      cache: "no-store",
    });
    return response.ok && (await response.json()).host === updaterName;
  } catch {
    return false;
  }
}
async function releaseVersion() {
  const r = await fetch(releaseAPI, {
    cache: "no-store",
    credentials: "omit",
    signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) throw Error("GitHub 返回 " + r.status + "，请稍后重试");
  const data = await r.json();
  const version =
    /^v((?:0|[1-9]\d{0,4})\.(?:0|[1-9]\d{0,4})\.(?:0|[1-9]\d{0,4}))$/.exec(
      data.tag_name,
    )?.[1];
  if (data.draft || data.prerelease || !version)
    throw Error("没有可用的正式版本");
  return version;
}
function installRelease(version) {
  return new Promise((resolve, reject) => {
    const port = chrome.runtime.connectNative(updaterName);
    const timer = setTimeout(() => {
      port.disconnect();
      reject(Error("更新超时，请重试"));
    }, 120000);
    port.onDisconnect.addListener(() => {
      clearTimeout(timer);
      void chrome.runtime.lastError;
      reject(Error("更新助手连接中断，请检查安装路径或重新运行安装助手"));
    });
    port.onMessage.addListener((result) => {
      clearTimeout(timer);
      if (result.version === version) resolve();
      else reject(Error(result.error || "更新助手返回了意外版本"));
      port.disconnect();
    });
    port.postMessage({ action: "install", version });
  });
}
async function busyDownloads() {
  const data = await session.get();
  return Object.entries(data).some(
    ([k, j]) =>
      k.startsWith("job") &&
      ["等待中", "下载中", "已暂停", "合并中", "保存中"].includes(j.state),
  );
}
async function checkRelease(manual) {
  const { updateMode = "auto", updateStatus: old } = await local.get({
    updateMode: "auto",
    updateStatus: null,
  });
  if (
    !manual &&
    (updateMode === "off" ||
      (Date.now() - (old?.time || 0) < interval * 60000 &&
        old?.state !== "busy"))
  )
    return;
  const status = {
    time: Date.now(),
    current: currentVersion,
    state: "checking",
  };
  const save = async (state, message) => {
    Object.assign(status, { state, message });
    await local.set({ updateStatus: status });
  };
  try {
    await save("checking", "正在检查 GitHub 正式版…");
    status.latest = await releaseVersion();
    if (compareVersions(status.latest, currentVersion) <= 0)
      return await save("latest", "当前已是最新版本");
    const managed = await managedCopy();
    const mode = (await local.get({ updateMode: "auto" })).updateMode;
    if (!managed || mode !== "auto")
      return await save("available", "发现新版本 v" + status.latest);
    // Wait for queued task submissions before blocking new downloads.
    applyingUpdate = true;
    await chain;
    if (await busyDownloads())
      return await save("busy", "下载任务结束后再更新");
    await save("installing", "正在校验并安装 v" + status.latest + "…");
    await installRelease(status.latest);
    await save("installed", "已安装 v" + status.latest + "，正在重新加载");
    chrome.runtime.reload();
  } catch (e) {
    await save(
      "error",
      e.message === "Failed to fetch"
        ? "无法连接 GitHub，请检查网络"
        : e.message,
    );
  } finally {
    applyingUpdate = false;
  }
}
function runUpdate(manual = false) {
  if (!checking)
    checking = checkRelease(manual).finally(() => {
      checking = null;
    });
  return checking;
}
function scheduleUpdate() {
  chrome.alarms.create(alarmName, { delayInMinutes: 1, periodInMinutes: 15 });
}
chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === alarmName) runUpdate();
});
chrome.runtime.onStartup.addListener(scheduleUpdate);
chrome.runtime.onInstalled.addListener(() => {
  scheduleUpdate();
  local.get("updateStatus").then(({ updateStatus: s }) => {
    if (s?.latest === currentVersion)
      local.set({
        updateStatus: {
          ...s,
          current: currentVersion,
          state: "latest",
          message: "已更新至 v" + currentVersion,
        },
      });
  });
});
chrome.runtime.onMessage.addListener((m, s, reply) => {
  if (m.update !== "check" || s.url !== chrome.runtime.getURL("settings.html"))
    return;
  runUpdate(true).then(
    () => reply(true),
    () => reply(false),
  );
  return true;
});
