export function isDesktopRuntime() {
  return "__TAURI_INTERNALS__" in window;
}

export async function chooseProjectFolder() {
  if (!isDesktopRuntime()) return null;
  const { open } = await import("@tauri-apps/plugin-dialog");
  return open({
    title: "Select a BrewVault project",
    directory: true,
    multiple: false,
    recursive: true,
  });
}

export async function chooseMarkdownFile() {
  if (!isDesktopRuntime()) return null;
  const { open } = await import("@tauri-apps/plugin-dialog");
  return open({
    title: "Open one Markdown file",
    directory: false,
    multiple: false,
    filters: [{ name: "Markdown", extensions: ["md"] }],
  });
}

export async function choosePdfDestination(defaultPath?: string) {
  if (!isDesktopRuntime()) return null;
  const { save } = await import("@tauri-apps/plugin-dialog");
  return save({
    title: "Export verified PDF",
    ...(defaultPath ? { defaultPath } : {}),
    filters: [{ name: "PDF document", extensions: ["pdf"] }],
  });
}

export async function sendDesktopNotification(title: string, body: string) {
  if (!isDesktopRuntime()) return;
  const { isPermissionGranted, requestPermission, sendNotification } =
    await import("@tauri-apps/plugin-notification");
  const granted = (await isPermissionGranted()) || (await requestPermission()) === "granted";
  if (granted) sendNotification({ title, body });
}

export async function setDesktopTrayMode(enabled: boolean) {
  if (!isDesktopRuntime()) return;
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("set_tray_mode", { enabled });
}

export async function listenForDesktopProjectPaths(onPath: (path: string) => void) {
  if (!isDesktopRuntime()) return () => {};
  const [{ listen }, { getCurrentWebview }] = await Promise.all([
    import("@tauri-apps/api/event"),
    import("@tauri-apps/api/webview"),
  ]);
  const unlistenMenu = await listen("desktop-select-project", async () => {
    const selected = await chooseProjectFolder();
    if (typeof selected === "string") onPath(selected);
  });
  const unlistenDrop = await getCurrentWebview().onDragDropEvent((event: DragDropEvent) => {
    if (event.type === "drop") {
      for (const path of event.paths) onPath(path);
    }
  });
  return () => {
    unlistenMenu();
    unlistenDrop();
  };
}
import type { DragDropEvent } from "@tauri-apps/api/webview";
