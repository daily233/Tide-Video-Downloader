const vm = require("node:vm"),
  fs = require("fs"),
  assert = require("node:assert/strict");
const event = () => ({
  addListener(fn) {
    this.fn = fn;
  },
});
const data = {},
  chrome = {
    action: { setBadgeText() {}, setBadgeBackgroundColor() {} },
    webRequest: { onBeforeRequest: event(), onHeadersReceived: event() },
    tabs: { onRemoved: event() },
    storage: {
      session: {
        async set(o) {
          Object.assign(data, o);
        },
        async get() {
          return data;
        },
      },
      local: { get: (d) => d },
      onChanged: event(),
    },
    alarms: { onAlarm: event() },
    runtime: {
      getManifest: () => ({ version: "2.2.0" }),
      onInstalled: event(),
      onStartup: event(),
      onMessage: event(),
      getURL: () => "chrome-extension://demo/",
    },
  };
const env = vm.createContext({ URL, console, chrome, importScripts: run });
function run(file) {
  return vm.runInContext(fs.readFileSync("Tide/" + file, "utf8"), env);
}
run("background.js");
(async () => {
  const req = {
    tabId: 2,
    type: "media",
    statusCode: 206,
    responseHeaders: [
      { name: "Content-Range", value: "bytes 0-400/3000000" },
      { name: "Content-Type", value: "video/mp4" },
    ],
    url: "https://example.org/1",
  };
  chrome.webRequest.onHeadersReceived.fn(req);
  chrome.runtime.onMessage.fn(
    { scan: [{ url: req.url, height: 720 }] },
    { tab: { id: 2 }, url: "https://example.org" },
  );
  chrome.webRequest.onHeadersReceived.fn({
    ...req,
    url: "https://example.org/a.m3u8",
    tabId: 3,
  });
  await vm.runInContext("chain", env);
  assert.equal(data.tab2.length, 1);
  assert.equal(data.tab2[0].height, 720);
  assert.equal(data.tab2[0].size, 3000000);
  assert.equal(data.tab3[0].ext, "m3u8");
  chrome.webRequest.onBeforeRequest.fn(req);
  await vm.runInContext("chain", env);
  assert.equal(data.tab2.length, 0);
  const origin = "https://www.bilibili.com";
  const make = (id, cdn = "video.bilivideo.com") =>
    "https://" + cdn + "/upgcxcode/41/11/998/" + id + ".m4s?token=test";
  const emit = (id) =>
    chrome.webRequest.onHeadersReceived.fn({
      ...req,
      tabId: 1,
      initiator: origin,
      url: make(id),
    });
  const flush = () => vm.runInContext("chain", env);
  emit("998-1-100050");
  await flush();
  assert.equal(data.tab1[0].video.length, 1);
  assert.equal(data.tab1[0].audio.length, 0);
  emit("998-1-30280");
  emit("998-1-30280");
  emit("999-1-30280");
  await flush();
  assert.equal(data.tab1.length, 2);
  assert.equal(data.tab1[1].audio.length, 1);
  assert.equal(data.tab1[0].video.length, 0);
  const payload = {
    code: 0,
    data: {
      dash: {
        duration: 8,
        video: [
          { baseUrl: make("998-1-100050"), codecs: "avc1.640028", height: 360 },
        ],
        audio: [{ base_url: make("998-1-30280"), codecs: "mp4a.40.2" }],
      },
    },
  };
  vm.runInNewContext(fs.readFileSync("Tide/bili-page.js", "utf8"), {
    URL,
    document: {
      title: "Test",
      baseURI: origin,
      querySelector: () => ({ content: "//example.org/poster.jpg" }),
      scripts: [
        { textContent: "window.__playinfo__=" + JSON.stringify(payload) + ";" },
      ],
    },
    chrome: {
      runtime: {
        sendMessage: async (m) =>
          chrome.runtime.onMessage.fn(m, {
            frameId: 0,
            url: origin,
            tab: { id: 1 },
          }),
      },
    },
  });
  await flush();
  const item = data.tab1[1];
  assert.equal(item.title, "Test");
  assert.equal(item.poster, "https://example.org/poster.jpg");
  assert.equal(item.audio[0].codec, "AAC");
  assert.equal(item.video[0].height, 360);
  assert.equal(item.video.length, 1);
  assert.equal(item.video[0].seen, true);
  assert(!env.biliTrack(make("998-1-30280", "bilivideo.com.invalid")));
  if (process.argv[2])
    fs.writeFileSync(process.argv[2], JSON.stringify(data.tab1));
  chrome.runtime.onMessage.fn(
    { resources: [make("500-1-30280"), make("500-1-100050")] },
    { frameId: 0, url: origin, tab: { id: 7 } },
  );
  await flush();
  assert.equal(data.tab7.length, 1);
  assert.equal(data.tab7[0].audio.length, 1);
  assert.equal(data.tab7[0].video.length, 1);
  console.log("Detection OK");
})();
