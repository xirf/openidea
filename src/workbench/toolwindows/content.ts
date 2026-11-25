import type { TabStripHandle } from "@/ui/Tabs";

/** Custom inner-content navigation for tool windows with state beyond a single tab strip (split terminals, docked agents…). */
export interface ToolWindowContentNavigator {
  /** Currently active inner content id, or null. */
  current(): string | null;
  /** Restores a previously recorded inner content id; returns true if handled. */
  restore(content: string): boolean;
}

/** Content tab strips of each tool window, in its header or content (Run sessions, Find tabs, terminals, query results…). */
const strips = new Map<string, Set<TabStripHandle>>();
const registries = new Map<string, (handle: TabStripHandle) => () => void>();
const navigators = new Map<string, ToolWindowContentNavigator>();
const changeListeners = new Set<(id: string) => void>();

/** Notifies Back/Forward history that the selected inner content of tool window `id` changed. */
export function notifyToolWindowContentChanged(id: string) {
  changeListeners.forEach((fn) => fn(id));
}

/** Subscribes to inner content tab/view switches in any tool window. */
export function onToolWindowContentChange(listener: (id: string) => void): () => void {
  changeListeners.add(listener);
  return () => void changeListeners.delete(listener);
}

/** Registers a custom inner-content navigator for tool window `id`. */
export function registerToolWindowContentNavigator(id: string, nav: ToolWindowContentNavigator): () => void {
  navigators.set(id, nav);
  return () => {
    if (navigators.get(id) === nav) navigators.delete(id);
  };
}

/** The `TabStripRegistry` value for tool window `id` (stable per id). */
export function contentTabRegistry(id: string): (handle: TabStripHandle) => () => void {
  let fn = registries.get(id);
  if (!fn) {
    fn = (handle) => {
      let set = strips.get(id);
      if (!set) strips.set(id, (set = new Set()));
      set.add(handle);
      const offSub = handle.subscribe?.(() => notifyToolWindowContentChanged(id));
      return () => {
        offSub?.();
        set.delete(handle);
      };
    };
    registries.set(id, fn);
  }
  return fn;
}

/** Active inner content id of tool window `id` (custom navigator first, else its focused or first tab strip). */
export function activeToolWindowContent(id: string): string | null {
  const nav = navigators.get(id);
  if (nav) return nav.current();
  const list = [...(strips.get(id) ?? [])];
  const focused = list.find((s) => s.hasFocus?.());
  if (focused) return focused.activeId?.() ?? null;
  for (const strip of list) {
    const active = strip.activeId?.();
    if (active) return active;
  }
  return null;
}

/** Restores inner content `content` of tool window `id`; returns true when found and selected. */
export function restoreToolWindowContent(id: string, content: string): boolean {
  const nav = navigators.get(id);
  if (nav) return nav.restore(content);
  for (const strip of strips.get(id) ?? []) if (strip.select?.(content)) return true;
  return false;
}

/** Pins or unpins the selected content tab of tool window `id`; false when it has none that can be pinned. */
export function togglePinSelectedContent(id: string): boolean {
  for (const strip of strips.get(id) ?? []) if (strip.togglePinSelected()) return true;
  return false;
}

/** Closes the selected content tab of tool window `id`; false when it has none that can be closed. */
export function closeSelectedContent(id: string): boolean {
  for (const strip of strips.get(id) ?? []) if (strip.closeSelected()) return true;
  return false;
}
