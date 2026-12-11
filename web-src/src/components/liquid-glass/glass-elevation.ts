'use client'

import gsap from 'gsap'
import { useEffect, useRef, type RefObject } from 'react'
import { useLiquidGlass } from '../../lib/visual-mode.ts'

function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

/**
 * Unified Liquid Glass elevation profile: whisper-light contact shadows when unfocused (`0`),
 * smoothly lifted via GSAP to full depth (`1`) on focus, press/drag, or active selection.
 */
export const GLASS_ELEVATION = {
  rest: {
    opacityFactor: 0.16,
    softnessFactor: 0.38,
    offsetFactor: 0.28,
  },
  focus: {
    opacityFactor: 1,
    softnessFactor: 1,
    offsetFactor: 1,
  },
  focusIn: {
    duration: 0.28,
    ease: 'power3.out',
  },
  focusOut: {
    duration: 0.36,
    ease: 'power2.out',
  },
} as const

export interface GlassShadowScale {
  opacity: number
  softness: number
  offset: number
}

/** Computes rest-to-focus shadow multipliers for WebGL2 liquid glass layers. */
export function glassShadowScale(elevation: number): GlassShadowScale {
  const t = clamp01(elevation)
  return {
    opacity: lerp(GLASS_ELEVATION.rest.opacityFactor, GLASS_ELEVATION.focus.opacityFactor, t),
    softness: lerp(GLASS_ELEVATION.rest.softnessFactor, GLASS_ELEVATION.focus.softnessFactor, t),
    offset: lerp(GLASS_ELEVATION.rest.offsetFactor, GLASS_ELEVATION.focus.offsetFactor, t),
  }
}

/** Checks prefers-reduced-motion safely across browser and Node test environments. */
export function isGlassReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

export interface GlassFocusTarget {
  addEventListener(type: string, listener: (ev: any) => void): void
  removeEventListener(type: string, listener: (ev: any) => void): void
  contains?: (node: any) => boolean
}

export interface BindGlassFocusOptions {
  active?: boolean
  isDisabled?: () => boolean
  reducedMotion?: () => boolean
  onUpdate: (level: number) => void
}

export interface GlassFocusController {
  readonly level: number
  setActive(active: boolean): void
  sync(): void
  destroy(): void
}

/**
 * Binds `focusin` / `focusout` elevation transitions on a DOM or synthetic target using GSAP,
 * guarding compound internal focus moves via `target.contains(relatedTarget)`.
 */
export function bindGlassFocusElevation(
  target: GlassFocusTarget,
  options: BindGlassFocusOptions,
): GlassFocusController {
  const initiallyFocused =
    typeof document !== 'undefined' &&
    !!document.activeElement &&
    typeof target.contains === 'function' &&
    target.contains(document.activeElement) &&
    !options.isDisabled?.()

  let hasFocus = initiallyFocused
  let isActive = Boolean(options.active)
  const state = { level: hasFocus || isActive ? 1 : 0 }
  let lastEmitted = state.level
  let goal = state.level
  let tween: gsap.core.Tween | null = null
  let destroyed = false

  options.onUpdate(state.level)

  const emitLevel = (lvl: number) => {
    if (destroyed || lvl === lastEmitted) return
    lastEmitted = lvl
    options.onUpdate(lvl)
  }

  const animateTo = (elevated: boolean) => {
    if (destroyed) return
    const next = elevated ? 1 : 0
    if (next === goal && (tween || Math.abs(state.level - next) < 1e-4)) return
    goal = next

    const reduced = options.reducedMotion ? options.reducedMotion() : isGlassReducedMotion()
    if (reduced || Math.abs(state.level - next) < 1e-4) {
      tween?.kill()
      tween = null
      state.level = next
      emitLevel(next)
      return
    }

    tween?.kill()
    const timing = elevated ? GLASS_ELEVATION.focusIn : GLASS_ELEVATION.focusOut
    tween = gsap.to(state, {
      level: next,
      duration: timing.duration,
      ease: timing.ease,
      overwrite: 'auto',
      onUpdate: () => emitLevel(state.level),
      onComplete: () => {
        tween = null
        emitLevel(next)
      },
    })
  }

  const onFocusIn = () => {
    if (options.isDisabled?.()) return
    hasFocus = true
    animateTo(true)
  }

  const onFocusOut = (ev: { relatedTarget?: unknown }) => {
    if (ev?.relatedTarget && typeof target.contains === 'function' && target.contains(ev.relatedTarget)) {
      return
    }
    hasFocus = false
    animateTo(isActive)
  }

  target.addEventListener('focusin', onFocusIn)
  target.addEventListener('focusout', onFocusOut)

  return {
    get level() {
      return state.level
    },
    setActive(nextActive: boolean) {
      isActive = Boolean(nextActive)
      animateTo((hasFocus && !options.isDisabled?.()) || isActive)
    },
    sync() {
      animateTo((hasFocus && !options.isDisabled?.()) || isActive)
    },
    destroy() {
      if (destroyed) return
      destroyed = true
      target.removeEventListener('focusin', onFocusIn)
      target.removeEventListener('focusout', onFocusOut)
      tween?.kill()
      tween = null
      gsap.killTweensOf(state)
    },
  }
}

export interface UseGlassFocusElevationOptions {
  resolveHost?: (el: HTMLElement) => HTMLElement | null
  active?: boolean
  disabled?: boolean
  cssVar?: string
  onUpdate?: (level: number) => void
}

/**
 * React hook driving `--glass-elev` (`0..1`) via GSAP on focus or `active` state changes.
 */
export function useGlassFocusElevation(
  ref: RefObject<HTMLElement | null>,
  options?: UseGlassFocusElevationOptions,
) {
  const liquidGlass = useLiquidGlass()
  const cssVar = options?.cssVar ?? '--glass-elev'
  const active = Boolean(options?.active)
  const disabled = Boolean(options?.disabled) || !liquidGlass

  const resolveHostRef = useRef(options?.resolveHost)
  resolveHostRef.current = options?.resolveHost
  const onUpdateRef = useRef(options?.onUpdate)
  onUpdateRef.current = options?.onUpdate
  const activeRef = useRef(active)
  activeRef.current = active
  const disabledRef = useRef(disabled)
  disabledRef.current = disabled
  const ctrlRef = useRef<GlassFocusController | null>(null)

  useEffect(() => {
    const el = ref.current
    const host = el ? (resolveHostRef.current ? resolveHostRef.current(el) : el) : null
    if (!host) return
    if (!liquidGlass) {
      host.style.removeProperty(cssVar)
      return
    }

    const ctrl = bindGlassFocusElevation(host, {
      active: activeRef.current,
      isDisabled: () =>
        disabledRef.current || host.matches(":disabled, [aria-disabled='true']"),
      onUpdate: (level) => {
        host.style.setProperty(cssVar, level.toFixed(4))
        onUpdateRef.current?.(level)
      },
    })
    ctrlRef.current = ctrl

    return () => {
      ctrlRef.current = null
      ctrl.destroy()
      host.style.removeProperty(cssVar)
    }
  }, [ref, cssVar, liquidGlass])

  useEffect(() => {
    ctrlRef.current?.setActive(active)
  }, [active])

  useEffect(() => {
    ctrlRef.current?.sync()
  }, [disabled])
}
