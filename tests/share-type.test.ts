import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEVICE_DATA_KEY } from "@/lib/device-data";
import { friendType, rememberFriendType, SHELF_STEPS, sharedShelf, typePath, typeShareUrl } from "@/lib/share-type";
import { clearSessionFallback, sessionSet } from "@/lib/session-store";
import { axesOf, TEXTURE_KEYS } from "@/lib/texture-type";

describe("a shared type link", () => {
  it("carries the language, the type and where the visit came from, and nothing else", () => {
    expect(typePath("ja", "dew")).toBe("/t/ja/dew");
    const url = new URL(typeShareUrl("ko", "balm", "https://example.test"));
    expect(url.pathname).toBe("/t/ko/balm");
    expect([...url.searchParams]).toEqual([["via", "friend"]]);
    expect(url.hash).toBe("");
  });
});

describe("sharing a shelf", () => {
  it("splits the six steps between shared and own, for every pair, whichever way round", () => {
    for (const a of TEXTURE_KEYS) {
      for (const b of TEXTURE_KEYS) {
        const { shared, own } = sharedShelf(a, b);
        expect([...shared, ...own].sort(), `${a} ${b}`).toEqual([...SHELF_STEPS].sort());
        expect(sharedShelf(b, a)).toEqual({ shared, own });
      }
    }
  });

  it("shares everything with the same type and only the mask with the opposite one", () => {
    for (const key of TEXTURE_KEYS) {
      expect(sharedShelf(key, key).own).toEqual([]);
      const mine = axesOf(key);
      const opposite = TEXTURE_KEYS.find((other) => {
        const theirs = axesOf(other);
        return theirs.shine !== mine.shine && theirs.thirst !== mine.thirst && theirs.quick !== mine.quick;
      })!;
      expect(sharedShelf(key, opposite).shared, `${key} ${opposite}`).toEqual(["마스크팩"]);
    }
  });
});

describe("the friend's type kept for this tab", () => {
  beforeEach(() => {
    clearSessionFallback();
    const data = new Map<string, string>();
    const storage = {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => void data.set(key, value),
      removeItem: (key: string) => void data.delete(key),
    };
    vi.stubGlobal("window", { sessionStorage: storage });
    vi.stubGlobal("sessionStorage", storage);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    clearSessionFallback();
  });

  it("comes back, and anything that is not one of the eight types does not", () => {
    expect(friendType()).toBeNull();
    rememberFriendType("milk");
    expect(friendType()).toBe("milk");
    sessionSet(DEVICE_DATA_KEY.friendType, "__proto__");
    expect(friendType()).toBeNull();
  });
});
