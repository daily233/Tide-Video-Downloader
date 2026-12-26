// Bilibili VOD uses one URL per track and multiple byte ranges per URL.
const biliDomains = ["bilivideo.com", "bilivideo.cn", "bilibili.com"];
function biliTrack(raw, mime = "", kind) {
  if (typeof raw !== "string" || raw.length > 8192) return;
  let u;
  try {
    u = new URL(raw);
  } catch {
    return;
  }
  if (
    u.protocol !== "https:" ||
    u.username ||
    u.password ||
    !biliDomains.some((d) => u.hostname === d || u.hostname.endsWith("." + d))
  )
    return;
  const file = u.pathname.split("/").pop();
  const match = /^(\d+)(?:_[a-z0-9]+)?-(\d+)-(\d+)(?:-[\w-]+)?\.m4s$/i.exec(
    file,
  );
  if (!match) return;
  const [, cid, part, code] = match;
  const audio = /^(302\d+|328\d+)$/.test(code) || /^audio\//i.test(mime);
  return {
    group: cid + "-" + part,
    id: file,
    kind: kind || (audio ? "audio" : "video"),
    url: u.href,
  };
}
function biliPage(url) {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && /(^|\.)bilibili\.com$/i.test(u.hostname);
  } catch {
    return false;
  }
}
function biliInfo(data, title) {
  const dash = data?.dash;
  if (!dash || data.is_drm || data.drm_tech_type > 0) return [];
  const tracks = [];
  for (const kind of ["video", "audio"]) {
    if (!Array.isArray(dash[kind])) continue;
    for (const v of dash[kind].slice(0, 40)) {
      if (!v || v.drm || v.contentProtection) continue;
      const backups = v.backupUrl || v.backup_url;
      const options = [
        v.baseUrl || v.base_url,
        ...(Array.isArray(backups) ? backups.slice(0, 3) : []),
      ];
      const valid = options
        .map((url) => biliTrack(url, "", kind))
        .filter(Boolean);
      const t = valid[0];
      if (!t) continue;
      const codec = String(v.codecs || "")
        .split(".")[0]
        .toLowerCase();
      const label =
        { avc1: "H.264", av01: "AV1", hev1: "HEVC", hvc1: "HEVC", mp4a: "AAC" }[
          codec
        ] || codec.slice(0, 12);
      tracks.push({
        ...t,
        backup: valid
          .slice(1)
          .filter((b) => b.id === t.id)
          .map((b) => b.url)
          .slice(0, 1),
        height: Number(v.height) || 0,
        codec: label,
        rate: Number(v.bandwidth) || 0,
        duration: Number(dash.duration) || 0,
        title: title.slice(0, 160),
      });
    }
  }
  return tracks;
}
function mergeBili(data, tracks, frame = 0, poster) {
  let changed = false;
  for (const track of tracks) {
    const url = "https://www.bilibili.com/#tide-" + track.group;
    let row = data.find((x) => x.url === url);
    if (!row) {
      row = {
        url,
        ext: "dash",
        video: [],
        audio: [],
        cid: track.group.split("-")[0],
      };
      data.unshift(row);
    }
    if (!row.frames?.includes(frame)) {
      row.frames = [...(row.frames || []), frame];
      changed = true;
    }
    if (!row.poster && web(poster) && poster.length <= 4096) {
      row.poster = poster;
      changed = true;
    }
    if (track.title && (!track.cached || !row.title)) {
      row.title = track.title;
      changed = true;
    }
    if (track.duration) row.duration = track.duration;
    const list = row[track.kind];
    const old = list.find((x) => x.id === track.id);
    const { title, duration, group, kind, ...fields } = track;
    if (old) {
      const before = JSON.stringify(old);
      if ((old.seen && !track.seen) || track.cached) delete fields.url;
      Object.assign(old, fields);
      if (JSON.stringify(old) !== before) changed = true;
    } else {
      list.push(fields);
      changed = true;
    }
  }
  data.splice(100);
  return changed;
}
