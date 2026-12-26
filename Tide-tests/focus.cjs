const assert = require("node:assert/strict"),
  vm = require("node:vm"),
  fs = require("node:fs");
const env = vm.createContext({ URL, chrome: { storage: {} } });
for (const name of ["common", "bili", "focus"])
  vm.runInContext(fs.readFileSync("Tide/" + name + ".js", "utf8"), env);
const direct = ["a", "b"].map((id) => ({
  url: "https://media.test/watch?id=" + id,
  ext: "mp4",
}));
const match = env.findCurrent;
assert.equal(match(direct, { url: direct[1].url + "#t=2" }), direct[1]);
assert.equal(
  match(direct, { url: "https://media.test/watch?id=c" }),
  undefined,
);
assert.equal(match(direct, null), undefined);
const tracks = [];
for (const cid of ["123", "456"]) {
  const t = env.biliTrack("https://test.bilivideo.com/" + cid + "-1-30280.m4s");
  env.mergeBili(tracks, [{ ...t, duration: cid === "123" ? 10 : 20 }], 5);
}
const blob = {
  frame: 5,
  url: "blob:https://www.bilibili.com/test",
  single: true,
};
assert.equal(match(tracks, { ...blob, cid: "123" }).cid, "123");
assert.equal(match(tracks, { ...blob, duration: 20.4 }).cid, "456");
assert.equal(match(tracks, { ...blob, cid: "999" }), undefined);
assert.equal(match(tracks, blob), undefined);
assert.equal(match(tracks, { ...blob, frame: 0, duration: 20 }), undefined);
const hls = { ext: "m3u8", frames: [5], url: "https://example.org/index.m3u8" };
assert.equal(match([...direct, hls], blob), hls);
assert.equal(match([hls], { ...blob, single: false }), undefined);
console.log("Focus matching OK");
