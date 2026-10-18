"use client"

import { useEffect, useRef } from "react"

import { cn } from "@workspace/ui/lib/utils"

const SPACING = 18
const BASE_RADIUS = 1.1
const REST_ALPHA = 0.35
const MAX_ALPHA = 0.9
const R = 140
const R_SQ = R * R
const A = 28
const RING_RADIUS = R / 2
const RING_ALPHA = 0.08
const CURSOR_LERP = 0.12
const FADE_OUT_MS = 600
const IDLE_DELAY_MS = 2000
const DARK_RGB = "52, 211, 153"
const LIGHT_RGB = "5, 150, 105"

interface SpacetimeDotsProps {
  className?: string
}

/**
 * Interactive canvas background for auth screens.
 * Displays an emerald dot grid that curves around the mouse cursor like a gravity well in space-time.
 */
export function SpacetimeDots({ className }: SpacetimeDotsProps = {}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    const ctx = canvas.getContext("2d")
    if (!ctx) return

    let currentWidth = 0
    let currentHeight = 0
    let currentDpr = 1
    let rafId: number | null = null
    let lastTime = 0
    let targetStrength = 0
    let easedStrength = 0
    let hasPointer = false
    let idleTimer: number | null = null

    const targetPos = { x: 0, y: 0 }
    const easedPos = { x: 0, y: 0 }

    const getIsDark = (): boolean => {
      if (typeof document === "undefined") return false
      return document.documentElement.classList.contains("dark")
    }

    let isDark = getIsDark()

    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)")
    let prefersReducedMotion = motionQuery.matches

    const draw = (wellX: number, wellY: number, rawStrength: number) => {
      if (currentWidth <= 0 || currentHeight <= 0) return

      const strength = prefersReducedMotion ? 0 : rawStrength
      const colorRgb = isDark ? DARK_RGB : LIGHT_RGB

      ctx.setTransform(currentDpr, 0, 0, currentDpr, 0, 0)
      ctx.clearRect(0, 0, currentWidth + 1, currentHeight + 1)

      // Draw faint ring around the well to suggest curvature
      if (strength > 0.005) {
        const ringAlpha = (RING_ALPHA * strength).toFixed(3)
        ctx.beginPath()
        ctx.arc(wellX, wellY, RING_RADIUS, 0, Math.PI * 2)
        ctx.strokeStyle = `rgba(${colorRgb}, ${ringAlpha})`
        ctx.lineWidth = 1
        ctx.stroke()
      }

      // Rest / static grid optimization
      if (strength <= 0.001) {
        ctx.fillStyle = `rgba(${colorRgb}, ${REST_ALPHA})`
        ctx.beginPath()
        for (let x = 0; x <= currentWidth; x += SPACING) {
          for (let y = 0; y <= currentHeight; y += SPACING) {
            ctx.moveTo(x + BASE_RADIUS, y)
            ctx.arc(x, y, BASE_RADIUS, 0, Math.PI * 2)
          }
        }
        ctx.fill()
        return
      }

      // Active gravity well:
      // Group unaffected dots into a single batch, draw warped dots individually
      ctx.fillStyle = `rgba(${colorRgb}, ${REST_ALPHA})`
      ctx.beginPath()

      const affectedDots: Array<{ x: number; y: number; r: number; a: number }> = []

      for (let x = 0; x <= currentWidth; x += SPACING) {
        for (let y = 0; y <= currentHeight; y += SPACING) {
          const vx = wellX - x
          const vy = wellY - y
          const d2 = vx * vx + vy * vy
          const factor = R_SQ / (d2 + R_SQ)
          const effFactor = factor * strength

          if (effFactor < 0.01) {
            ctx.moveTo(x + BASE_RADIUS, y)
            ctx.arc(x, y, BASE_RADIUS, 0, Math.PI * 2)
          } else {
            const d = Math.sqrt(d2)
            let px = x
            let py = y
            if (d > 0.0001) {
              const rawDisp = strength * A * factor
              const disp = Math.min(rawDisp, 0.85 * d)
              px += (vx / d) * disp
              py += (vy / d) * disp
            }
            const radius = BASE_RADIUS * (1 + 1.4 * effFactor)
            const alpha = REST_ALPHA + (MAX_ALPHA - REST_ALPHA) * effFactor
            affectedDots.push({ x: px, y: py, r: radius, a: alpha })
          }
        }
      }
      ctx.fill()

      for (const dot of affectedDots) {
        ctx.beginPath()
        ctx.arc(dot.x, dot.y, dot.r, 0, Math.PI * 2)
        ctx.fillStyle = `rgba(${colorRgb}, ${dot.a.toFixed(3)})`
        ctx.fill()
      }
    }

    const tick = (now: number) => {
      if (lastTime === 0) {
        lastTime = now
      }
      const dt = Math.min(now - lastTime, 100)
      lastTime = now

      // Eased strength
      if (targetStrength > easedStrength) {
        easedStrength = Math.min(targetStrength, easedStrength + dt / 200)
      } else if (targetStrength < easedStrength) {
        easedStrength = Math.max(targetStrength, easedStrength - dt / FADE_OUT_MS)
      }

      // Eased cursor position
      const dx = targetPos.x - easedPos.x
      const dy = targetPos.y - easedPos.y
      const dist = Math.hypot(dx, dy)

      if (dist < 0.1) {
        easedPos.x = targetPos.x
        easedPos.y = targetPos.y
      } else {
        const lerpFactor = 1 - Math.pow(1 - CURSOR_LERP, dt / 16.67)
        easedPos.x += dx * lerpFactor
        easedPos.y += dy * lerpFactor
      }

      draw(easedPos.x, easedPos.y, easedStrength)

      // Stop loop when settled
      const isStrengthSettled = Math.abs(targetStrength - easedStrength) < 0.001
      const isCursorSettled =
        targetStrength === 0 || Math.hypot(targetPos.x - easedPos.x, targetPos.y - easedPos.y) < 0.1

      if (isStrengthSettled && isCursorSettled) {
        easedStrength = targetStrength
        if (targetStrength === 0) {
          easedStrength = 0
        } else {
          easedPos.x = targetPos.x
          easedPos.y = targetPos.y
        }
        draw(easedPos.x, easedPos.y, easedStrength)
        rafId = null
        lastTime = 0
        return
      }

      rafId = requestAnimationFrame(tick)
    }

    const startLoop = () => {
      if (prefersReducedMotion) return
      if (rafId === null) {
        lastTime = 0
        rafId = requestAnimationFrame(tick)
      }
    }

    const updateSize = (width: number, height: number) => {
      if (width <= 0 || height <= 0) return
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      if (width === currentWidth && height === currentHeight && dpr === currentDpr) {
        return
      }

      currentWidth = width
      currentHeight = height
      currentDpr = dpr

      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)

      draw(easedPos.x, easedPos.y, easedStrength)
    }

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.target === canvas) {
          const { width, height } = entry.contentRect
          updateSize(Math.floor(width), Math.floor(height))
        }
      }
    })
    resizeObserver.observe(canvas)

    // Initial size probe if already laid out
    const initialRect = canvas.getBoundingClientRect()
    if (initialRect.width > 0 && initialRect.height > 0) {
      updateSize(Math.floor(initialRect.width), Math.floor(initialRect.height))
    }

    const handlePointerMove = (e: PointerEvent) => {
      if (e.pointerType && e.pointerType !== "mouse" && e.pointerType !== "pen") {
        return
      }
      if (prefersReducedMotion) {
        return
      }

      const rect = canvas.getBoundingClientRect()
      targetPos.x = e.clientX - rect.left
      targetPos.y = e.clientY - rect.top
      targetStrength = 1

      if (!hasPointer || easedStrength <= 0.001) {
        hasPointer = true
        easedPos.x = targetPos.x
        easedPos.y = targetPos.y
      }

      if (idleTimer !== null) {
        window.clearTimeout(idleTimer)
      }
      idleTimer = window.setTimeout(() => {
        targetStrength = 0
        idleTimer = null
        startLoop()
      }, IDLE_DELAY_MS)

      startLoop()
    }

    const handlePointerLeave = () => {
      targetStrength = 0
      if (idleTimer !== null) {
        window.clearTimeout(idleTimer)
        idleTimer = null
      }
      startLoop()
    }

    const handleVisibilityChange = () => {
      if (document.hidden) {
        handlePointerLeave()
      }
    }

    const themeObserver = new MutationObserver(() => {
      const currentIsDark = getIsDark()
      if (currentIsDark !== isDark) {
        isDark = currentIsDark
        draw(easedPos.x, easedPos.y, easedStrength)
      }
    })
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    })

    const schemeQuery = window.matchMedia("(prefers-color-scheme: dark)")
    const handleSchemeChange = () => {
      const currentIsDark = getIsDark()
      if (currentIsDark !== isDark) {
        isDark = currentIsDark
        draw(easedPos.x, easedPos.y, easedStrength)
      }
    }
    schemeQuery.addEventListener("change", handleSchemeChange)

    const handleMotionChange = (e: MediaQueryListEvent) => {
      prefersReducedMotion = e.matches
      if (prefersReducedMotion) {
        if (rafId !== null) {
          cancelAnimationFrame(rafId)
          rafId = null
        }
        if (idleTimer !== null) {
          window.clearTimeout(idleTimer)
          idleTimer = null
        }
        targetStrength = 0
        easedStrength = 0
        draw(0, 0, 0)
      }
    }
    motionQuery.addEventListener("change", handleMotionChange)

    window.addEventListener("pointermove", handlePointerMove)
    document.documentElement.addEventListener("mouseleave", handlePointerLeave)
    window.addEventListener("blur", handlePointerLeave)
    document.addEventListener("visibilitychange", handleVisibilityChange)

    return () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId)
      }
      if (idleTimer !== null) {
        window.clearTimeout(idleTimer)
      }
      resizeObserver.disconnect()
      themeObserver.disconnect()
      schemeQuery.removeEventListener("change", handleSchemeChange)
      motionQuery.removeEventListener("change", handleMotionChange)
      window.removeEventListener("pointermove", handlePointerMove)
      document.documentElement.removeEventListener("mouseleave", handlePointerLeave)
      window.removeEventListener("blur", handlePointerLeave)
      document.removeEventListener("visibilitychange", handleVisibilityChange)
    }
  }, [])

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={cn(
        "pointer-events-none absolute inset-0 size-full [mask-image:radial-gradient(700px_circle_at_center,white,transparent)]",
        className
      )}
    />
  )
}
