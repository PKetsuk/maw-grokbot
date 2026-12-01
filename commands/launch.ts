/** maw grokbot launch — (re)start the app with the CDP port open. */
import { spawn } from "node:child_process";
import { Cdp, appBinary, appPath, appProcess, cdpEndpoint, cdpPort, pageTarget } from "../lib/cdp";
import type { CommandMeta } from "../lib/command-types";

export const meta: CommandMeta = {
  name: "launch",
  help: "launch [--restart]           start the app with --remote-debugging-port (quit first with --restart)",
};

async function cdpUp(): Promise<boolean> {
  try { await pageTarget(); return true; } catch { return false; }
}
async function waitCdp(seconds: number, log: (s: string) => void): Promise<boolean> {
  for (let i = 0; i < seconds * 2; i++) {
    if (await cdpUp()) return true;
    await new Promise(r => setTimeout(r, 500));
  }
  return false;
}

export async function run(log: (s: string) => void, args: string[]) {
  const restart = args.includes("--restart");

  if (!restart && await cdpUp()) {
    log(`✓ CDP already open on ${cdpEndpoint()}`);
    return;
  }

  const proc = await appProcess();
  if (proc.running && !restart) {
    throw new Error(
      `app is running (pid ${proc.pid}) without the CDP port — use \`maw grokbot launch --restart\` to quit and relaunch it`,
    );
  }

  if (restart && proc.running) {
    log(`quitting Grok Bot (pid ${proc.pid})…`);
    // macOS: ask the app to quit politely; Linux has no osascript — SIGTERM makes Electron quit normally
    if (process.platform === "darwin") spawn("osascript", ["-e", 'quit app "Grok Bot"'], { stdio: "ignore" });
    else if (proc.pid) process.kill(proc.pid, "SIGTERM");
    for (let i = 0; i < 20; i++) {
      const p = await appProcess();
      if (!p.running) break;
      await new Promise(r => setTimeout(r, 500));
    }
  }

  log(`starting ${appPath()} with --remote-debugging-port=${cdpPort()}…`);
  const child = spawn(appBinary(), [`--remote-debugging-port=${cdpPort()}`], {
    detached: true,
    stdio: "ignore",
  });
  child.unref();

  if (await waitCdp(25, log)) {
    // CDP opens before the UI renders: the first `agents` right after a relaunch saw no rows
    // (2026-12-01, update to 1.4.0). Wait for the composer before reporting ready.
    const cdp = await Cdp.connect();
    let ready = false;
    for (let i = 0; i < 60 && !ready; i++) {
      ready = await cdp.ev<boolean>(`!!document.querySelector(".ProseMirror.sand-prompt-field")`).catch(() => false);
      if (!ready) await new Promise(r => setTimeout(r, 500));
    }
    cdp.close();
    log(ready ? `✓ CDP open on ${cdpEndpoint()}, app ready` : `✓ CDP open on ${cdpEndpoint()} (UI still loading after 30 s)`);
  } else {
    throw new Error("app started but CDP did not open — is another instance holding the singleton lock?");
  }
}
