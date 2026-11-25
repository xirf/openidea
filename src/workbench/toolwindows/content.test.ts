import { describe, expect, it, vi } from "vitest";
import {
  activeToolWindowContent,
  closeSelectedContent,
  contentTabRegistry,
  notifyToolWindowContentChanged,
  onToolWindowContentChange,
  registerToolWindowContentNavigator,
  restoreToolWindowContent,
  togglePinSelectedContent,
} from "./content";

describe("tool window content tabs", () => {
  it("closes the selected tab of the first strip that can, else reports false", () => {
    const closed: string[] = [];
    const register = contentTabRegistry("run");
    expect(contentTabRegistry("run")).toBe(register);
    const disposeA = register({ closeSelected: () => false, togglePinSelected: () => false });
    const disposeB = register({ closeSelected: () => (closed.push("b"), true), togglePinSelected: () => false });
    expect(closeSelectedContent("run")).toBe(true);
    expect(closed).toEqual(["b"]);
    disposeB();
    expect(closeSelectedContent("run")).toBe(false);
    disposeA();
    expect(closeSelectedContent("other")).toBe(false);
  });

  it("pins the selected tab of the first strip that can, else reports false", () => {
    const pinned: string[] = [];
    const register = contentTabRegistry("find");
    const disposeA = register({ closeSelected: () => false, togglePinSelected: () => false });
    const disposeB = register({ closeSelected: () => false, togglePinSelected: () => (pinned.push("b"), true) });
    expect(togglePinSelectedContent("find")).toBe(true);
    expect(pinned).toEqual(["b"]);
    disposeB();
    expect(togglePinSelectedContent("find")).toBe(false);
    disposeA();
  });

  it("reads, restores, and observes active inner content via tab strips and custom navigators", () => {
    const changes: string[] = [];
    const offChange = onToolWindowContentChange((id) => changes.push(id));
    let subA: (() => void) | null = null;
    const selectA = vi.fn(() => false);
    const selectB = vi.fn(() => true);
    const register = contentTabRegistry("services");
    const disposeA = register({
      closeSelected: () => false,
      togglePinSelected: () => false,
      activeId: () => "docker",
      select: selectA,
      hasFocus: () => false,
      subscribe: (fn) => {
        subA = fn;
        return () => (subA = null);
      },
    });
    const disposeB = register({
      closeSelected: () => false,
      togglePinSelected: () => false,
      activeId: () => "http",
      select: selectB,
      hasFocus: () => true,
    });
    expect(activeToolWindowContent("services")).toBe("http");
    expect(restoreToolWindowContent("services", "http")).toBe(true);
    expect(selectA).toHaveBeenCalledWith("http");
    expect(selectB).toHaveBeenCalledWith("http");

    subA!();
    expect(changes).toEqual(["services"]);

    const customRestore = vi.fn(() => true);
    const disposeNav = registerToolWindowContentNavigator("services", {
      current: () => "custom-view",
      restore: customRestore,
    });
    expect(activeToolWindowContent("services")).toBe("custom-view");
    expect(restoreToolWindowContent("services", "custom-view")).toBe(true);
    expect(customRestore).toHaveBeenCalledWith("custom-view");
    notifyToolWindowContentChanged("services");
    expect(changes).toEqual(["services", "services"]);

    disposeNav();
    disposeB();
    disposeA();
    offChange();
  });
});
