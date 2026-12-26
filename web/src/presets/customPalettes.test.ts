import { afterEach, expect, test } from "bun:test";
import { loadCustomPalettes, updateCustomPalette } from "./customPalettes.ts";

const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
const entry = {
  name: "Dawn",
  palette: { background: "#000000", foreground: "#ffffff", accent: "#5588aa" },
};

afterEach(() => {
  if (original) Object.defineProperty(globalThis, "localStorage", original);
  else Reflect.deleteProperty(globalThis, "localStorage");
});

test("a save recovers an unreadable palette library", () => {
  for (let raw of ["{", "null", "[]"]) {
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: {
        getItem: () => raw,
        setItem: (_key: string, value: string) => { raw = value; },
      },
    });
    updateCustomPalette("custom-dawn", entry);
    expect(loadCustomPalettes()["custom-dawn"]?.name).toBe("Dawn");
  }
});

test("a refused read must not overwrite the library", () => {
  let wrote = false;
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: () => { throw new DOMException("Blocked", "SecurityError"); },
      setItem: () => { wrote = true; },
    },
  });
  expect(updateCustomPalette("custom-dawn", entry)).toBeNull();
  expect(wrote).toBe(false);
});
