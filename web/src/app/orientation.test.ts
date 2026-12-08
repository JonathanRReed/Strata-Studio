import { describe, expect, test } from "bun:test";
import {
  readOrientationDismissed,
  writeOrientationDismissed,
} from "./orientation.ts";

describe("first-session orientation persistence", () => {
  test("degrades safely when storage access is unavailable", () => {
    const storage = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    };

    expect(readOrientationDismissed(storage)).toBe(false);
    expect(() => writeOrientationDismissed(storage)).not.toThrow();
  });
});
