import type { SidecarBridge } from "@/types";

export function getSidecar(): SidecarBridge {
  const existing = (window as { sidecar?: SidecarBridge }).sidecar;
  if (existing) return existing;
  return {
    conversationId: "",
    isStandalone: true,
    fetch: (u, o) => fetch(u, o),
    getWorkspaceUris: async () => [],
    onWorkspaceChange: () => () => {},
    agent: {
      sendMessage: async (msg) => {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(msg);
        }
        return { ok: true, copied: true };
      },
    },
    ui: {
      toggleAuxPane: () => {},
      setTabTitle: (title) => {
        document.title = title || "Orch Console";
      },
    },
  };
}

export async function apiJson<T = unknown>(url: string, options: RequestInit = {}): Promise<T> {
  const sidecar = getSidecar();
  const fetchFn = sidecar.fetch ? sidecar.fetch.bind(sidecar) : fetch;
  const res = await fetchFn(url, options);
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    data = { error: text };
  }
  if (!res.ok) {
    throw new Error(String(data?.error || `HTTP ${res.status}`));
  }
  return data as T;
}

export function shortPath(p?: string | null): string {
  if (!p) return "";
  const parts = String(p).replace(/^file:\/\//, "").split("/").filter(Boolean);
  return parts.length <= 2 ? parts.join("/") : parts.slice(-2).join("/");
}

export function uriToFsPath(uri?: string | null): string {
  if (!uri) return "";
  if (uri.startsWith("file://")) {
    try {
      return decodeURIComponent(new URL(uri).pathname);
    } catch {
      return uri.replace(/^file:\/\//, "");
    }
  }
  return uri;
}

export function openFileInHost(baseCwd: string, relPath: string): void {
  const full = relPath.startsWith("/") ? relPath : `${baseCwd.replace(/\/$/, "")}/${relPath}`;
  const uri = `file://${full}`;
  const sidecar = getSidecar();
  if (sidecar.ui?.toggleAuxPane) {
    sidecar.ui.toggleAuxPane({ tabType: "fileView", uri });
  }
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(full).catch(() => {});
  }
}
