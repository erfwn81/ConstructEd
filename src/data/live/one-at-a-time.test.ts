import { describe, expect, it } from "vitest";
import { oneAtATime } from "./one-at-a-time.ts";

/** A run that ends when the test says so. */
function slowRun() {
  const waiting: { end: () => void; fail: (error: Error) => void }[] = [];
  let runs = 0;
  let running = 0;
  const run = oneAtATime(async () => {
    runs += 1;
    running += 1;
    expect(running).toBe(1);
    await new Promise<void>((end, fail) => waiting.push({ end, fail })).finally(() => {
      running -= 1;
    });
  });
  const settle = () => new Promise((done) => setTimeout(done));
  return { run, settle, end: () => waiting.shift()!.end(), fail: () => waiting.shift()!.fail(new Error("no")), runs: () => runs };
}

describe("one at a time", () => {
  it("answers ten calls during a run with one more run", async () => {
    const { run, settle, end, runs } = slowRun();
    const first = run();
    await settle();
    const later = Array.from({ length: 10 }, () => run());
    expect(runs()).toBe(1);
    end();
    await first;
    await settle();
    expect(runs(), "what they ask for may have changed since the first run began").toBe(2);
    end();
    await Promise.all(later);
    expect(runs()).toBe(2);
  });

  it("carries on after a failure, which only reaches whoever asked", async () => {
    const { run, settle, end, fail, runs } = slowRun();
    const first = run();
    await settle();
    const second = run();
    fail();
    await expect(first).rejects.toThrow("no");
    await settle();
    end();
    await expect(second).resolves.toBeUndefined();
    expect(runs()).toBe(2);
  });
});
