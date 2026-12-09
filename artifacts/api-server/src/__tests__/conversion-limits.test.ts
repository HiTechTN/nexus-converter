import { describe, it, expect, afterEach } from "vitest";
import {
  ConversionTimeoutError,
  getRunningConversionCount,
  getWaitingConversionCount,
  readConversionLimits,
  runConversionLimited,
  type ConversionLimits,
} from "../services/conversion-limits.js";

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

afterEach(async () => {
  // Let the counters settle so tests stay independent.
  await sleep(0);
});

describe("readConversionLimits", () => {
  it("uses the defaults when nothing is set", () => {
    expect(readConversionLimits({})).toEqual({
      timeoutSeconds: 600,
      maxConcurrent: 2,
    });
  });

  it("reads positive values from the environment", () => {
    expect(
      readConversionLimits({
        CONVERSION_TIMEOUT_SECONDS: "30",
        MAX_CONCURRENT_CONVERSIONS: "5",
      })
    ).toEqual({ timeoutSeconds: 30, maxConcurrent: 5 });
  });

  it("falls back on bad values", () => {
    expect(
      readConversionLimits({
        CONVERSION_TIMEOUT_SECONDS: "0",
        MAX_CONCURRENT_CONVERSIONS: "-3",
      })
    ).toEqual({ timeoutSeconds: 600, maxConcurrent: 2 });
    expect(
      readConversionLimits({
        CONVERSION_TIMEOUT_SECONDS: "abc",
        MAX_CONCURRENT_CONVERSIONS: "1.5",
      }).timeoutSeconds
    ).toBe(600);
  });
});

describe("runConversionLimited", () => {
  it("runs at most the allowed number at the same time, in order", async () => {
    const limits: ConversionLimits = { timeoutSeconds: 10, maxConcurrent: 2 };
    const started: string[] = [];
    let active = 0;
    let peak = 0;

    const make = (name: string) =>
      runConversionLimited(async () => {
        started.push(name);
        active += 1;
        peak = Math.max(peak, active);
        await sleep(60);
        active -= 1;
        return name;
      }, limits);

    const results = await Promise.all([
      make("a"),
      make("b"),
      make("c"),
      make("d"),
    ]);

    expect(results).toEqual(["a", "b", "c", "d"]);
    expect(started).toEqual(["a", "b", "c", "d"]);
    expect(peak).toBe(2);
    expect(getRunningConversionCount()).toBe(0);
    expect(getWaitingConversionCount()).toBe(0);
  });

  it("waits in line while the slots are full", async () => {
    const limits: ConversionLimits = { timeoutSeconds: 10, maxConcurrent: 1 };
    const first = runConversionLimited(async () => {
      await sleep(80);
      return "first";
    }, limits);
    const second = runConversionLimited(async () => "second", limits);

    await sleep(20);
    expect(getRunningConversionCount()).toBe(1);
    expect(getWaitingConversionCount()).toBe(1);

    await expect(first).resolves.toBe("first");
    await expect(second).resolves.toBe("second");
    expect(getRunningConversionCount()).toBe(0);
  });

  it("stops a task that ignores the signal, and frees the slot", async () => {
    const limits: ConversionLimits = { timeoutSeconds: 1, maxConcurrent: 1 };

    await expect(
      runConversionLimited(async () => {
        await sleep(5000);
        return "never";
      }, limits)
    ).rejects.toBeInstanceOf(ConversionTimeoutError);

    expect(getRunningConversionCount()).toBe(0);

    // The freed slot serves the next task right away.
    await expect(
      runConversionLimited(async () => "next", limits)
    ).resolves.toBe("next");
  }, 10000);

  it("fires the signal on timeout so the task can stop its process", async () => {
    const limits: ConversionLimits = { timeoutSeconds: 1, maxConcurrent: 1 };
    let aborted = false;

    await expect(
      runConversionLimited(async (signal) => {
        await new Promise<void>((resolve) => {
          signal.addEventListener(
            "abort",
            () => {
              aborted = true;
              resolve();
            },
            { once: true }
          );
        });
        return "stopped";
      }, limits)
    ).rejects.toBeInstanceOf(ConversionTimeoutError);

    expect(aborted).toBe(true);
    expect(getRunningConversionCount()).toBe(0);
  }, 10000);

  it("passes task errors through and frees the slot", async () => {
    const limits: ConversionLimits = { timeoutSeconds: 10, maxConcurrent: 1 };

    await expect(
      runConversionLimited(async () => {
        throw new Error("boom");
      }, limits)
    ).rejects.toThrow("boom");

    expect(getRunningConversionCount()).toBe(0);
  });
});
