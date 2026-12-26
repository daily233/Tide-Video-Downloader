const local = chrome.storage.local,
  session = chrome.storage.session;
const defaults = {
  theme: "auto",
  min: 1,
  jobs: 3,
  parallel: 6,
  retries: 3,
  quality: 0,
  float: true,
  notify: true,
  days: 30,
  folder: "",
};
const settings = () => local.get(defaults);
const web = (url) => /^https?:\/\//i.test(url);
const formats = [
  "mp4",
  "webm",
  "mov",
  "avi",
  "flv",
  "m3u8",
  "mpd",
  "ts",
  "m4v",
  "mkv",
];
function format(url, mime = "") {
  if (!web(url)) return;
  const path = new URL(url).pathname.toLowerCase();
  if (/\.(m4s|cmfv|cmfa|aac|vtt|key|mp3)$/.test(path)) return;
  if (/mpegurl/i.test(mime)) return "m3u8";
  if (/dash\+xml/i.test(mime)) return "mpd";
  const ext = path.split(".").pop();
  if (formats.includes(ext)) return ext;
  return {
    "video/mp4": "mp4",
    "video/webm": "webm",
    "video/quicktime": "mov",
    "video/x-flv": "flv",
    "video/x-msvideo": "avi",
    "video/mp2t": "ts",
    "video/x-matroska": "mkv",
  }[mime.split(";")[0].trim().toLowerCase()];
}
function visible(item, s) {
  return (
    ["m3u8", "mpd"].includes(item.ext) ||
    !item.size ||
    item.size >= s.min * 1048576
  );
}
function bytes(n) {
  return n >= 1073741824
    ? (n / 1073741824).toFixed(2) + " GB"
    : n >= 1048576
      ? (n / 1048576).toFixed(1) + " MB"
      : Math.ceil(n / 1024) + " KB";
}
function duration(n) {
  return [Math.floor(n / 3600), Math.floor(n / 60) % 60, Math.floor(n) % 60]
    .slice(n >= 3600 ? 0 : 1)
    .map((v) => String(v).padStart(2, "0"))
    .join(":");
}
function clean(name) {
  return (
    name
      .replace(/[\\/:*?"<>|\x00-\x1f\u202a-\u202e]/g, "_")
      .replace(/^\.+|[. ]+$/g, "")
      .slice(0, 65) || "视频"
  );
}
