import { Cdp } from "/opt/Code/github.com/nat-build-with-oracle/maw-grokbot/lib/cdp";
const cdp = await Cdp.connect();
// read-only recon of the New Bot entry point: where is it, what does it look like
const entry = await cdp.ev<unknown>(`(() => {
  const btns = [...document.querySelectorAll("button")].filter(b => /new bot/i.test(b.getAttribute("aria-label") || ""));
  return btns.slice(0, 3).map(b => {
    const r = b.getBoundingClientRect();
    return { label: b.getAttribute("aria-label"), x: Math.round(r.x + r.width/2), y: Math.round(r.y + r.height/2), visible: r.width > 0 };
  });
})()`);
console.log("entries:", JSON.stringify(entry));
cdp.close();
