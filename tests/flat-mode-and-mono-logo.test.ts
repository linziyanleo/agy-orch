import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";

import { createPanelServer, getWebAssetVersion } from "../sidecars/agy_orch_panel/main.mjs";
import {
  LIQUID_GLASS_STORAGE_KEY,
  getLiquidGlassEnabled,
  setLiquidGlassEnabled,
  subscribeLiquidGlass,
  syncLiquidGlassFromStorage,
} from "../web-src/src/lib/visual-mode.ts";

function installMockBrowserEnv(initialStored?: string | null) {
  const prevLocalStorage = (globalThis as Record<string, unknown>).localStorage;
  const prevDocument = (globalThis as Record<string, unknown>).document;
  const store = new Map<string, string>();
  if (typeof initialStored === "string") {
    store.set(LIQUID_GLASS_STORAGE_KEY, initialStored);
  }
  const attrs = new Map<string, string>();

  const mockLocalStorage = {
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
    removeItem(key: string) {
      store.delete(key);
    },
    clear() {
      store.clear();
    },
  };

  const mockDocument = {
    documentElement: {
      getAttribute(name: string) {
        return attrs.has(name) ? attrs.get(name)! : null;
      },
      setAttribute(name: string, value: string) {
        attrs.set(name, String(value));
      },
      removeAttribute(name: string) {
        attrs.delete(name);
      },
    },
  };

  Object.defineProperty(globalThis, "localStorage", {
    value: mockLocalStorage,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, "document", {
    value: mockDocument,
    configurable: true,
    writable: true,
  });

  return {
    store,
    attrs,
    restore() {
      if (prevLocalStorage === undefined) delete (globalThis as Record<string, unknown>).localStorage;
      else {
        Object.defineProperty(globalThis, "localStorage", {
          value: prevLocalStorage,
          configurable: true,
          writable: true,
        });
      }
      if (prevDocument === undefined) delete (globalThis as Record<string, unknown>).document;
      else {
        Object.defineProperty(globalThis, "document", {
          value: prevDocument,
          configurable: true,
          writable: true,
        });
      }
      syncLiquidGlassFromStorage();
    },
  };
}

test("logo-mono.svg: exists in assets/ and sidecar web/, matches identically, and follows 24x24 transparent line spec", () => {
  const assetSvgPath = path.resolve("assets/logo-mono.svg");
  const webSvgPath = path.resolve("sidecars/agy_orch_panel/web/logo-mono.svg");

  assert.ok(fs.existsSync(assetSvgPath), "assets/logo-mono.svg must exist");
  assert.ok(fs.existsSync(webSvgPath), "sidecars/agy_orch_panel/web/logo-mono.svg must exist");

  const assetSvg = fs.readFileSync(assetSvgPath, "utf8");
  const webSvg = fs.readFileSync(webSvgPath, "utf8");
  assert.equal(assetSvg, webSvg, "assets/logo-mono.svg and sidecars/agy_orch_panel/web/logo-mono.svg must be identical");

  assert.match(assetSvg, /<svg\b[^>]*viewBox="0 0 24 24"/);
  assert.match(assetSvg, /<svg\b[^>]*fill="none"/);
  assert.match(assetSvg, /<svg\b[^>]*stroke="#000"/);
  assert.match(assetSvg, /<svg\b[^>]*stroke-width="1\.85"/);
  assert.match(assetSvg, /<svg\b[^>]*stroke-linecap="round"/);
  assert.match(assetSvg, /<svg\b[^>]*stroke-linejoin="round"/);

  // Must have zero opaque background rectangles (transparent canvas for CSS mask-image alpha tinting)
  assert.doesNotMatch(assetSvg, /<rect\b/i, "logo-mono.svg must not contain an opaque background <rect>");
  // Must keep the tilted -16deg orbital arc and small solid orbital node
  assert.match(assetSvg, /-16\b/, "logo-mono.svg must include the -16deg tilted orbit ring");
  assert.match(assetSvg, /<circle\b[^>]*fill="#000"[^>]*stroke="none"/, "logo-mono.svg must include the solid orbital node");
});

test("sidecar HTTP: serves /logo-mono.svg with 200 image/svg+xml and preserves index.html boot script & bridge tags", async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "agy-orch-mono-logo-"));
  const stateDir = path.join(tmp, "state");
  const prevStateDir = process.env.AGY_ORCH_STATE_DIR;
  process.env.AGY_ORCH_STATE_DIR = stateDir;

  const panel = createPanelServer({
    port: 0,
    token: "test-token-mono-logo",
    isStandalone: true,
    defaultWorkspace: tmp,
  });

  t.after(async () => {
    await panel.close();
    if (prevStateDir === undefined) delete process.env.AGY_ORCH_STATE_DIR;
    else process.env.AGY_ORCH_STATE_DIR = prevStateDir;
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  const port = await panel.listen();
  const baseUrl = `http://127.0.0.1:${port}`;

  const svgRes = await fetch(`${baseUrl}/logo-mono.svg`);
  assert.equal(svgRes.status, 200);
  assert.match(svgRes.headers.get("content-type") || "", /^image\/svg\+xml/i);
  assert.equal(svgRes.headers.get("access-control-allow-origin"), "*");
  assert.equal(svgRes.headers.get("cross-origin-resource-policy"), "cross-origin");
  const svgBody = await svgRes.text();
  assert.equal(svgBody, fs.readFileSync(path.resolve("assets/logo-mono.svg"), "utf8"));

  const htmlRes = await fetch(`${baseUrl}/global`);
  assert.equal(htmlRes.status, 200);
  const html = await htmlRes.text();
  const version = getWebAssetVersion();
  assert.ok(version.length >= 8);
  assert.match(html, /agy-orch\.liquid-glass\.v1/, "index.html must include pre-paint anti-flash script");
  assert.match(html, /\/model-picker\.js\?v=/, "index.html must preserve /model-picker.js");
  assert.match(html, /\/role-form\.js\?v=/, "index.html must preserve /role-form.js");
});

