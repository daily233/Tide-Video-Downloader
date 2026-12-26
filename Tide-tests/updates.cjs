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
  console.log("Update scheduler and native messaging tests passed");
})();
