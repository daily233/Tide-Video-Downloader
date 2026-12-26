const $ = (s) => document.querySelector(s);
function el(tag, text, cls, parent) {
  const n = document.createElement(tag);
  if (text != null) n.textContent = text;
  if (cls) n.className = cls;
  parent?.append(n);
  return n;
}
function btn(parent, name, action, cls) {
  const b = el("button", name, cls, parent);
  b.onclick = async () => {
    try {
      await action(b);
    } catch (e) {
      toast(e.message);
    }
  };
  return b;
}
let timeout;
function toast(t) {
  $("#notice").textContent = t;
  clearTimeout(timeout);
  timeout = setTimeout(() => ($("#notice").textContent = ""), 3400);
}
function theme(s) {
  document.documentElement.dataset.theme = s.theme;
}
settings().then(theme);
chrome.storage.onChanged.addListener((c) => {
  if (c.theme) settings().then(theme);
});
if ($("#options"))
  $("#options").onclick = () => chrome.runtime.openOptionsPage();
