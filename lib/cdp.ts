/**
 * CDP transport for the Grok Bot desktop app (Electron).
 *
 * The app honors `--remote-debugging-port` even though its Node fuses are
 * locked down (verified 2026-11-28: RunAsNode/NODE_OPTIONS/--inspect disabled,
 * asar integrity on — the Chromium switch still opens the port). Talk only to
 * loopback; never navigate the page; drive the real UI (compose, click Send).
 *
 * Configure: GROKBOT_CDP_PORT (default 9222), GROKBOT_APP (default
 * /Applications/Grok Bot.app).
 */

export function cdpPort(): number {
  return Number(process.env.GROKBOT_CDP_PORT ?? 9222);
}
export function cdpEndpoint(): string {
  return `http://127.0.0.1:${cdpPort()}`;
}
export function appPath(): string {
  return process.env.GROKBOT_APP ?? "/Applications/Grok Bot.app";
}

export interface PageTarget { id: string; title: string; url: string; ws: string }

interface RawTarget { type?: unknown; title?: unknown; url?: unknown; id?: unknown; webSocketDebuggerUrl?: unknown }

function isRawTarget(v: unknown): v is RawTarget {
  return typeof v === "object" && v !== null;
}

/** The renderer page of the app; throws a friendly error when CDP is closed. */
export async function pageTarget(): Promise<PageTarget> {
  let list: unknown;
  try {
    const res = await fetch(`${cdpEndpoint()}/json/list`);
    list = await res.json();
  } catch {
    throw new Error(
      `Grok Bot CDP not reachable on ${cdpEndpoint()} — run \`maw grokbot launch\`` +
        ` (restarts the app with --remote-debugging-port=${cdpPort()})`,
    );
  }
  if (!Array.isArray(list)) throw new Error("unexpected /json/list payload");
  const page = list.find(
    (t: unknown) =>
      isRawTarget(t) && t.type === "page" &&
      /Grok\s*Bot|app\.asar/i.test(`${String(t.title)} ${String(t.url)}`),
  );
  if (!page) throw new Error(`no Grok Bot page target on ${cdpEndpoint()} (targets: ${list.length})`);
  const { id, title, url, webSocketDebuggerUrl } = page;
  if (typeof id !== "string" || typeof webSocketDebuggerUrl !== "string") {
    throw new Error("page target missing id or websocket url");
  }
  return { id, title: String(title ?? ""), url: String(url ?? ""), ws: webSocketDebuggerUrl };
}

interface EvalResult {
  result?: {
    result?: { value?: unknown };
    data?: unknown;
    exceptionDetails?: { exception?: { description?: unknown }; text?: unknown };
  };
}

function isEvalResult(v: unknown): v is EvalResult {
  return typeof v === "object" && v !== null;
}

export class Cdp {
  private ws: WebSocket;
  private nextId = 0;
  private pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  private closed = false;

  private constructor(ws: WebSocket) {
    this.ws = ws;
    ws.addEventListener("message", (ev) => {
      let msg: unknown;
      try { msg = JSON.parse(String(ev.data)); } catch { return; }
      if (typeof msg !== "object" || msg === null || !("id" in msg) || typeof msg.id !== "number") return;
      const waiter = this.pending.get(msg.id);
      if (!waiter) return;
      this.pending.delete(msg.id);
      const error = "error" in msg ? msg.error : undefined;
      if (error !== undefined) waiter.reject(new Error(JSON.stringify(error)));
      else waiter.resolve(msg);
    });
    ws.addEventListener("close", () => {
      if (!this.closed) for (const { reject } of this.pending.values()) reject(new Error("CDP connection closed"));
      this.pending.clear();
    });
  }

  static async connect(target?: PageTarget): Promise<Cdp> {
    const t = target ?? (await pageTarget());
    const ws = new WebSocket(t.ws);
    const { promise, resolve, reject } = Promise.withResolvers<void>();
    const timer = setTimeout(() => reject(new Error("CDP websocket connect timeout")), 5_000);
    ws.addEventListener("open", () => { clearTimeout(timer); resolve(); }, { once: true });
    ws.addEventListener("error", () => { clearTimeout(timer); reject(new Error("CDP websocket error")); }, { once: true });
    await promise;
    const cdp = new Cdp(ws);
    await cdp.call("Runtime.enable");
    return cdp;
  }

  private call(method: string, params: Record<string, unknown> = {}): Promise<unknown> {
    const { promise, resolve, reject } = Promise.withResolvers<unknown>();
    if (this.closed) throw new Error("CDP closed");
    const id = ++this.nextId;
    this.pending.set(id, { resolve, reject });
    this.ws.send(JSON.stringify({ id, method, params }));
    setTimeout(() => {
      if (this.pending.has(id)) {
        this.pending.delete(id);
        reject(new Error(`CDP call timeout: ${method}`));
      }
    }, 15_000);
    return promise;
  }

