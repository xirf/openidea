/** Navigate Back / Forward (⌘[ / ⌘], ⌥⌘← / ⌥⌘→) across editors, split panes, agent chats, terminals, plugin views, and layouts. */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

const AGENT_TASKS = [
  {
    id: "task-k8s",
    title: "Inspect rollout logs",
    status: "ready" as const,
    isolation: "local" as const,
    provider: "codex",
    model: null,
    cwd: "/dev/acme-api",
    branch: null,
    base: null,
    baseCommit: null,
    error: null,
    createdMs: 1,
    updatedMs: 2,
    config: [],
    commands: [],
    usage: null,
    queue: [],
  },
  {
    id: "task-api",
    title: "Refactor health check",
    status: "ready" as const,
    isolation: "local" as const,
    provider: "claude",
    model: null,
    cwd: "/dev/acme-api",
    branch: null,
    base: null,
    baseCommit: null,
    error: null,
    createdMs: 1,
    updatedMs: 1,
    config: [],
    commands: [],
    usage: null,
    queue: [],
  },
];

async function seedAgentsAndKubernetesPlugin(page: Page) {
  await page.evaluate(async (tasks) => {
    const agentsStorePath = "/src/features/agents/store.ts";
    const pluginsBackendPath = "/src/features/plugins/backend.ts";
    const pluginsStorePath = "/src/features/plugins/store.ts";
    const bridgeRawPath = "/src/features/plugins/views/frame-bridge.js?raw";

    const { useAgents } = await import(/* @vite-ignore */ agentsStorePath);
    useAgents.setState({
      loaded: true,
      error: null,
      providers: [],
      tasks: new Map(tasks.map((t) => [t.id, t])),
      entries: new Map([
        [
          "task-k8s",
          [
            { type: "user", text: "Check why acme-api pod restarted in prod-us-west", attachments: [] },
            {
              type: "agent",
              text: "Checked `acme-api-7f9b4` rollout events: liveness probe timed out during migration warm-up.",
            },
          ],
        ],
        [
          "task-api",
          [
            { type: "user", text: "Simplify /healthz handler in App.tsx", attachments: [] },
            { type: "agent", text: "Ready to split liveness and readiness checks." },
          ],
        ],
      ]),
      unread: new Set(),
      docked: null,
      homeOpen: false,
      sessionLocation: "editor",
    });

    const { createMemoryPluginsBackend, setPluginsBackend } = await import(/* @vite-ignore */ pluginsBackendPath);
    const { usePlugins } = await import(/* @vite-ignore */ pluginsStorePath);
    const { default: bridgeSource } = await import(/* @vite-ignore */ bridgeRawPath);

    const bridgeFn = bridgeSource.trim().replace(/;\s*$/, "");
    const k8sHtml = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  body { margin: 0; font: 12px/1.4 system-ui, -apple-system, sans-serif; background: var(--openidea-bg, #fff); color: var(--openidea-fg, #111); padding: 10px; }
  .head { font-weight: 600; margin-bottom: 8px; }
  .pod { display: flex; justify-content: space-between; width: 100%; border: 1px solid var(--openidea-border, #ddd); border-radius: 5px; padding: 6px 8px; margin-bottom: 6px; background: transparent; color: inherit; cursor: pointer; text-align: left; }
  .pod:focus { outline: 2px solid var(--openidea-accent, #3871e1); }
</style>
<script>(${bridgeFn})(null);</script>
</head>
<body>
  <div class="head">Kubernetes · prod-us-west / default</div>
  <button class="pod" id="pod-api" type="button"><span>acme-api-7f9b4</span><span>Running</span></button>
  <button class="pod" id="pod-worker" type="button"><span>acme-worker-5d2c1</span><span>Running</span></button>
</body>
</html>`;
    const k8sUrl = URL.createObjectURL(new Blob([k8sHtml], { type: "text/html" }));

    const base = createMemoryPluginsBackend();
    const template = (await base.list()).plugins[0]!;
    const plugin = { ...template, id: "dengliu.kubernetes", name: "Kubernetes", status: "active" as const };
    setPluginsBackend({
      ...base,
      webPageUrl: async (pluginId: string) => {
        if (pluginId === "dengliu.kubernetes") return k8sUrl;
        return base.webPageUrl(pluginId, "v");
      },
    });
    usePlugins.setState({
      plugins: [plugin],
      ui: [
        {
          pluginId: "dengliu.kubernetes",
          point: "views",
          key: "kubernetes",
          decl: {
            id: "kubernetes",
            title: "Kubernetes",
            location: "right",
            secondary: true,
            web: "web/index.html",
            header: "default",
          },
        },
      ],
    });
  }, AGENT_TASKS);
}

async function focusedToolWindow(page: Page) {
  return page.evaluate(async () => {
    const storePath = "/src/workbench/toolwindows/store.ts";
    const { useToolWindowLayout } = await import(/* @vite-ignore */ storePath);
    return useToolWindowLayout.getState().focused;
  });
}

async function activeEditorKey(page: Page) {
  return page.evaluate(async () => {
    const ctrlPath = "/src/editor/core/controller.ts";
    const { editorController, useTabs } = await import(/* @vite-ignore */ ctrlPath);
    return {
      key: editorController().activeInput()?.key ?? null,
      pane: useTabs.getState().activePane,
    };
  });
}

async function activeTerminalTabName(page: Page) {
  return page.evaluate(async () => {
    const loaderPath = "/src/features/terminal/loader.ts";
    const { terminalRuntime } = await import(/* @vite-ignore */ loaderPath);
    const rt = terminalRuntime();
    if (!rt) return null;
    const s = rt.useTerminals.getState();
    return s.tabs.find((t: { id: string; name: string }) => t.id === s.activeTab)?.name ?? null;
  });
}

test("navigates back and forward across editor files, agent chat tabs, terminal tabs, and a plugin webview iframe", async ({
  workbench: page,
}) => {
  await seedAgentsAndKubernetesPlugin(page);

  // 1. Open README.md from Project tree (focus lands in editor).
  await page.getByRole("treeitem", { name: "README.md", exact: true }).dblclick();
  await expect(page.getByRole("tab", { name: "README.md" })).toBeVisible();
  await expect(page.locator("[data-editor-area] .cm-content").first()).toBeFocused();
  await expect.poll(() => activeEditorKey(page)).toMatchObject({ key: "file:/dev/acme-api/README.md" });

  // 2. Open an Agent chat editor tab (no file path).
  await page.evaluate(async () => {
    const agentsStorePath = "/src/features/agents/store.ts";
    const { openTask } = await import(/* @vite-ignore */ agentsStorePath);
    openTask("task-k8s");
  });
  await expect(page.getByRole("tab", { name: "Inspect rollout logs" })).toBeVisible();
  await expect.poll(() => activeEditorKey(page)).toMatchObject({ key: "agent:task-k8s" });

  // 3. Open Terminal tool window (bottom) and open a second tab ("Local (2)").
  await page.locator('[data-stripe-button="terminal"]').click();
  const terminal = page.getByRole("region", { name: "Terminal", exact: true });
  await expect(terminal.getByRole("tab", { name: /^Local\b/ }).first()).toBeVisible();
  await expect(terminal.getByRole("textbox", { name: "Terminal input" })).toBeFocused();
  await expect.poll(() => focusedToolWindow(page)).toBe("terminal");
  await expect.poll(() => activeTerminalTabName(page)).toBe("Local");

  await terminal.getByRole("button", { name: "New Tab", exact: true }).click();
  await expect.poll(() => activeTerminalTabName(page)).toBe("Local (2)");

  // 4. Open Kubernetes plugin webview tool window (right-split) and click inside its sandboxed iframe.
  const k8sStripe = page.locator('[data-stripe-button="plugin.dengliu.kubernetes.kubernetes"]');
  await expect(k8sStripe).toBeVisible();
  await k8sStripe.click();
  const k8sRegion = page.locator('[data-toolwindow="plugin.dengliu.kubernetes.kubernetes"]');
  await expect(k8sRegion).toBeVisible();
  const k8sFrame = page.frameLocator('iframe[data-plugin-webview="dengliu.kubernetes"]');
  await k8sFrame.locator("#pod-api").click();
  await expect.poll(() => focusedToolWindow(page)).toBe("plugin.dengliu.kubernetes.kubernetes");
  await expect(k8sRegion).toHaveAttribute("data-focus-active", "");

  // 5. Press ⌘[ directly from inside the Kubernetes iframe → jumps back to Terminal tab "Local (2)".
  await page.keyboard.press("Meta+[");
  await expect.poll(() => focusedToolWindow(page)).toBe("terminal");
  await expect.poll(() => activeTerminalTabName(page)).toBe("Local (2)");

  // 6. Press ⌥⌘← → switches back to Terminal tab "Local".
  await page.keyboard.press("Meta+Alt+ArrowLeft");
  await expect.poll(() => focusedToolWindow(page)).toBe("terminal");
  await expect.poll(() => activeTerminalTabName(page)).toBe("Local");

  // 7. Press ⌘[ → jumps back to Agent chat editor tab.
  await page.keyboard.press("Meta+[");
  await expect.poll(() => focusedToolWindow(page)).toBeNull();
  await expect.poll(() => activeEditorKey(page)).toMatchObject({ key: "agent:task-k8s" });

  // 8. Press ⌘[ → jumps back to README.md text editor.
  await page.keyboard.press("Meta+[");
  await expect.poll(() => activeEditorKey(page)).toMatchObject({ key: "file:/dev/acme-api/README.md" });

  // 9. Press ⌘] / ⌥⌘→ forward all the way back to Kubernetes plugin window.
  await page.keyboard.press("Meta+]");
  await expect.poll(() => activeEditorKey(page)).toMatchObject({ key: "agent:task-k8s" });

  await page.keyboard.press("Meta+Alt+ArrowRight");
  await expect.poll(() => focusedToolWindow(page)).toBe("terminal");
  await expect.poll(() => activeTerminalTabName(page)).toBe("Local");

  await page.keyboard.press("Meta+]");
  await expect.poll(() => focusedToolWindow(page)).toBe("terminal");
  await expect.poll(() => activeTerminalTabName(page)).toBe("Local (2)");

  await page.keyboard.press("Meta+]");
  await expect.poll(() => focusedToolWindow(page)).toBe("plugin.dengliu.kubernetes.kubernetes");
});

test("navigates across split editors, split terminals, and split side tool windows", async ({ workbench: page }) => {
  await seedAgentsAndKubernetesPlugin(page);

  // Open README.md, split right, and open an Agent chat tab in the right split pane.
  await page.getByRole("treeitem", { name: "README.md", exact: true }).dblclick();
  await expect(page.getByRole("tab", { name: "README.md" })).toBeVisible();
  await expect(page.locator("[data-editor-area] .cm-content").first()).toBeFocused();
  const leftPane = (await activeEditorKey(page)).pane;

  await page.evaluate(async () => {
    const ctrlPath = "/src/editor/core/controller.ts";
    const { editorController, useTabs } = await import(/* @vite-ignore */ ctrlPath);
    const pane = useTabs.getState().activePane;
    editorController().split(pane, "row");
  });
  await expect(page.locator("[data-pane-id]")).toHaveCount(2);
  const rightPane = (await activeEditorKey(page)).pane;
  expect(rightPane).not.toBe(leftPane);
  await expect(page.locator(`[data-pane-id="${rightPane}"] .cm-content`)).toBeFocused();

  await page.evaluate(async () => {
    const ctrlPath = "/src/editor/core/controller.ts";
    const { editorController } = await import(/* @vite-ignore */ ctrlPath);
    await editorController().openFile("/dev/acme-api/build.gradle.kts", { focus: true });
  });
  await expect
    .poll(() => activeEditorKey(page))
    .toEqual({ key: "file:/dev/acme-api/build.gradle.kts", pane: rightPane });

  // Open Terminal and split it right so there are 2 side-by-side terminal groups.
  await page.locator('[data-stripe-button="terminal"]').click();
  const terminal = page.getByRole("region", { name: "Terminal", exact: true });
  await expect(terminal.getByRole("textbox", { name: "Terminal input" })).toBeFocused();
  await expect.poll(() => activeTerminalTabName(page)).toBe("Local");
  await page.evaluate(async () => {
    const actionsPath = "/src/platform/actions.ts";
    const { executeAction } = await import(/* @vite-ignore */ actionsPath);
    await executeAction("terminal.splitRight");
  });
  await expect(terminal.getByRole("tablist", { name: "Terminal sessions" })).toHaveCount(2);
  await expect.poll(() => activeTerminalTabName(page)).toBe("Local (2)");

  // Dock an Agent conversation in Right Top and open Kubernetes in Right Bottom, then focus Structure in Left Bottom.
  await page.evaluate(async () => {
    const agentsStorePath = "/src/features/agents/store.ts";
    const storePath = "/src/workbench/toolwindows/store.ts";
    const { useAgents, dockTask } = await import(/* @vite-ignore */ agentsStorePath);
    const { moveToolWindow, showToolWindow } = await import(/* @vite-ignore */ storePath);
    useAgents.setState({ sessionLocation: "toolWindow" });
    dockTask("task-k8s");
    moveToolWindow("structure", "left-split");
    showToolWindow("structure", false);
  });
  await expect.poll(() => focusedToolWindow(page)).toBe("agents");

  await page.evaluate(async () => {
    const storePath = "/src/workbench/toolwindows/store.ts";
    const { focusToolWindow } = await import(/* @vite-ignore */ storePath);
    focusToolWindow("structure");
  });
  await expect.poll(() => focusedToolWindow(page)).toBe("structure");

  // Walk back: Structure (left-split) → Docked Agents (right) → Terminal Local (2) (right terminal split) → Terminal Local (left terminal split) → build.gradle.kts (right editor pane) → README.md (right editor pane) → README.md (left editor pane).
  await page.keyboard.press("Meta+[");
  await expect.poll(() => focusedToolWindow(page)).toBe("agents");

  await page.keyboard.press("Meta+[");
  await expect.poll(() => focusedToolWindow(page)).toBe("terminal");
  await expect.poll(() => activeTerminalTabName(page)).toBe("Local (2)");

  await page.keyboard.press("Meta+[");
  await expect.poll(() => focusedToolWindow(page)).toBe("terminal");
  await expect.poll(() => activeTerminalTabName(page)).toBe("Local");

  await page.keyboard.press("Meta+[");
  await expect.poll(() => focusedToolWindow(page)).toBeNull();
  await expect
    .poll(() => activeEditorKey(page))
    .toEqual({ key: "file:/dev/acme-api/build.gradle.kts", pane: rightPane });

  await page.keyboard.press("Meta+[");
  await expect.poll(() => activeEditorKey(page)).toEqual({ key: "file:/dev/acme-api/README.md", pane: rightPane });

  await page.keyboard.press("Meta+[");
  await expect.poll(() => activeEditorKey(page)).toEqual({ key: "file:/dev/acme-api/README.md", pane: leftPane });

  // Forward returns through every split cleanly.
  await page.keyboard.press("Meta+]");
  await expect.poll(() => activeEditorKey(page)).toEqual({ key: "file:/dev/acme-api/README.md", pane: rightPane });
  await page.keyboard.press("Meta+]");
  await expect
    .poll(() => activeEditorKey(page))
    .toEqual({ key: "file:/dev/acme-api/build.gradle.kts", pane: rightPane });
  await page.keyboard.press("Meta+]");
  await expect.poll(() => focusedToolWindow(page)).toBe("terminal");
  await expect.poll(() => activeTerminalTabName(page)).toBe("Local");
  await page.keyboard.press("Meta+]");
  await expect.poll(() => activeTerminalTabName(page)).toBe("Local (2)");
  await page.keyboard.press("Meta+]");
  await expect.poll(() => focusedToolWindow(page)).toBe("agents");
  await page.keyboard.press("Meta+]");
  await expect.poll(() => focusedToolWindow(page)).toBe("structure");
});

test("handles undocked, hidden, replaced-slot, and maximized tool windows on Back / Forward", async ({
  workbench: page,
}) => {
  await page.getByRole("treeitem", { name: "README.md", exact: true }).dblclick();
  await expect(page.getByRole("tab", { name: "README.md" })).toBeVisible();
  await expect(page.locator("[data-editor-area] .cm-content")).toBeFocused();

  // Switch Project (left) to Undock mode, focus it, then click back to Editor so Project auto-hides.
  await page.evaluate(async () => {
    const storePath = "/src/workbench/toolwindows/store.ts";
    const { setToolWindowViewMode, focusToolWindow } = await import(/* @vite-ignore */ storePath);
    setToolWindowViewMode("project", "undock");
    focusToolWindow("project");
  });
  const project = page.getByRole("region", { name: "Project", exact: true });
  await expect(project).toBeVisible();
  await expect.poll(() => focusedToolWindow(page)).toBe("project");

  await page.locator("[data-editor-area] .cm-content").click();
  await expect.poll(() => focusedToolWindow(page)).toBeNull();
  await expect(project).toBeHidden();

  // Back reopens the undocked Project tool window over the editor; Forward returns to editor & auto-hides it again.
  await page.keyboard.press("Meta+[");
  await expect(project).toBeVisible();
  await expect.poll(() => focusedToolWindow(page)).toBe("project");

  await page.keyboard.press("Meta+]");
  await expect.poll(() => focusedToolWindow(page)).toBeNull();
  await expect(project).toBeHidden();

  // Open Terminal (bottom), maximize it, then Back restores the maximized side and focuses Editor.
  await page.locator('[data-stripe-button="terminal"]').click();
  const terminal = page.getByRole("region", { name: "Terminal", exact: true });
  await expect(terminal.getByRole("textbox", { name: "Terminal input" })).toBeFocused();
  await page.evaluate(async () => {
    const storePath = "/src/workbench/toolwindows/store.ts";
    const { toggleMaximizeToolWindow } = await import(/* @vite-ignore */ storePath);
    toggleMaximizeToolWindow("terminal");
  });
  await expect(page.locator("[data-editor-area]")).toBeHidden();

  await page.keyboard.press("Meta+[");
  await expect(page.locator("[data-editor-area]")).toBeVisible();
  await expect(page.locator("[data-editor-area] .cm-content")).toBeFocused();

  // Forward returns to Terminal; then Hide Active Tool Window (⇧Esc) hides Terminal and Back reopens it.
  await page.keyboard.press("Meta+]");
  await expect.poll(() => focusedToolWindow(page)).toBe("terminal");
  await page.keyboard.press("Shift+Escape");
  await expect(terminal).toBeHidden();
  await expect.poll(() => focusedToolWindow(page)).toBeNull();

  await page.keyboard.press("Meta+[");
  await expect(terminal).toBeVisible();
  await expect.poll(() => focusedToolWindow(page)).toBe("terminal");

  // Replacing one tool window in the right slot (Agents → Notifications) lets Back restore Agents.
  await page.locator('[data-stripe-button="agents"]').click();
  await expect(page.getByRole("region", { name: "Agents", exact: true })).toBeVisible();
  await expect.poll(() => focusedToolWindow(page)).toBe("agents");

  await page.locator('[data-stripe-button="notifications"]').click();
  await expect(page.getByRole("region", { name: "Notifications", exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Agents", exact: true })).toBeHidden();
  await expect.poll(() => focusedToolWindow(page)).toBe("notifications");

  await page.keyboard.press("Meta+[");
  await expect(page.getByRole("region", { name: "Agents", exact: true })).toBeVisible();
  await expect.poll(() => focusedToolWindow(page)).toBe("agents");
});
