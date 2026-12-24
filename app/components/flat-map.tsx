"use client"

// Flat (equirectangular) view of the same sightings as the 3D globe, for browsers that
// can't run WebGL. Plain SVG and HTML: x is longitude, y is latitude, both in degrees.

import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react"
import { landDots } from "@/app/lib/land"
import type { SpeciesMarker } from "@/app/hooks/use-species-markers"
import { useHoverCard } from "@/app/hooks/use-hover-card"
import { HotspotTooltip } from "./hotspot-tooltip"

export interface FlatMapHandle {
  focusOn: (lat: number, lng: number) => void
  // Factor above 1 zooms in
  zoomBy: (factor: number) => void
  reset: () => void
}

interface FlatMapProps {
  markers: SpeciesMarker[]
  selectedHotspot: string | null
  hoveredHotspot: string | null
  onHotspotClick: (id: string) => void
  onHotspotHover: (id: string | null) => void
  // Whether the map is bigger than its frame, so there's somewhere to drag to
  onZoomedChange?: (zoomed: boolean) => void
}

// Map centre in degrees; zoom 1 fits the whole world
interface View {
  lng: number
  lat: number
  zoom: number
}

const WORLD: View = { lng: 0, lat: 0, zoom: 1 }
const MAX_ZOOM = 12
const FOCUS_ZOOM = 2.5
const DRAG_THRESHOLD = 4 // pixels of movement before a press counts as a drag
const LAND_STEP = 1.4
// The polar regions are hard to recognise once a flat map has stretched them
const PLACE_LABELS = [
  { name: "Arctic", lat: 85, lng: 20 },
  { name: "Antarctica", lat: -80, lng: 20 },
]

const clamp = (value: number, limit: number) => Math.min(limit, Math.max(-limit, value))

