import { Cdp } from "/opt/Code/github.com/nat-build-with-oracle/maw-grokbot/lib/cdp";
const cdp = await Cdp.connect();
const dump = await cdp.ev<string>(`(() => {
  const tas = [...document.querySelectorAll("textarea")].map(e => {
    const r = e.getBoundingClientRect();
    return { ph: e.getAttribute("placeholder"), label: e.getAttribute("aria-label"), x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width) };
  });
  const acts = [...document.querySelectorAll("button")].filter(b => {
    const t = (b.getAttribute("aria-label") || b.textContent || "").trim();
    const r = b.getBoundingClientRect();
    return r.width > 0 && r.x > 280 && (/create|save|continue|next|add bot|make/i.test(t) || t.length < 25);
  }).map(b => {
    const r = b.getBoundingClientRect();
    return { t: (b.getAttribute("aria-label") || b.textContent || "").trim().slice(0, 30), x: Math.round(r.x + r.width/2), y: Math.round(r.y + r.height/2), d: b.disabled };
  }).slice(0, 20);
  return JSON.stringify({ tas, acts }, null, 1);
})()`);
console.log(dump);
cdp.close();
