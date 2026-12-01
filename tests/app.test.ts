import { describe, expect, test } from "bun:test";
import { appBinary, appPath, findMainProcess } from "../lib/cdp";

describe("app location per platform", () => {
  test("macOS bundle", () => {
    delete process.env.GROKBOT_APP;
    expect(appPath("darwin")).toBe("/Applications/Grok Bot.app");
    expect(appBinary("darwin")).toBe("/Applications/Grok Bot.app/Contents/MacOS/Grok Bot");
  });
  test("Linux package dir", () => {
    delete process.env.GROKBOT_APP;
    expect(appPath("linux")).toBe("/opt/Grok Bot");
    expect(appBinary("linux")).toBe("/opt/Grok Bot/grok-bot");
  });
  test("GROKBOT_APP overrides both", () => {
    process.env.GROKBOT_APP = "/somewhere/Grok Bot";
    try {
      expect(appBinary("linux")).toBe("/somewhere/Grok Bot/grok-bot");
      expect(appBinary("darwin")).toBe("/somewhere/Grok Bot/Contents/MacOS/Grok Bot");
    } finally {
      delete process.env.GROKBOT_APP;
    }
  });
});

describe("findMainProcess", () => {
  const bin = "/opt/Grok Bot/grok-bot";
  // helpers come first in pid order here on purpose: they must still be skipped
  const ps = [
    "  100 /opt/Grok Bot/grok-bot --type=zygote --no-zygote-sandbox",
    "  101 /opt/Grok Bot/grok-bot --type=gpu-process --ozone-platform=x11",
    "  200 /opt/Grok Bot/grok-bot --remote-debugging-port=9223",
    "  300 /opt/Grok Bot/grok-bot --type=renderer",
    "  400 /usr/bin/grep /opt/Grok Bot/grok-bot",
    "  500 /opt/Grok Bot/grok-bot-helper --other",
  ].join("\n");

  test("picks the main process, not Electron helpers", () => {
    expect(findMainProcess(ps, bin)).toEqual({ pid: 200, cmd: "/opt/Grok Bot/grok-bot --remote-debugging-port=9223" });
  });
  test("main process without flags", () => {
    expect(findMainProcess("  7 /opt/Grok Bot/grok-bot\n", bin)).toEqual({ pid: 7, cmd: "/opt/Grok Bot/grok-bot" });
  });
  test("only helpers / unrelated lines → not running", () => {
    expect(findMainProcess(ps.split("\n").filter((l) => !l.includes(" 200 ")).join("\n"), bin)).toBeUndefined();
    expect(findMainProcess("", bin)).toBeUndefined();
  });
  test("macOS path with spaces", () => {
    const mac = "/Applications/Grok Bot.app/Contents/MacOS/Grok Bot";
    expect(findMainProcess(`  42 ${mac} --remote-debugging-port=9222\n`, mac)?.pid).toBe(42);
  });
});
