/**
 * One driver at a time for the Grok Bot window.
 *
 * 2026-12-02: two sessions drove the window at once (a broadcast from one, a hand-made round from
 * another); a message reported as sent landed in no conversation, and replies were read from the
 * wrong chat. Every command that clicks or types takes this lock; others wait their turn.
 *
 * The lock is a directory (mkdir is atomic) holding `owner` = "<pid> <command> <started ISO>".
 * A holder whose pid is gone is cleared at once. Override the path with GROKBOT_LOCK.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const lockPath = () => process.env.GROKBOT_LOCK ?? "/tmp/maw-grokbot-window.lock";

function alive(pid: number): boolean {
  try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === "EPERM"; }
}

export function holder(path = lockPath()): { pid: number; what: string } | undefined {
  try {
    const [pid, ...rest] = readFileSync(join(path, "owner"), "utf8").trim().split(" ");
    return { pid: Number(pid), what: rest.join(" ") };
  } catch { return undefined; }
}

/** take the lock (waiting up to waitS), run fn, release. Progress goes to stderr. */
export async function withWindowLock<T>(what: string, fn: () => Promise<T>, waitS = Number(process.env.GROKBOT_LOCK_WAIT ?? 300), path = lockPath()): Promise<T> {
  const t0 = Date.now();
  let told = 0;
  for (;;) {
    try {
      mkdirSync(path);
      writeFileSync(join(path, "owner"), `${process.pid} ${what} ${new Date().toISOString()}`);
      break;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      const h = holder(path);
      if (h && h.pid === process.pid) break; // already ours (re-entry)
      if (!h || !alive(h.pid)) { rmSync(path, { recursive: true, force: true }); continue; } // stale: owner gone
      const s = Math.floor((Date.now() - t0) / 1000);
      if (s >= waitS) throw new Error(`Grok Bot window busy: pid ${h.pid} (${h.what}) — waited ${waitS}s`);
      if (s >= told) { console.error(`waiting for the Grok Bot window: pid ${h.pid} ${h.what}`); told = s + 15; }
      await new Promise(r => setTimeout(r, 500));
    }
  }
  try {
    return await fn();
  } finally {
    const h = holder(path);
    if (h?.pid === process.pid) rmSync(path, { recursive: true, force: true });
  }
}
