/** maw grokbot status — is the app up, is CDP open, who is the active agent. */
import { Cdp, appProcess, cdpEndpoint, pageTarget } from "../lib/cdp";
import { activeAgentExpr, draftExpr } from "../lib/dom";
import type { CommandMeta } from "../lib/command-types";

export const meta: CommandMeta = {
  name: "status",
  help: "status                       app, CDP port, active agent, composer draft",
};

export async function run(log: (s: string) => void, _args: string[]) {
  const proc = await appProcess();
  log(`app:      ${proc.running ? `running (pid ${proc.pid})` : "not running"}`);
  log(`cdp flag: ${proc.withCdpPort ? `--remote-debugging-port on ${cdpEndpoint()}` : proc.running ? "missing — relaunch with `maw grokbot launch --restart`" : "n/a"}`);

  let browser = "closed";
  let title = "";
  try {
    const t = await pageTarget();
    title = t.title;
    const res = await fetch(`${cdpEndpoint()}/json/version`);
    const v = await res.json();
    browser = typeof v === "object" && v !== null && "Browser" in v ? String(v.Browser) : "unknown";
  } catch { /* closed stays */ }
  log(`cdp:      ${browser}${title ? ` — page "${title}"` : ""}`);

  if (browser === "closed") return;
  const cdp = await Cdp.connect();
  try {
    const agent = await cdp.ev<string | null>(activeAgentExpr);
    const draft = await cdp.ev<string | null>(draftExpr);
    log(`agent:    ${agent ?? "?"}`);
    log(`draft:    ${draft === null ? "no composer" : draft ? `“${draft.slice(0, 60)}”` : "clean"}`);
  } finally {
    cdp.close();
  }
}
