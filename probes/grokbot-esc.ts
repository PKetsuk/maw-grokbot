import { Cdp } from "/opt/Code/github.com/nat-build-with-oracle/maw-grokbot/lib/cdp";
import { activeAgentExpr } from "/opt/Code/github.com/nat-build-with-oracle/maw-grokbot/lib/dom";
const cdp = await Cdp.connect();
const esc = async () => {
  await cdp.call("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 });
  await cdp.call("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 });
};
for (let i = 0; i < 3; i++) { await esc(); await new Promise(r => setTimeout(r, 600)); }
const state = await cdp.ev<string>(`(() => {
  const stray = {
    newBotDialog: !!document.querySelector('[role="dialog"] input[placeholder="Name your Bot"], [role="dialog"] input[placeholder="Name"]'),
    rightPanelInputs: [...document.querySelectorAll("input, textarea")].filter(e => e.getBoundingClientRect().x > 800 && e.getBoundingClientRect().width > 5).length,
  };
  return JSON.stringify(stray);
})()`);
console.log("state:", state, "active:", await cdp.ev(activeAgentExpr));
cdp.close();
