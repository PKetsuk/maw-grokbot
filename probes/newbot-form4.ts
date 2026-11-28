import { Cdp } from "/opt/Code/github.com/nat-build-with-oracle/maw-grokbot/lib/cdp";
const cdp = await Cdp.connect();
const dump = await cdp.ev<string>(`(() => {
  const name = document.querySelector('input[placeholder="Name"]');
  const nr = name ? name.getBoundingClientRect() : null;
  const btns = [...document.querySelectorAll("button")].filter(b => {
    const r = b.getBoundingClientRect();
    if (r.width === 0) return false;
    if (b.closest("[data-agent-id]")) return false;      // roster rows
    const t = (b.getAttribute("aria-label") || b.textContent || "").trim();
    if (!t) return false;
    // keep the left drawer (x < 300) and anything action-like
    return r.x < 300 || /create|save|continue|next|cancel|close|make|add/i.test(t);
  }).map(b => {
    const r = b.getBoundingClientRect();
    return { t: (b.getAttribute("aria-label") || b.textContent || "").trim().slice(0, 35), x: Math.round(r.x + r.width/2), y: Math.round(r.y + r.height/2), d: b.disabled };
  });
  return JSON.stringify({ nameAt: nr ? [Math.round(nr.x), Math.round(nr.y)] : null, btns: btns.slice(0, 25) }, null, 1);
})()`);
console.log(dump);
cdp.close();
