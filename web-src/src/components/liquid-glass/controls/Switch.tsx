'use client'

// Behaviour (role, keyboard, the hidden input a form reads) comes from UI SDK's switch.
// Needs @ui-sdk/core and @ui-sdk/react.

import { Switch as SwitchControl } from '@ui-sdk/react/switch'
import { useEffect, useId, useRef, useState, type PointerEvent } from 'react'

import { useLiquidGlass } from '../../../lib/visual-mode.ts'
import { bindGlassFocusElevation, type GlassFocusController } from '../glass-elevation'
import { drawTrack, scaleOptics } from './glass/draw'
import { PRESS, pressedLens, saturate, sliderOptics, stepSpring, type Spring } from './glass/physics'
import { useGlassCanvas } from './glass/useGlassCanvas'
import { focusRing, useSyncedState, type Theme } from './shared'

export type SwitchProps = {
  checked?: boolean
  onChange?: (checked: boolean) => void
  label?: string
  ariaLabel?: string
  description?: string
  theme?: Theme
  /** Colour of the track while on: a hex, rgb() or named colour, not a CSS variable. Defaults to the kit's blue. */
  color?: string
  size?: 'sm' | 'md' | 'lg'
  labelSide?: 'left' | 'right'
  disabled?: boolean
  /** Submits with the form around it under this name while on. */
  name?: string
  /** Pressed lens size relative to the resting knob. */
  lensScale?: number
  refraction?: number
  knobBounce?: number
}

// Design units: a 60-unit-tall track with a 51-unit frosted knob (iOS proportions).
const TRACK = { w: 137, h: 60 }
const KNOB = { w: 81, h: 51 }
const PAD = (TRACK.h - KNOB.h) / 2
const MARGIN = { x: 60, top: 50, bottom: 130 }
const heights = { sm: 22, md: 28, lg: 36 }
/** A flick: let go while the knob still moves at least `speed` px per ms (over the last `window` ms), and it goes the way it was flicked. */
const FLICK = { speed: 0.11, window: 80 }