export const FlatMap = forwardRef<FlatMapHandle, FlatMapProps>(function FlatMap(
  { markers, selectedHotspot, hoveredHotspot, onHotspotClick, onHotspotHover, onZoomedChange },
  ref,
) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [view, setView] = useState(WORLD)
  // Latest values for event handlers and animation frames, which outlive a render
  const sizeRef = useRef(size)
  const viewRef = useRef(view)
  const animationRef = useRef(0)
  const { scheduleShow, scheduleHide, cancelHide } = useHoverCard(onHotspotHover)

  // Tolerance because the zoom animation can land a rounding error above 1
  const zoomed = view.zoom > 1.001
  useEffect(() => onZoomedChange?.(zoomed), [zoomed, onZoomedChange])

  // Pixels per degree
  const scaleAt = (zoom: number, { width, height } = sizeRef.current) => Math.min(width / 360, height / 180) * zoom

  // Keep the map filling the frame when it's bigger than it, and centred when it's smaller
  const applyView = useCallback((next: View) => {
    const { width, height } = sizeRef.current
    const zoom = Math.min(MAX_ZOOM, Math.max(1, next.zoom))
    const scale = scaleAt(zoom)
    if (!scale) return
    const clamped = {
      zoom,
      lng: clamp(next.lng, Math.max(0, 180 - width / 2 / scale)),
      lat: clamp(next.lat, Math.max(0, 90 - height / 2 / scale)),
    }
    viewRef.current = clamped
    setView(clamped)
  }, [])

  const animateTo = useCallback((target: View) => {
    cancelAnimationFrame(animationRef.current)
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      applyView(target)
      return
    }
    const from = viewRef.current
    const start = performance.now()
    const step = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - start) / 500))
      const eased = 1 - Math.pow(1 - t, 3)
      applyView({
        lng: from.lng + (target.lng - from.lng) * eased,
        lat: from.lat + (target.lat - from.lat) * eased,
        zoom: from.zoom + (target.zoom - from.zoom) * eased,
      })
      if (t < 1) animationRef.current = requestAnimationFrame(step)
    }
    animationRef.current = requestAnimationFrame(step)
  }, [applyView])

  // Zoom while keeping the place under (clientX, clientY) where it is
  const zoomAt = useCallback((clientX: number, clientY: number, factor: number) => {
    const rect = containerRef.current?.getBoundingClientRect()
    if (!rect) return
    cancelAnimationFrame(animationRef.current)
    const { lng, lat, zoom } = viewRef.current
    const nextZoom = Math.min(MAX_ZOOM, Math.max(1, zoom * factor))
    const dx = clientX - rect.left - rect.width / 2
    const dy = clientY - rect.top - rect.height / 2
    const shift = 1 / scaleAt(zoom) - 1 / scaleAt(nextZoom)
    applyView({ lng: lng + dx * shift, lat: lat - dy * shift, zoom: nextZoom })
  }, [applyView])

  useImperativeHandle(ref, () => ({
    focusOn: (lat, lng) => animateTo({ lat, lng, zoom: Math.max(viewRef.current.zoom, FOCUS_ZOOM) }),
    zoomBy: (factor) => {
      const { lat, lng, zoom } = viewRef.current
      animateTo({ lat, lng, zoom: Math.min(MAX_ZOOM, Math.max(1, zoom * factor)) })
    },
    reset: () => animateTo(WORLD),
  }), [animateTo])

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const observer = new ResizeObserver(() => {
      sizeRef.current = { width: container.clientWidth, height: container.clientHeight }
      setSize(sizeRef.current)
      applyView(viewRef.current)
    })
    observer.observe(container)

    // Attached by hand because React's wheel listener is passive and can't stop page scroll
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      // Trackpad pinches arrive as small ctrl+wheel steps
      const pixels = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? e.deltaY * 16 : e.deltaY
      zoomAt(e.clientX, e.clientY, Math.exp(-pixels * (e.ctrlKey ? 0.01 : 0.002)))
    }
    container.addEventListener("wheel", onWheel, { passive: false })
    return () => {
      observer.disconnect()
      container.removeEventListener("wheel", onWheel)
      cancelAnimationFrame(animationRef.current)
    }
  }, [applyView, zoomAt])

  // One pointer drags, two pinch
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const pressRef = useRef({ x: 0, y: 0, dragged: false })

  const handlePointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === "mouse" && e.button !== 0) return
    cancelAnimationFrame(animationRef.current)
    if (pointers.current.size === 0) pressRef.current = { x: e.clientX, y: e.clientY, dragged: false }
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
  }

  const handlePointerMove = (e: React.PointerEvent) => {
    const previous = pointers.current.get(e.pointerId)
    if (!previous) return
    const press = pressRef.current
    if (!press.dragged) {
      const moved = Math.hypot(e.clientX - press.x, e.clientY - press.y)
      if (pointers.current.size === 1 && moved < DRAG_THRESHOLD) return
      press.dragged = true
    }
    // Capture only once dragging, so a plain click still lands on the marker
    containerRef.current?.setPointerCapture(e.pointerId)

    const other = [...pointers.current].find(([id]) => id !== e.pointerId)?.[1]
    const current = { x: e.clientX, y: e.clientY }
    pointers.current.set(e.pointerId, current)
    if (other) {
      const before = Math.hypot(previous.x - other.x, previous.y - other.y)
      const after = Math.hypot(current.x - other.x, current.y - other.y)
      if (before > 0) zoomAt((current.x + other.x) / 2, (current.y + other.y) / 2, after / before)
      return
    }
    const { lng, lat, zoom } = viewRef.current
    const scale = scaleAt(zoom)
    applyView({ zoom, lng: lng - (current.x - previous.x) / scale, lat: lat + (current.y - previous.y) / scale })
  }

  const handlePointerEnd = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId)
  }

  // Marker whose card was opened by keyboard focus. Losing focus closes only that card: a
  // tapped marker keeps focus too, and its late blur would dismiss a card opened since
  const focusShownRef = useRef<string | null>(null)

  const landPath = useMemo(
    // Zero-length strokes with round caps draw as dots, keeping all the land in one element
    () => landDots(LAND_STEP, true).map(({ lat, lng }) => `M${lng.toFixed(2)} ${(-lat).toFixed(2)}h0`).join(""),
    [],
  )

  const scale = scaleAt(view.zoom, size)
  const toScreen = (lat: number, lng: number) => ({
    left: size.width / 2 + (lng - view.lng) * scale,
    top: size.height / 2 - (lat - view.lat) * scale,
  })
  // Critically endangered markers go last, so they sit on top of any they overlap
  const ordered = useMemo(() => [...markers].sort((a, b) => Number(a.critical) - Number(b.critical)), [markers])
  const hovered = hoveredHotspot ? markers.find((m) => m.id === hoveredHotspot) : undefined

  return (
    <div
      ref={containerRef}
      role="group"
      aria-label="World map of species sightings"
      // `clip` rather than `hidden`: focusing an off-screen marker must not scroll the map
      className={`absolute inset-0 overflow-clip touch-none select-none ${zoomed ? "cursor-grab active:cursor-grabbing" : ""}`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      onPointerLeave={handlePointerEnd}
      // Tapping empty map dismisses the marker card (touch has no "pointer leave")
      onClick={() => {
        if (!pressRef.current.dragged) onHotspotHover(null)
      }}
    >
      {scale > 0 && (
        <>
          <svg width={size.width} height={size.height} className="absolute inset-0" aria-hidden>
            <g transform={`translate(${size.width / 2} ${size.height / 2}) scale(${scale}) translate(${-view.lng} ${view.lat})`}>
              <rect x={-180} y={-90} width={360} height={180} fill="#0c3442" />
              {/* Latitude and longitude every 30 degrees, with the equator and prime meridian brighter */}
              <g stroke="#5ab4c8" fill="none">
                {Array.from({ length: 11 }, (_, i) => i * 30 - 150).map((lng) => (
                  <path key={`lng${lng}`} d={`M${lng} -90V90`} strokeWidth={1} vectorEffect="non-scaling-stroke" opacity={lng === 0 ? 0.35 : 0.12} />
                ))}
                {Array.from({ length: 5 }, (_, i) => i * 30 - 60).map((lat) => (
                  <path key={`lat${lat}`} d={`M-180 ${lat}H180`} strokeWidth={1} vectorEffect="non-scaling-stroke" opacity={lat === 0 ? 0.35 : 0.12} />
                ))}
              </g>
              <path d={landPath} stroke="#8ff0c4" strokeWidth={0.85} strokeLinecap="round" fill="none" />
            </g>
          </svg>

          {PLACE_LABELS.map(({ name, lat, lng }) => (
            <span
              key={name}
              style={toScreen(lat, lng)}
              className="absolute -translate-x-1/2 -translate-y-1/2 pointer-events-none rounded bg-[#0c3442]/85 px-1.5 text-[11px] leading-4 text-frost"
            >
              {name}
            </span>
          ))}

          {ordered.map((marker) => {
            const isSelected = selectedHotspot === marker.id
            return (
              <button
                key={marker.id}
                type="button"
                aria-label={marker.critical ? `${marker.name}, critically endangered` : marker.name}
                aria-pressed={isSelected}
                style={toScreen(marker.lat, marker.lng)}
                className="group absolute -translate-x-1/2 -translate-y-1/2 flex h-6 w-6 items-center justify-center rounded-full pointer-coarse:h-10 pointer-coarse:w-10 focus-visible:outline-2 focus-visible:outline-frost"
                onClick={(e) => {
                  e.stopPropagation()
                  onHotspotClick(marker.id)
                }}
                // Hover preview is mouse/pen only: on touch, a tap opens the profile
                onPointerEnter={(e) => {
                  if (e.pointerType !== "touch" && pointers.current.size === 0) scheduleShow(marker.id)
                }}
                onPointerLeave={(e) => {
                  if (e.pointerType !== "touch") scheduleHide()
                }}
                onFocus={(e) => {
                  if (!e.currentTarget.matches(":focus-visible")) return
                  const { left, top } = toScreen(marker.lat, marker.lng)
                  if (left < 0 || top < 0 || left > size.width || top > size.height) {
                    animateTo({ ...viewRef.current, lat: marker.lat, lng: marker.lng })
                  }
                  focusShownRef.current = marker.id
                  scheduleShow(marker.id)
                }}
                onBlur={() => {
                  if (focusShownRef.current !== marker.id) return
                  focusShownRef.current = null
                  scheduleHide()
                }}
              >
                {marker.critical && (
                  <span
                    className="absolute h-3 w-3 rounded-full animate-ping motion-reduce:animate-none pointer-coarse:h-4 pointer-coarse:w-4"
                    style={{ background: marker.color }}
                    aria-hidden
                  />
                )}
                <span
                  className={`relative h-2.5 w-2.5 rounded-full ring-frost ring-offset-2 ring-offset-night pointer-coarse:h-4 pointer-coarse:w-4 ${
                    isSelected ? "ring-2" : "group-hover:ring-2"
                  }`}
                  style={{ background: marker.color }}
                  aria-hidden
                />
              </button>
            )
          })}

          {hovered && (
            <div
              className="absolute z-20 cursor-auto"
              style={toScreen(hovered.lat, hovered.lng)}
              onPointerEnter={cancelHide}
              onPointerLeave={scheduleHide}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
            >
              <HotspotTooltip hotspotId={hovered.id} />
            </div>
          )}
        </>
      )}
    </div>
  )
})
