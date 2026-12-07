import { describe, expect, test } from "bun:test";
import {
  createRequestOperation,
  parseRetryAfter,
  RequestPolicyError,
  waitForRetry,
  type RequestPolicyRuntime,
  type RequestTimer,
} from "./requestPolicy.ts";

class FakeRuntime implements RequestPolicyRuntime {
  currentTime = 0;
  randomValue = 0;
  private nextTimer = 1;
  private timers = new Map<number, { at: number; callback: () => void }>();

  now = () => this.currentTime;
  random = () => this.randomValue;
  schedule = (callback: () => void, delayMs: number): RequestTimer => {
    const id = this.nextTimer++;
    this.timers.set(id, { at: this.currentTime + Math.max(0, delayMs), callback });
    return id;
  };
  cancel = (timer: RequestTimer) => {
    this.timers.delete(timer as number);
  };

  advance(ms: number): void {
    const target = this.currentTime + ms;
    for (;;) {
      const due = [...this.timers.entries()]
        .filter(([, timer]) => timer.at <= target)
        .sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
      if (!due) break;
      const [id, timer] = due;
      this.timers.delete(id);
      this.currentTime = timer.at;
      timer.callback();
    }
    this.currentTime = target;
  }
}

async function flushMicrotasks(rounds = 6): Promise<void> {
  for (let i = 0; i < rounds; i++) await Promise.resolve();
}

describe("request policy primitives", () => {
  test("parses Retry-After delta seconds and HTTP dates", () => {
    const now = Date.parse("2026-07-17T12:00:00Z");
    expect(parseRetryAfter("2.5", now)).toBe(2500);
    expect(parseRetryAfter("Fri, 17 Jul 2026 12:00:04 GMT", now)).toBe(4000);
    expect(parseRetryAfter("Fri, 17 Jul 2026 11:59:00 GMT", now)).toBe(0);
    expect(parseRetryAfter("not-a-date", now)).toBeUndefined();
  });

  test("honors Retry-After before retrying", async () => {
    const runtime = new FakeRuntime();
    const operation = createRequestOperation({ timeoutMs: 10000, runtime });
    const failure = new RequestPolicyError("rate-limited", "Too many requests", {
      retryAfterMs: 2000,
      provider: "proxy",
    });
    let settled = false;
    const pending = waitForRetry({
      operation,
      failure,
      retryIndex: 0,
      baseBackoffMs: 300,
      maxBackoffMs: 2500,
    }).then((delay) => {
      settled = true;
      return delay;
    });

    runtime.advance(1999);
    await flushMicrotasks();
    expect(settled).toBe(false);
    runtime.advance(1);
    await expect(pending).resolves.toBe(2000);
    operation.dispose();
  });

  test("refuses a Retry-After wait that would overrun the operation deadline", async () => {
    const runtime = new FakeRuntime();
    const operation = createRequestOperation({ timeoutMs: 1000, runtime });
    const failure = new RequestPolicyError("rate-limited", "Too many requests", {
      retryAfterMs: 1000,
    });
    await expect(
      waitForRetry({
        operation,
        failure,
        retryIndex: 0,
        baseBackoffMs: 300,
        maxBackoffMs: 2500,
      }),
    ).rejects.toMatchObject({ kind: "operation-deadline" });
    expect(runtime.currentTime).toBe(0);
    operation.dispose();
  });
});