export function Switch({
  checked = false,
  onChange,
  label = 'Notifications',
  ariaLabel,
  description,
  theme,
  color,
  size = 'md',
  labelSide = 'right',
  disabled = false,
  name,
  lensScale = 1.55,
  refraction = 26,
  knobBounce = 0.3,
}: SwitchProps) {
  const id = useId()
  const liquidGlass = useLiquidGlass()
  const [on, setOn] = useSyncedState(checked, onChange)
  const [flatDragPos, setFlatDragPos] = useState<number | null>(null)
  const unit = heights[size] / TRACK.h
  const w = TRACK.w * unit
  const h = TRACK.h * unit
  const travel = TRACK.w - KNOB.w - PAD * 2

  const sim = useRef({
    pos: { x: on ? 1 : 0, v: 0 } as Spring,
    press: { x: 0, v: 0 } as Spring,
    focus: 0,
    pressed: false,
    dragPos: null as number | null,
  })
  const disabledRef = useRef(disabled)
  disabledRef.current = disabled
  const focusCtrlRef = useRef<GlassFocusController | null>(null)
  // One pointer at a time (a second finger changes nothing), and where it has been lately: a flick toggles whatever the knob's place.
  const drag = useRef<{ id: number; startX: number; startPos: number; moved: boolean; trail: { x: number; t: number }[] } | null>(null)
  const pointerToggled = useRef(false)

  const { canvasRef, invalidate } = useGlassCanvas({
    width: (TRACK.w + MARGIN.x * 2) * unit,
    height: (TRACK.h + MARGIN.top + MARGIN.bottom) * unit,
    unit,
    cursorLight: true,
    step(dt, reduced) {
      const s = sim.current
      const target = s.dragPos ?? (on ? 1 : 0)
      if (reduced) {
        s.pos = { x: target, v: 0 }
        s.press = { x: s.pressed ? 1 : 0, v: 0 }
        return false
      }
      // The knob swells into the clear lens while it crosses the track, then settles.
      const travelling = s.dragPos === null && Math.abs(s.pos.x - target) > 0.08
      const a = s.dragPos !== null ? stepSpring(s.pos, target, 40, 1, dt) : stepSpring(s.pos, target, 15, 1 - knobBounce, dt)
      const b = stepSpring(s.press, s.pressed || travelling ? 1 : 0, PRESS.omega, PRESS.zeta, dt)
      return a || b
    },
    draw(bg, _fg, tokens) {
      const s = sim.current
      drawTrack(bg, {
        x: MARGIN.x * unit,
        y: (MARGIN.top + TRACK.h / 2) * unit,
        length: w,
        height: h,
        fillEnd: (MARGIN.x + TRACK.w) * unit,
        track: tokens.track,
        accent: color ?? tokens.accent,
        fillOpacity: saturate(s.pos.x),
      })
      const k = (KNOB.h * lensScale) / 120
      const o = { ...scaleOptics(sliderOptics, k), refraction, cornerRadius: 999 }
      const lens = pressedLens(s.press.x, KNOB, { w: KNOB.w * lensScale, h: KNOB.h * lensScale }, 1, o, s.focus)
      return {
        ...lens,
        x: MARGIN.x + PAD + KNOB.w / 2 + s.pos.x * travel,
        y: MARGIN.top + TRACK.h / 2,
        stretchX: 1,
        stretchY: 1,
        shiftX: 0,
        // The resting knob stays a white pill in both themes.
        frostCenter: '#ffffff',
        frostEdge: '#e9ebef',
      }
    },
  }, liquidGlass)

  useEffect(() => {
    if (!liquidGlass) return
    const ctrlEl = canvasRef.current?.parentElement
    if (!ctrlEl) return
    const ctrl = bindGlassFocusElevation(ctrlEl, {
      isDisabled: () => disabledRef.current || ctrlEl.matches(":disabled, [aria-disabled='true']"),
      onUpdate: (lvl) => {
        sim.current.focus = lvl
        invalidate()
      },
    })
    focusCtrlRef.current = ctrl
    return () => {
      focusCtrlRef.current = null
      ctrl.destroy()
    }
  }, [invalidate, liquidGlass])

  useEffect(() => {
    focusCtrlRef.current?.sync()
  }, [disabled])

  const localX = (e: PointerEvent<HTMLButtonElement>) => e.clientX - e.currentTarget.getBoundingClientRect().left
  const onPointerDown = (e: PointerEvent<HTMLButtonElement>) => {
    if (disabled || e.button !== 0 || drag.current) return
    e.currentTarget.setPointerCapture(e.pointerId)
    sim.current.pressed = true
    drag.current = { id: e.pointerId, startX: localX(e), startPos: on ? 1 : 0, moved: false, trail: [{ x: localX(e), t: e.timeStamp }] }
  }
  const onPointerMove = (e: PointerEvent<HTMLButtonElement>) => {
    const d = drag.current
    if (!d || e.pointerId !== d.id) return
    d.trail.push({ x: localX(e), t: e.timeStamp })
    while (d.trail.length > 2 && e.timeStamp - d.trail[0].t > FLICK.window) d.trail.shift()
    const dx = localX(e) - d.startX
    if (!d.moved && Math.abs(dx) < 3) return
    d.moved = true
    const nextPos = saturate(d.startPos + dx / (travel * unit))
    sim.current.dragPos = nextPos
    if (!liquidGlass) setFlatDragPos(nextPos)
  }
  const onPointerUp = (e: PointerEvent<HTMLButtonElement>) => {
    const d = drag.current
    if (d && e.pointerId !== d.id) return
    drag.current = null
    const s = sim.current
    s.pressed = false
    if (!liquidGlass) setFlatDragPos(null)
    if (!d) return
    // Taken by the browser (a scroll, a system gesture): nothing is toggled.
    if (e.type === 'pointercancel') {
      s.dragPos = null
      return
    }
    const first = d.trail[0]
    const span = e.timeStamp - first.t
    const speed = span > 0 && span <= FLICK.window * 2 ? (localX(e) - first.x) / span : 0
    const next = !d.moved ? !on : Math.abs(speed) >= FLICK.speed ? speed > 0 : (s.dragPos ?? 0) > 0.5
    s.dragPos = null
    pointerToggled.current = true
    setOn(next)
  }

  const flatPos = flatDragPos ?? (on ? 1 : 0)
  const flatInset = 3
  const flatKnobH = Math.max(12, Math.round(h - flatInset * 2))
  const flatKnobW = Math.round(Math.min(w - flatInset * 2 - 4, Math.max(flatKnobH, h * 1.04)))
  const flatTravelPx = Math.max(0, w - flatKnobW - flatInset * 2)

  const control = (
    <SwitchControl
      id={id}
      aria-label={!label ? ariaLabel : undefined}
      checked={on}
      // Pointer presses toggle on pointerup; keyboard and label clicks only arrive here.
      onCheckedChange={(next, details) => {
        if (!pointerToggled.current) return setOn(next)
        pointerToggled.current = false
        details.cancel()
      }}
      disabled={disabled}
      name={name}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      data-flat-switch={!liquidGlass ? '' : undefined}
      className={`relative shrink-0 cursor-pointer touch-none rounded-full disabled:cursor-not-allowed disabled:opacity-40 ${focusRing}`}
      style={{ width: w, height: h }}
    >
      {liquidGlass ? (
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          className="pointer-events-none absolute"
          style={{
            left: -MARGIN.x * unit,
            top: -MARGIN.top * unit,
            width: (TRACK.w + MARGIN.x * 2) * unit,
            height: (TRACK.h + MARGIN.top + MARGIN.bottom) * unit,
          }}
        />
      ) : (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-full border transition-colors duration-150"
          style={{
            backgroundColor: flatPos > 0.5 ? (color ?? 'var(--lg-fg)') : 'var(--lg-muted)',
            borderColor: flatPos > 0.5 ? (color ?? 'var(--lg-fg)') : 'var(--lg-border-strong)',
          }}
        >
          <span
            className="absolute rounded-full border transition-transform duration-150"
            style={{
              top: flatInset - 1,
              left: flatInset - 1,
              width: flatKnobW,
              height: flatKnobH,
              backgroundColor: flatPos > 0.5 ? 'var(--lg-bg)' : 'var(--lg-surface)',
              borderColor: flatPos > 0.5 ? 'transparent' : 'var(--lg-border-strong)',
              transform: `translate3d(${(flatPos * flatTravelPx).toFixed(2)}px, 0, 0)`,
              transition: flatDragPos !== null ? 'none' : undefined,
            }}
          />
        </span>
      )}
    </SwitchControl>
  )

  if (!label) return <span data-theme={theme} className="inline-flex">{control}</span>

  return (
    <div data-theme={theme} className={`inline-flex items-center gap-3 ${labelSide === 'left' ? 'flex-row-reverse' : ''}`}>
      {control}
      <label htmlFor={id} className="relative flex cursor-pointer flex-col select-none">
        <span className="text-[13px] font-medium text-neutral-900 dark:text-white">{label}</span>
        {description && <span className="text-[12px] text-neutral-500">{description}</span>}
      </label>
    </div>
  )
}

export default Switch
