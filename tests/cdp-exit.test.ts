import { expect, test } from "bun:test";

// Every command lingered 15 s after its last CDP call: the per-call timeout timer was never
// cleared, and an armed timer keeps Bun's event loop alive. A fake CDP page answers each call;
// the client process must exit right after close().
test("a finished CDP call does not keep the process alive", async () => {
  const server = Bun.serve({
    port: 0,
    fetch(req, srv) { return srv.upgrade(req) ? undefined : new Response("no", { status: 400 }); },
    websocket: {
      message(ws, data) {
        const { id } = JSON.parse(String(data));
        ws.send(JSON.stringify({ id, result: { result: { value: 1 } } }));
      },
    },
  });
  try {
    const client = `
      import { Cdp } from ${JSON.stringify(`${import.meta.dir}/../lib/cdp.ts`)};
      const cdp = await Cdp.connect({ id: "p", title: "t", url: "u", ws: "ws://127.0.0.1:${server.port}" });
      await cdp.ev("1");
      cdp.close();`;
    const t0 = Date.now();
    const proc = Bun.spawn(["bun", "-e", client], { stdout: "ignore", stderr: "pipe" });
    const code = await proc.exited;
    expect(code).toBe(0);
    expect(Date.now() - t0).toBeLessThan(5_000);
  } finally {
    server.stop(true);
  }
}, 20_000);