test("visual-mode store: defaults on, hot-toggles off/on, notifies subscribers, syncs html[data-liquid-glass] & persists", (t) => {
  const env = installMockBrowserEnv(null);
  t.after(() => env.restore());

  // Re-initialize against fresh empty localStorage -> defaults to enabled ("on")
  assert.equal(syncLiquidGlassFromStorage(), true);
  assert.equal(getLiquidGlassEnabled(), true);
  assert.equal(env.attrs.get("data-liquid-glass"), "on");

  const notifications: boolean[] = [];
  const unsub = subscribeLiquidGlass(() => {
    notifications.push(getLiquidGlassEnabled());
  });
  t.after(unsub);

  // Toggle OFF -> persists "off" and updates <html data-liquid-glass="off">
  setLiquidGlassEnabled(false);
  assert.equal(getLiquidGlassEnabled(), false);
  assert.equal(env.store.get(LIQUID_GLASS_STORAGE_KEY), "off");
  assert.equal(env.attrs.get("data-liquid-glass"), "off");
  assert.deepEqual(notifications, [false]);

  // Setting same value does not emit duplicate notification
  setLiquidGlassEnabled(false);
  assert.deepEqual(notifications, [false]);

  // Simulate fresh reload reading persisted "off" value from localStorage
  env.attrs.delete("data-liquid-glass");
  assert.equal(syncLiquidGlassFromStorage(), false);
  assert.equal(env.attrs.get("data-liquid-glass"), "off");

  // Toggle back ON -> persists "on" and updates <html data-liquid-glass="on">
  setLiquidGlassEnabled(true);
  assert.equal(getLiquidGlassEnabled(), true);
  assert.equal(env.store.get(LIQUID_GLASS_STORAGE_KEY), "on");
  assert.equal(env.attrs.get("data-liquid-glass"), "on");
  assert.deepEqual(notifications, [false, true]);
});

