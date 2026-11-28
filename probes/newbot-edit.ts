import { Cdp } from "/opt/Code/github.com/nat-build-with-oracle/maw-grokbot/lib/cdp";
const cdp = await Cdp.connect();
const esc = async () => {
  for (const type of ["keyDown", "keyUp"] as const) {
    await cdp.call("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 });
  }
};
// reopen details panel
const xy = await cdp.ev<{ x?: number; y?: number }>(`(() => {
  const b = [...document.querySelectorAll("button")].find(x => x.getAttribute("aria-label") === "View conversation details");
  if (!b) return {};
  const r = b.getBoundingClientRect();
  return { x: Math.round(r.x + r.width/2), y: Math.round(r.y + r.height/2) };
})()`);
await cdp.clickAt(xy.x!, xy.y!);
await new Promise(r => setTimeout(r, 1200));
// click Edit Bot avatar
const ea = await cdp.ev<{ x?: number; y?: number }>(`(() => {
  const b = [...document.querySelectorAll("button")].find(x => x.getAttribute("aria-label") === "Edit Bot avatar");
  if (!b) return {};
  const r = b.getBoundingClientRect();
  return { x: Math.round(r.x + r.width/2), y: Math.round(r.y + r.height/2) };
})()`);
if (typeof ea.x === "number") {
  await cdp.clickAt(ea.x!, ea.y!);
  await new Promise(r => setTimeout(r, 1000));
  const dump = await cdp.ev<string>(`(() => {
    const fields = [...document.querySelectorAll("input, textarea, [contenteditable=true]")].filter(e => e.getBoundingClientRect().width > 5 && e.getBoundingClientRect().height > 12)
      .map(e => { const r = e.getBoundingClientRect();
        return { tag: e.tagName, ph: e.getAttribute("placeholder"), label: e.getAttribute("aria-label"), at: [Math.round(r.x), Math.round(r.y)] }; });
    return JSON.stringify(fields);
  })()`);
  console.log("after Edit Bot avatar, fields:", dump);
  await esc(); await new Promise(r => setTimeout(r, 400)); await esc();
} else console.log("no Edit Bot avatar button");
// right-click a roster row
const row = await cdp.ev<{ x?: number; y?: number }>(`(() => {
  const b = document.querySelector(".sand-agents-list__list [data-agent-id]");
  if (!b) return {};
  const r = b.getBoundingClientRect();
  return { x: Math.round(r.x + r.width/2), y: Math.round(r.y + r.height/2) };
})()`);
await cdp.call("Input.dispatchMouseEvent", { type: "mousePressed", x: row.x, y: row.y, button: "right", clickCount: 1 });
await cdp.call("Input.dispatchMouseEvent", { type: "mouseReleased", x: row.x, y: row.y, button: "right", clickCount: 1 });
await new Promise(r => setTimeout(r, 800));
const menu = await cdp.ev<string>(`(() => {
  const items = [...document.querySelectorAll('[role="menuitem"], [role="menu"] *')].filter(e => e.children.length === 0)
    .map(e => e.textContent.trim()).filter(Boolean);
  return items.length ? JSON.stringify([...new Set(items)]) : "no menu";
})()`);
console.log("roster context menu:", menu);
await esc();
cdp.close();
