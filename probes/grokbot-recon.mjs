// Recon the Grok Bot renderer over CDP: find the chat composer + send button.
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
    const { result } = await call("Runtime.evaluate", {
      returnByValue: true,
      expression: `(() => {
        const tas = [...document.querySelectorAll('textarea')].map(t => ({
          tag: 'textarea', cls: t.className.slice(0,80), placeholder: t.placeholder?.slice(0,80),
          visible: !!(t.offsetWidth || t.offsetHeight), disabled: t.disabled, value: t.value.slice(0,40)
        }));
        const ces = [...document.querySelectorAll('[contenteditable="true"]')].map(t => ({
          tag: t.tagName, cls: (t.className||'').toString().slice(0,80),
          role: t.getAttribute('role'), visible: !!(t.offsetWidth || t.offsetHeight),
          text: (t.textContent||'').slice(0,40)
        }));
        const btns = [...document.querySelectorAll('button,[role="button"]')]
          .filter(b => (b.getAttribute('aria-label')||'').toLowerCase().match(/send|submit/))
          .map(b => ({ cls: b.className.toString().slice(0,60), label: b.getAttribute('aria-label'),
                       disabled: b.disabled || b.getAttribute('aria-disabled') === 'true', visible: !!(b.offsetWidth||b.offsetHeight) }));
        const title = document.querySelector('h1,h2,[class*="title"],[class*="agentName"]');
        return JSON.stringify({ tas, ces, btns, heading: title?.textContent?.slice(0,60) ?? null }, null, 1);
      })()`
    });
    console.log(result.value);
    const shot = await call("Page.captureScreenshot", { format: "png" });
    (await import("node:fs")).writeFileSync("/tmp/grokbot-before.png", Buffer.from(shot.data, "base64"));
    console.log("screenshot: /tmp/grokbot-before.png");
  } catch (e) { console.error("ERR", e.message); }
  ws.close();
};
