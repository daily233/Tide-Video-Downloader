// Only the installed Windows copy has a native host marker.
const releaseAPI =
  "https://api.github.com/repos/daily233/Tide-Video-Downloader/releases/latest";
const releaseSums =
  "https://github.com/daily233/Tide-Video-Downloader/releases/latest/download/SHA256SUMS.txt";
const versionPattern =
  /^(?:0|[1-9]\d{0,4})\.(?:0|[1-9]\d{0,4})\.(?:0|[1-9]\d{0,4})$/;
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
async function fetchRelease(url) {
  return fetch(url, {
    cache: "no-store",
    credentials: "omit",
    signal: AbortSignal.timeout(12000),
  });
}
async function versionFromSums() {
  const r = await fetchRelease(releaseSums);
  if (!r.ok) throw Error("HTTP " + r.status);
  const target = new URL(r.url);
  if (
    target.protocol !== "https:" ||
    ![
      "github.com",
      "release-assets.githubusercontent.com",
      "objects.githubusercontent.com",
    ].includes(target.host) ||
    Number(r.headers.get("content-length")) > 8192
  )
    throw Error("校验清单来源或大小异常");
  const text = await r.text();
  const entries = text
    .split(/\r?\n/)
    .filter((line) => line.endsWith("-Chrome.zip"));
  const version =
    /^[a-f0-9]{64}  Tide-Video-Downloader-([\d.]+)-Chrome\.zip$/.exec(
      entries[0],
    )?.[1];
  if (
    text.length > 8192 ||
    entries.length !== 1 ||
    !versionPattern.test(version)
  )
    throw Error("版本清单无效");
  return version;
}
async function releaseVersion() {
  // Use the latest published attachment only on transport/HTTP failure.
  // Never substitute a different source for an invalid release record.
  const r = await fetchRelease(releaseAPI).catch(() => null);
  if (!r?.ok) {
    try {
      return await versionFromSums();
    } catch {
      const detail = r ? "HTTP " + r.status : "网络连接失败";
      throw Error(
        "GitHub 版本接口异常（" +
          detail +
          "），备用清单也不可用。请检查网络或打开 GitHub 发布页。",
      );
    }
  }
  const data = await r.json().catch(() => null);
  const tag = data?.tag_name;
  const version =
    typeof tag === "string" && tag.startsWith("v") && tag.slice(1);
  if (!versionPattern.test(version) || data.draft || data.prerelease)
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
        old?.current === currentVersion &&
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
    try {
      await installRelease(status.latest);
    } catch (error) {
      if (error.message === "无法获取 GitHub 正式版，请稍后重试")
        throw Error(
          "已发现新版，但旧版更新助手无法连接 GitHub。请打开 GitHub 发布页，运行最新 Setup.exe 覆盖安装。",
        );
      throw error;
    }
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
