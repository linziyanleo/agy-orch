import assert from "node:assert/strict";
import test from "node:test";
import gsap from "../web-src/node_modules/gsap/index.js";
import {
  GLASS_ELEVATION,
  bindGlassFocusElevation,
  glassShadowScale,
} from "../web-src/src/components/liquid-glass/glass-elevation.ts";

function createMockTarget(containedChildren = new Set<unknown>()) {
  const listeners = new Map<string, Set<(ev: any) => void>>();
  return {
    addEventListener(type: string, fn: (ev: any) => void) {
      let set = listeners.get(type);
      if (!set) listeners.set(type, (set = new Set()));
      set.add(fn);
    },
    removeEventListener(type: string, fn: (ev: any) => void) {
      listeners.get(type)?.delete(fn);
    },
    contains(node: unknown) {
      return containedChildren.has(node);
    },
    emit(type: string, ev: any = {}) {
      for (const fn of listeners.get(type) ?? []) fn(ev);
    },
    listenerCount(type: string) {
      return listeners.get(type)?.size ?? 0;
    },
  };
}

async function waitFor(predicate: () => boolean, timeoutMs = 1500) {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) {
      throw new Error(`Timed out after ${timeoutMs}ms waiting for GSAP tween condition`);
    }
    await new Promise((resolve) => setTimeout(resolve, 16));
  }
}

test("glassShadowScale lightens resting shadows and interpolates monotonically to focus", () => {
  const rest = glassShadowScale(0);
  assert.equal(rest.opacity, GLASS_ELEVATION.rest.opacityFactor);
  assert.ok(rest.opacity < 0.25);
  assert.equal(rest.softness, GLASS_ELEVATION.rest.softnessFactor);
  assert.equal(rest.offset, GLASS_ELEVATION.rest.offsetFactor);

  assert.deepEqual(glassShadowScale(-1), rest);

  const focus = glassShadowScale(1);
  assert.deepEqual(focus, {
    opacity: GLASS_ELEVATION.focus.opacityFactor,
    softness: GLASS_ELEVATION.focus.softnessFactor,
    offset: GLASS_ELEVATION.focus.offsetFactor,
  });
  assert.deepEqual(glassShadowScale(2), focus);

  const mid = glassShadowScale(0.5);
  assert.ok(mid.opacity > rest.opacity && mid.opacity < focus.opacity);
  assert.ok(mid.softness > rest.softness && mid.softness < focus.softness);
  assert.ok(mid.offset > rest.offset && mid.offset < focus.offset);
});

test("bindGlassFocusElevation animates smoothly via GSAP on focus/blur and guards compound children", async (t) => {
  const innerButton = { id: "clear-droplet" };
  const target = createMockTarget(new Set([innerButton]));
  const updates: number[] = [];

  const ctrl = bindGlassFocusElevation(target, {
    reducedMotion: () => false,
    onUpdate: (lvl) => updates.push(lvl),
  });
  t.after(() => {
    ctrl.destroy();
    gsap.ticker.sleep();
  });

  // Unfocused initial state starts at rest (0)
  assert.equal(ctrl.level, 0);
  assert.equal(updates[0], 0);
  assert.equal(target.listenerCount("focusin"), 1);
  assert.equal(target.listenerCount("focusout"), 1);

  // Focusing smoothly tweens from 0 -> 1 through intermediate frames
  updates.length = 0;
  target.emit("focusin");
  await waitFor(() => ctrl.level === 1);
  assert.equal(ctrl.level, 1);
  assert.ok(
    updates.some((v) => v > 0.01 && v < 0.99),
    `Expected smooth intermediate GSAP values during focusin, got: ${updates.join(", ")}`,
  );

  // Moving focus to an internal compound child must NOT drop elevation
  await new Promise((resolve) => setTimeout(resolve, 30));
  updates.length = 0;
  target.emit("focusout", { relatedTarget: innerButton });
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.equal(ctrl.level, 1);
  assert.equal(updates.length, 0);

  // Moving focus outside smoothly tweens from 1 -> 0 through intermediate frames
  updates.length = 0;
  target.emit("focusout", { relatedTarget: { id: "outside" } });
  await waitFor(() => ctrl.level === 0);
  assert.equal(ctrl.level, 0);
  assert.ok(
    updates.some((v) => v > 0.01 && v < 0.99),
    `Expected smooth intermediate GSAP values during focusout, got: ${updates.join(", ")}`,
  );

  ctrl.destroy();
  assert.equal(target.listenerCount("focusin"), 0);
  assert.equal(target.listenerCount("focusout"), 0);
});

test("bindGlassFocusElevation snaps synchronously when reducedMotion is enabled and tracks active state", (t) => {
  const target = createMockTarget();
  const updates: number[] = [];
  const ctrl = bindGlassFocusElevation(target, {
    reducedMotion: () => true,
    onUpdate: (lvl) => updates.push(lvl),
  });
  t.after(() => {
    ctrl.destroy();
    gsap.ticker.sleep();
  });

  assert.equal(ctrl.level, 0);
  target.emit("focusin");
  assert.equal(ctrl.level, 1);
  assert.equal(updates.at(-1), 1);

  target.emit("focusout", { relatedTarget: null });
  assert.equal(ctrl.level, 0);
  assert.equal(updates.at(-1), 0);

  ctrl.setActive(true);
  assert.equal(ctrl.level, 1);
  ctrl.setActive(false);
  assert.equal(ctrl.level, 0);
});
