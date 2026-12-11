import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { COHESION } from "./components/liquid-glass/engine";
import { getLiquidGlassEnabled } from "./lib/visual-mode";
import "./styles.css";
import { App, AppErrorBoundary } from "./App";

// Ensure <html data-liquid-glass="on" | "off"> is synced before React mounts.
getLiquidGlassEnabled();

// Disable cross-button COHESION merging: engine.ts matches any two viewport-visible
// GlassButtons in 2D screen coordinates regardless of modal Top-Layer / floating z-index,
// which slices & distorts buttons inside GlassDialog (e.g. "+ Add Role" / "+ Add Agent" /
// Close) whenever they overlap a GlassButton on the dimmed page behind the dialog.
COHESION.on = false;

window.addEventListener("unhandledrejection", (ev) => {
  console.warn("[Orch Console] unhandledrejection:", ev.reason);
});

const mountNode = document.getElementById("app");
if (mountNode) {
  createRoot(mountNode).render(
    <StrictMode>
      <AppErrorBoundary>
        <App />
      </AppErrorBoundary>
    </StrictMode>,
  );
}
