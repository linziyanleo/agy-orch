import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import { App, AppErrorBoundary } from "./App";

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
