import { Cdp } from "/opt/Code/github.com/nat-build-with-oracle/maw-grokbot/lib/cdp";
const cdp = await Cdp.connect();
const form = await cdp.ev<string>(`(() => {
  const name = document.querySelector('input[placeholder="Name"]');
  if (!name) return "NO FORM OPEN";
  let scope = name;
  for (let i = 0; i < 8 && scope.parentElement; i++) scope = scope.parentElement;
  const fields = [...scope.querySelectorAll("input, textarea, [contenteditable=true]")].map(e => ({
    tag: e.tagName, ph: e.getAttribute("placeholder"), label: e.getAttribute("aria-label"),
    value: (e.value || e.textContent || "").slice(0, 20)
  }));
  const btns = [...scope.querySelectorAll("button")].map(b => {
    const r = b.getBoundingClientRect();
    return { label: b.getAttribute("aria-label") || b.textContent.trim().slice(0, 30),
             x: Math.round(r.x + r.width/2), y: Math.round(r.y + r.height/2),
             disabled: b.disabled || b.getAttribute("aria-disabled") === "true", w: Math.round(r.width) };
  }).filter(b => b.label && b.w > 0);
  return JSON.stringify({ fields, btns: btns.slice(0, 25) }, null, 1);
})()`);
console.log(form);
cdp.close();
