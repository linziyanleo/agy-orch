import fs from "node:fs";
import { probeCdpPorts } from "../../scripts/install.mjs";

const WORLD_NAME = "agy-orch-host-settings";

export function buildSettingsInjection({ port, token, bootId }) {
  const i18n = fs.readFileSync(new URL("./web/i18n.js", import.meta.url), "utf8");
  const picker = fs.readFileSync(new URL("./web/model-picker.js", import.meta.url), "utf8");
  const form = fs.readFileSync(new URL("./web/role-form.js", import.meta.url), "utf8");
  const inject = fs.readFileSync(new URL("./settings-inject.js", import.meta.url), "utf8").trim();
  const options = JSON.stringify({ baseUrl: `http://127.0.0.1:${port}`, token, bootId });
  return `${i18n}\n;${picker}\n;${form}\n;${inject}(${options});`;
}

function isRendererUrl(raw) {
  try {
    const url = new URL(raw);
    if (url.protocol === "http:") return url.hostname === "127.0.0.1";
    return ["file:", "app:", "vscode-file:"].includes(url.protocol);
  } catch {
    return false;
  }
}

export function getRendererSocket(target, port) {
  if (target?.type !== "page" || !/antigravity/i.test(target.title) || /launchpad/i.test(target.title)
      || !isRendererUrl(target.url) || typeof target.id !== "string" || !/^[a-z0-9_-]+$/i.test(target.id)) return null;
  try {
    const ws = new URL(target.webSocketDebuggerUrl);
    if (ws.protocol !== "ws:" || !["localhost", "127.0.0.1", "[::1]"].includes(ws.hostname)
        || Number(ws.port || "80") !== port || ws.pathname !== `/devtools/page/${target.id}`) return null;
    return `ws://127.0.0.1:${port}${ws.pathname}`;
  } catch {
    return null;
  }
}

function injectRenderer(url, expression, onClose) {
  const socket = new WebSocket(url);
  const pending = new Map();
  let nextId = 0;
  let closed = false;
  let installing = true;

  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(connectionTimeout);
    socket.close();
    for (const { reject } of pending.values()) reject(new Error("CDP disconnected"));
    pending.clear();
    onClose();
  }
  const connectionTimeout = setTimeout(close, 2500);
  connectionTimeout.unref();
  socket.addEventListener("error", close);
  socket.addEventListener("close", close);
  socket.addEventListener("message", ({ data }) => {
    try {
      const message = JSON.parse(data);
      const reply = pending.get(message.id);
      if (reply) {
        pending.delete(message.id);
        if (message.error) reply.reject(new Error(message.error.message));
        else reply.resolve(message.result);
      }
      if (!installing && message.method === "Page.frameNavigated" && !message.params.frame.parentId) close();
    } catch {
      close();
    }
  });

  function call(method, params = {}) {
    const id = ++nextId;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });
  }

  socket.addEventListener("open", async () => {
    try {
      await call("Page.enable");
      const { frameTree: { frame } } = await call("Page.getFrameTree");
      if (!isRendererUrl(frame.url)) return close();
      const { executionContextId } = await call("Page.createIsolatedWorld", { frameId: frame.id, worldName: WORLD_NAME });
      const result = await call("Runtime.evaluate", { expression, contextId: executionContextId, returnByValue: true });
      if (result.exceptionDetails || result.result?.value !== true) return close();
      installing = false;
      clearTimeout(connectionTimeout);
    } catch {
      close();
    }
  });
  return close;
}

export function startSettingsBridge(options) {
  const expression = buildSettingsInjection(options);
  const controller = new AbortController();
  const connections = new Map();
  let scanning = false;

  async function scan() {
    if (scanning) return;
    scanning = true;
    try {
      const ports = await probeCdpPorts({ signal: controller.signal });
      if (controller.signal.aborted) return;
      const found = new Set();
      for (const { port, targets } of ports) {
        for (const target of targets ?? []) {
          const url = getRendererSocket(target, port);
          if (!url || found.has(url)) continue;
          found.add(url);
          if (!connections.has(url)) {
            connections.set(url, injectRenderer(url, expression, () => connections.delete(url)));
          }
        }
      }
      for (const [url, close] of connections) if (!found.has(url)) close();
    } finally {
      scanning = false;
    }
  }
  const scanQuietly = () => { void scan().catch(() => {}); };
  const timer = setInterval(scanQuietly, 3500);
  timer.unref();
  scanQuietly();
  return () => {
    controller.abort();
    clearInterval(timer);
    for (const close of connections.values()) close();
  };
}
