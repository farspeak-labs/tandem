import { describe, expect, it } from "vitest";
import { OPENABLE, opensOnClick } from "../src/renderer/editor/link-clicks";

const click = { metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, detail: 1, button: 0 };

describe("link clicks", () => {
  it("a plain click opens in View and Suggest, not in Edit", () => {
    expect(opensOnClick("view", click)).toBe(true);
    expect(opensOnClick("suggest", click)).toBe(true);
    expect(opensOnClick("edit", click)).toBe(false);
  });

  it("⌘-click opens in every mode; ⌥, ⇧, double clicks and other buttons don't", () => {
    for (const mode of ["view", "suggest", "edit"] as const) expect(opensOnClick(mode, { ...click, metaKey: true })).toBe(true);
    expect(opensOnClick("suggest", { ...click, altKey: true })).toBe(false);
    expect(opensOnClick("view", { ...click, shiftKey: true })).toBe(false);
    expect(opensOnClick("view", { ...click, detail: 2 })).toBe(false);
    expect(opensOnClick("view", { ...click, button: 1 })).toBe(false);
  });

  it("opens web, mail and tandem:// links only", () => {
    expect(OPENABLE.test("https://www.hltv.org/search?query=B8")).toBe(true);
    expect(OPENABLE.test("mailto:a@b.c")).toBe(true);
    expect(OPENABLE.test("tandem://open?path=/x.md")).toBe(true);
    expect(OPENABLE.test("javascript:alert(1)")).toBe(false);
    expect(OPENABLE.test("file:///etc/passwd")).toBe(false);
    expect(OPENABLE.test("notes.md")).toBe(false);
  });
});