test("styles.css, OrchLogo and brand-icons: inline monochrome logo with color-preserving hover animation and zero external mask URL", () => {
  const builtCss = fs.readFileSync(path.resolve("sidecars/agy_orch_panel/web/styles.css"), "utf8");
  const srcCss = fs.readFileSync(path.resolve("web-src/src/styles.css"), "utf8");
  const orchLogoSrc = fs.readFileSync(path.resolve("web-src/src/components/OrchLogo.tsx"), "utf8");

  assert.match(orchLogoSrc, /orch-logo-mono-svg/, "OrchLogo.tsx must render inline SVG in flat monochrome mode");
  assert.match(orchLogoSrc, /orch-logo-mono-core/, "OrchLogo.tsx must group sphere + prompt for hover buoyancy");
  assert.match(orchLogoSrc, /orch-logo-mono-dot/, "OrchLogo.tsx must animate orbital satellite node on hover");
  assert.match(orchLogoSrc, /stroke="currentColor"/, "OrchLogo.tsx mono SVG must inherit currentColor");

  for (const [label, css] of [
    ["web-src/src/styles.css", srcCss],
    ["sidecars/agy_orch_panel/web/styles.css", builtCss],
  ] as const) {
    assert.match(css, /data-liquid-glass=['"]off['"]/, `${label} must contain data-liquid-glass="off" rules`);
    assert.doesNotMatch(
      css,
      /mask-image:\s*url\(["']\/logo-mono\.svg["']\)/,
      `${label} must not rely on external /logo-mono.svg in CSS mask-image (blocked by CORS in sandboxed webviews)`,
    );
    assert.match(
      css,
      /mask-image:\s*url\(["']data:image\/svg\+xml;utf8,[^"']+["']\)/,
      `${label} must inline monochrome logo data URI for pre-mount .boot-mark`,
    );
    assert.match(
      css,
      /-webkit-mask-image:\s*url\(["']data:image\/svg\+xml;utf8,[^"']+["']\)/,
      `${label} must include -webkit-mask-image data URI for pre-mount .boot-mark`,
    );
    assert.match(css, /\.mono-mask-icon\b/, `${label} must define .mono-mask-icon utility`);
    assert.match(css, /background-color:\s*currentColor/i, `${label} must tint masked icons via currentColor`);
    assert.match(css, /backdrop-filter:\s*none\s*!important/, `${label} must strip backdrop-filter in flat mode`);
    assert.match(css, /@keyframes\s+orch-mono-buoyancy\b/, `${label} must define mono logo buoyancy hover keyframes`);
    assert.match(css, /@keyframes\s+orch-mono-orbit\b/, `${label} must define mono logo orbital hover keyframes`);
    assert.match(css, /\.orch-brand-trigger:hover\s+\.orch-logo-mono-dot\b/, `${label} must trigger orbital dot hover animation`);
    assert.match(css, /\.orch-brand-trigger:hover\s+\.orch-logo-mono-core\b/, `${label} must trigger core buoyancy hover animation`);
    assert.doesNotMatch(
      css,
      /\.orch-brand-trigger:hover\s+\.orch-logo-mono\s*\{[^}]*opacity\s*:/,
      `${label} must not dim or alter .orch-logo-mono color/opacity on hover`,
    );
  }

  // Verify brand-icons covers all backends with alpha-masked monochrome line SVGs
  const brandIconsSrc = fs.readFileSync(path.resolve("web-src/src/lib/brand-icons.tsx"), "utf8");
  for (const key of ["codex", "agy", "claude", "qoder", "opencode", "pi", "default"]) {
    assert.match(brandIconsSrc, new RegExp(`\\b${key}:`), `brand-icons.tsx must define monochrome SVG for ${key}`);
  }
  assert.match(brandIconsSrc, /WebkitMaskImage/);
  assert.match(brandIconsSrc, /maskImage/);
  assert.match(brandIconsSrc, /mono-mask-icon/);
});

test("i18n.js: defines bilingual zh-CN and en labels for Appearance & Liquid Glass toggle", () => {
  const i18nSrc = fs.readFileSync(path.resolve("sidecars/agy_orch_panel/web/i18n.js"), "utf8");
  const sandbox: Record<string, unknown> = { globalThis: {} };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(i18nSrc, sandbox);

  const i18n = sandbox.agyOrchI18n as {
    t: (lang: string, key: string) => string;
  };
  assert.ok(i18n && typeof i18n.t === "function");

  const keys = [
    "appearanceTitle",
    "liquidGlassLabel",
    "liquidGlassModeOn",
    "liquidGlassModeOff",
    "liquidGlassDesc",
  ];
  for (const key of keys) {
    const zh = i18n.t("zh-CN", key);
    const en = i18n.t("en", key);
    assert.notEqual(zh, key, `zh-CN missing i18n key ${key}`);
    assert.notEqual(en, key, `en missing i18n key ${key}`);
    assert.ok(zh.trim().length > 0);
    assert.ok(en.trim().length > 0);
    assert.notEqual(zh, en, `zh-CN and en strings should be localized for ${key}`);
  }
});
