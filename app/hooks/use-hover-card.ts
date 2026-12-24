"use client"

import { useCallback, useEffect, useRef } from "react"

const SHOW_DELAY_MS = 150
// Short grace period before hiding, so the pointer can travel from the marker onto the card
const HIDE_DELAY_MS = 250

// Timing for a marker's hover card, shared by the 3D globe and the flat map
export function useHoverCard(onHover: (id: string | null) => void) {
  const showTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const hideTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => () => {
    clearTimeout(showTimer.current)
    clearTimeout(hideTimer.current)
  }, [])

  const cancelHide = useCallback(() => clearTimeout(hideTimer.current), [])
  const scheduleHide = useCallback(() => {
    clearTimeout(showTimer.current)
    clearTimeout(hideTimer.current)
    hideTimer.current = setTimeout(() => onHover(null), HIDE_DELAY_MS)
  }, [onHover])
  const scheduleShow = useCallback((id: string) => {
    clearTimeout(hideTimer.current)
    clearTimeout(showTimer.current)
    showTimer.current = setTimeout(() => onHover(id), SHOW_DELAY_MS)
  }, [onHover])

  return { scheduleShow, scheduleHide, cancelHide }
}
