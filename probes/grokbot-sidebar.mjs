// Probe sidebar DOM ancestors of agent buttons.
const ws = new WebSocket("ws://127.0.0.1:9222/devtools/page/DE67D73D7E03CE341AD67039EA71305B");
let id = 0; const p = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && p.has(d.id)) { p.get(d.id)(d); p.delete(d.id); } };
const call = (method, params) => new Promise((res) => { const i = ++id; p.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
ws.onopen = async () => {
  await call("Runtime.enable", {});
  const expr = `(() => {
    const out = { aside: document.querySelectorAll("aside").length, nav: document.querySelectorAll("nav").length };
    const btns = [...document.querySelectorAll("button")].filter(b => b.textContent.trim().endsWith("Bot") && b.textContent.trim().length < 60);
    out.agentButtons = btns.length;
    out.first = btns[0] ? (() => { const chain = []; let n = btns[0];
      for (let i = 0; i < 9 && n; i++) { chain.push(n.tagName + (n.getAttribute("role") ? "[role=" + n.getAttribute("role") + "]" : "") + (n.getAttribute("aria-current") ? "[cur]" : "")); n = n.parentElement; }
      return chain.join(" < "); })() : null;
    out.roles = [...document.querySelectorAll('[role]')].map(e => e.getAttribute("role")).reduce((a, r) => { a[r] = (a[r] || 0) + 1; return a; }, {});
    return JSON.stringify(out);
  })()`;
  const r = await call("Runtime.evaluate", { expression: expr, returnByValue: true });
  console.log(r.result.result.value);
  ws.close(); process.exit(0);
};
