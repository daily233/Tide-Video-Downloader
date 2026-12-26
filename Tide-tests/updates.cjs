const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const event = () => ({
  addListener(f) {
    this.fire = f;
  },
});
const data = {},
  jobs = {};
let managed = true,
  tag_name = "v2.3.0",
  requests = 0,
  reloads = 0,
  installs = 0;
const env = vm.createContext({
  URL,
  chain: Promise.resolve(),
  AbortSignal,
  setTimeout,
  clearTimeout,
  local: {
    get: async (o) => ({ ...o, ...data }),
    set: async (o) => Object.assign(data, structuredClone(o)),
  },
  session: { get: async () => jobs },
  fetch: async (url) => {
    if (url === "installed.json")
      return {
        ok: true,
        json: async () => ({ host: managed ? "com.daily233.tide" : null }),
      };
    requests++;
    return { ok: true, json: async () => ({ tag_name }) };
  },
  chrome: {
    alarms: { onAlarm: event() },
    runtime: {
      getManifest: () => ({ version: "2.2.0" }),
      getURL: (u) => u,
      onMessage: event(),
      onStartup: event(),
      onInstalled: event(),
      reload() {
        reloads++;
      },
      connectNative(name) {
        assert.equal(name, "com.daily233.tide");
        return {
          onMessage: event(),
          onDisconnect: event(),
          disconnect() {},
          postMessage(m) {
            assert.equal(m.version, tag_name.slice(1));
            installs++;
            this.onMessage.fire({ version: m.version });
          },
        };
      },
    },
  },
});
vm.runInContext(fs.readFileSync("Tide/updates.js", "utf8"), env);
(async () => {
  assert(env.compareVersions("2.10.0", "2.9.9") > 0);
  data.updateMode = "off";
  await env.runUpdate();
  assert.equal(requests, 0);
  await env.runUpdate(true);
  assert.equal(data.updateStatus.state, "available");
  data.updateMode = "auto";
  managed = false;
  await env.runUpdate(true);
  assert.equal(data.updateStatus.state, "available");
  managed = true;
  jobs.job1 = { state: "已暂停" };
  await env.runUpdate(true);
  assert.equal(data.updateStatus.state, "busy");
  assert.equal(installs, 0);
  delete jobs.job1;
  await Promise.all([env.runUpdate(), env.runUpdate(true)]);
  assert.equal(reloads, 1);
  assert.equal(installs, 1);
  await env.runUpdate();
  assert.equal(installs, 1);
  tag_name = "v2.2.0";
  await env.runUpdate(true);
  assert.equal(data.updateStatus.state, "latest");
  tag_name = "v2.4.0-rc.1";
  await env.runUpdate(true);
  assert.equal(data.updateStatus.state, "error");
  assert.equal(installs, 1);
  const sums = "a".repeat(64) + "  Tide-Video-Downloader-2.3.1-Chrome.zip\r\n";
  let apiStatus = 403,
    contents = sums,
    host = "release-assets.githubusercontent.com";
  const mock = env.fetch;
  env.fetch = async (url, options) => {
    if (url === "installed.json") return mock(url);
    assert.equal(options.credentials, "omit");
    if (url.startsWith("https://api.github.com/")) {
      if (!apiStatus) throw TypeError("Failed to fetch");
      return { ok: false, status: apiStatus };
    }
    assert.equal(
      url,
      "https://github.com/daily233/Tide-Video-Downloader/releases/latest/download/SHA256SUMS.txt",
    );
    return {
      ok: true,
      url: "https://" + host + "/asset",
      headers: { get: () => String(contents.length) },
      text: async () => contents,
    };
  };
  tag_name = "v2.3.1";
  await env.runUpdate(true);
  assert.equal(data.updateStatus.state, "installed");
  assert.equal(installs, 2);
  managed = false;
  for (apiStatus of [0, 429, 503]) {
    await env.runUpdate(true);
    assert.equal(data.updateStatus.latest, "2.3.1");
    assert.equal(data.updateStatus.state, "available");
  }
  apiStatus = 403;
  for (contents of [
    "",
    sums + sums,
    sums.replace("2.3.1", "2.3.1-alpha"),
    "not a release",
  ]) {
    await env.runUpdate(true);
    assert.equal(data.updateStatus.state, "error");
    assert.match(data.updateStatus.message, /403/);
  }
  contents = sums;
  host = "example.org";
  await env.runUpdate(true);
  assert.equal(data.updateStatus.state, "error");
  assert.equal(installs, 2);
  console.log("Update scheduler and native messaging tests passed");
})();
