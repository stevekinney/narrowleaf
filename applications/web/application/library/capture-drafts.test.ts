import { describe, expect, it, vi } from "vitest";
import {
  browserStorage,
  captureDraftKey,
  clearAllCaptureDrafts,
  clearCaptureDraft,
  readCaptureDraft,
  writeCaptureDraft,
} from "./capture-drafts.ts";

/** A `Storage` over a `Map`, with the same index-based `key` that makes removal while iterating hazardous. */
function fakeStorage(entries: Record<string, string> = {}) {
  const map = new Map(Object.entries(entries));
  return {
    map,
    get length() {
      return map.size;
    },
    key: (index: number) => Array.from(map.keys())[index] ?? null,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
  };
}

/** A store whose every method throws, like blocked storage or a full quota. */
function throwingStorage() {
  const fail = (): never => {
    throw new DOMException("denied", "SecurityError");
  };
  return {
    get length(): number {
      return fail();
    },
    key: fail,
    getItem: fail,
    setItem: fail,
    removeItem: fail,
  };
}

describe("captureDraftKey", () => {
  it("is namespaced by person", () => {
    expect(captureDraftKey("abc")).toBe("narrowleaf:capture-draft:abc");
  });
});

describe("readCaptureDraft and writeCaptureDraft", () => {
  it("reads an empty string when there is no draft", () => {
    expect(readCaptureDraft(fakeStorage(), "abc")).toBe("");
  });

  it("reads back what was written", () => {
    const storage = fakeStorage();
    writeCaptureDraft(storage, "abc", "Get quotes");
    expect(readCaptureDraft(storage, "abc")).toBe("Get quotes");
    expect(readCaptureDraft(storage, "someone-else")).toBe("");
  });

  it("removes the key when the text is empty", () => {
    const storage = fakeStorage();
    writeCaptureDraft(storage, "abc", "Get quotes");
    writeCaptureDraft(storage, "abc", "");
    expect(storage.map.size).toBe(0);
  });
});

describe("clearCaptureDraft", () => {
  it("removes only that person's draft", () => {
    const storage = fakeStorage({
      [captureDraftKey("abc")]: "one",
      [captureDraftKey("def")]: "two",
    });
    clearCaptureDraft(storage, "abc");
    expect(Array.from(storage.map.keys())).toEqual([captureDraftKey("def")]);
  });
});

describe("clearAllCaptureDrafts", () => {
  it("removes every draft key and no other key", () => {
    const storage = fakeStorage({
      [captureDraftKey("a")]: "one",
      theme: "dark",
      [captureDraftKey("b")]: "two",
      "narrowleaf:unrelated": "keep",
      [captureDraftKey("c")]: "three",
    });
    clearAllCaptureDrafts(storage);
    expect(Array.from(storage.map.keys()).sort()).toEqual([
      "narrowleaf:unrelated",
      "theme",
    ]);
  });
});

describe("storage that throws", () => {
  it("never throws, and reads as no draft", () => {
    const storage = throwingStorage();
    expect(readCaptureDraft(storage, "abc")).toBe("");
    expect(() => {
      writeCaptureDraft(storage, "abc", "text");
      writeCaptureDraft(storage, "abc", "");
      clearCaptureDraft(storage, "abc");
      clearAllCaptureDrafts(storage);
    }).not.toThrow();
  });
});

describe("browserStorage", () => {
  it("is null where there is no window", () => {
    expect(browserStorage()).toBeNull();
  });
});

describe("after signing out", () => {
  it("writes nothing, so a capture that fails late can't put a draft back", async () => {
    // A fresh module, because the flag lasts for the rest of the document.
    vi.resetModules();
    const drafts = await import("./capture-drafts.ts");
    const storage = fakeStorage();
    drafts.writeCaptureDraft(storage, "abc", "before");
    expect(drafts.readCaptureDraft(storage, "abc")).toBe("before");

    drafts.clearAllCaptureDrafts(storage);
    drafts.stopWritingCaptureDrafts();
    drafts.writeCaptureDraft(storage, "abc", "Secret thought");
    drafts.writeCaptureDraft(storage, "someone-else", "Another");
    expect(storage.map.size).toBe(0);
  });
});
