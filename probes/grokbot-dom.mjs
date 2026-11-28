// Map Grok Bot DOM: sidebar agent rows, message bubbles, composer state.
const ws = new WebSocket("ws://127.0.0.1:9222/devtools/page/DE67D73D7E03CE341AD67039EA71305B");
let id = 0; const pending = new Map();
const call = (method, params = {}) => new Promise((res, rej) => {
  const i = ++id; pending.set(i, { res, rej });
  ws.send(JSON.stringify({ id: i, method, params }));
});
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id && pending.has(d.id)) { const p = pending.get(d.id); pending.delete(d.id); d.error ? p.rej(new Error(JSON.stringify(d.error))) : p.res(d.result); }
};
ws.onopen = async () => {
  try {
    await call("Runtime.enable");
    const expr = `(() => {
      const out = {};
      out.lists = [...document.querySelectorAll('nav a, aside a, [role="listbox"] [role="option"], nav [role="button"], aside [role="button"]')].slice(0, 25)
        .map(el => ({ tag: el.tagName, txt: el.textContent.trim().slice(0, 50), href: el.getAttribute('href')?.slice(0, 60) ?? null }));
      out.msgCands = {};
      for (const sel of ['[class*="message"]', '[class*="bubble"]', '[class*="transcript"]', 'article', '[data-index]']) {
        const els = document.querySelectorAll(sel);
        if (els.length && els.length < 5000) out.msgCands[sel] = { n: els.length, sample: els[els.length - 1]?.textContent?.trim().slice(0, 60) ?? null, cls: els[els.length - 1]?.className?.toString().slice(0, 70) ?? null };
      }
      const probe = [...document.querySelectorAll('*')].filter(el => el.children.length === 0 && /hello from the CLI/.test(el.textContent || ''));
      out.probe = probe.map(el => {
        const chain = []; let n = el;
        for (let i = 0; i < 6 && n; i++) { chain.push(n.tagName + '.' + (n.className || '').toString().slice(0, 40)); n = n.parentElement; }
        return chain.join(' < ');
      });
      out.youLabels = [...document.querySelectorAll('*')].filter(el => el.children.length === 0 && el.textContent.trim() === 'You').length;
      return JSON.stringify(out, null, 1);
    })()`;
    const { result } = await call("Runtime.evaluate", { returnByValue: true, expression: expr });
    console.log(result.value);
  } catch (e) { console.error("ERR", e.message); }
  ws.close(); process.exit(0);
};