  /** Evaluate an expression in the page; returns its JSON value. */
  async ev<T = unknown>(expression: string): Promise<T> {
    const raw = await this.call("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (!isEvalResult(raw) || raw.result === undefined) throw new Error("unexpected Runtime.evaluate envelope");
    if (raw.result.exceptionDetails) {
      const d = raw.result.exceptionDetails;
      const desc = d.exception?.description ?? d.text;
      throw new Error(`page error: ${String(desc).slice(0, 300)}`);
    }
    // generic boundary: CDP returns unknown JSON; the caller's T owns the shape
    const value = raw.result.result?.value as T;
    return value;
  }

  /** Trusted left click at viewport coordinates (Input domain). */
  async clickAt(x: number, y: number): Promise<void> {
    await this.call("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    await this.call("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
    await this.call("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
  }

  /** Trusted right click at viewport coordinates — opens the roster row's context menu. */
  async rightClickAt(x: number, y: number): Promise<void> {
    await this.call("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    await this.call("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "right", clickCount: 1 });
    await this.call("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "right", clickCount: 1 });
  }

  /** Trusted key press (Input domain) — Enter, Escape, … */
  async press(key: "Enter" | "Escape"): Promise<void> {
    const code = key, vk = key === "Enter" ? 13 : 27;
    await this.call("Input.dispatchKeyEvent", { type: "keyDown", key, code, windowsVirtualKeyCode: vk });
    await this.call("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode: vk });
  }

  /** Cmd+A in the focused field (the editing command, so it works in inputs and editors). */
  async selectAll(): Promise<void> {
    await this.call("Input.dispatchKeyEvent", { type: "keyDown", key: "a", code: "KeyA", modifiers: 4, windowsVirtualKeyCode: 65, commands: ["selectAll"] });
    await this.call("Input.dispatchKeyEvent", { type: "keyUp", key: "a", code: "KeyA", modifiers: 4, windowsVirtualKeyCode: 65 });
  }

  /** Type text into the focused field as trusted input. */
  async insertText(text: string): Promise<void> {
    await this.call("Input.insertText", { text });
  }

  /**
   * Put files into an <input type=file> found by a page expression, without any OS dialog
   * (DOM.setFileInputFiles fires the input's change event like a real pick).
   */
  async setFileInput(elementExpr: string, files: string[]): Promise<boolean> {
    const raw = await this.call("Runtime.evaluate", { expression: elementExpr, returnByValue: false });
    const objectId = isEvalResult(raw) ? (raw.result?.result as { objectId?: string } | undefined)?.objectId : undefined;
    if (!objectId) return false;
    await this.call("DOM.setFileInputFiles", { files, objectId });
    return true;
  }

  /** Drop local files onto the page at (x, y), like dragging them from Finder (no OS dialog). */
  async dropFiles(x: number, y: number, files: string[]): Promise<void> {
    const data = { items: [], files, dragOperationsMask: 1 };
    for (const type of ["dragEnter", "dragOver", "drop"] as const) await this.call("Input.dispatchDragEvent", { type, x, y, data });
  }

  /** PNG screenshot of the current viewport, base64-encoded. */
  async shot(): Promise<string> {
    const raw = await this.call("Page.captureScreenshot", { format: "png" });
    if (!isEvalResult(raw) || raw.result === undefined) throw new Error("unexpected screenshot envelope");
    const data = raw.result.data;
    if (typeof data !== "string") throw new Error("screenshot missing base64 data");
    return data;
  }

  close() {
    this.closed = true;
    try { this.ws.close(); } catch { /* already closed */ }
  }
}

/** app running? port flag present? (best effort, for `status`/`launch`) */
export async function appProcess(): Promise<{ running: boolean; withCdpPort: boolean; pid?: number }> {
  try {
    const out = Bun.spawnSync(["pgrep", "-f", `${appPath()}/Contents/MacOS/`], { stdout: "pipe" });
    const pids = out.stdout.toString().split("\n").filter(Boolean).map(Number);
    if (!pids.length) return { running: false, withCdpPort: false };
    const ps = Bun.spawnSync(["ps", "-o", "command=", "-p", String(pids[0])], { stdout: "pipe" });
    const cmd = ps.stdout.toString();
    return { running: true, withCdpPort: cmd.includes(`--remote-debugging-port=${cdpPort()}`), pid: pids[0] };
  } catch {
    return { running: false, withCdpPort: false };
  }
}
