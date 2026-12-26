// Keep query strings: two videos may differ only by an id in the query.
function findCurrent(items, focus) {
  if (!focus) return;
  const unique = (xs) => (xs.length === 1 ? xs[0] : undefined);
  const url = focus.url?.split("#")[0];
  if (web(url)) {
    const direct =
      items.find((x) => x.url === focus.url) ||
      unique(items.filter((x) => x.url.split("#")[0] === url));
    if (direct) return direct;
    const track = biliTrack(url);
    if (track)
      return items.find(
        (x) => x.ext === "dash" && x.url.endsWith("#tide-" + track.group),
      );
    return;
  }
  const streams = items.filter(
    (x) =>
      ["dash", "m3u8", "mpd"].includes(x.ext) &&
      x.frames?.includes(focus.frame),
  );
  if (focus.cid)
    return unique(
      streams.filter((x) => x.ext === "dash" && x.cid === focus.cid),
    );
  if (focus.duration) {
    const timed = streams.filter(
      (x) => x.duration && Math.abs(x.duration - focus.duration) <= 1.1,
    );
    if (timed.length) return unique(timed);
  }
  if (
    focus.single &&
    streams.length === 1 &&
    (!focus.duration || !streams[0].duration)
  )
    return streams[0];
}
