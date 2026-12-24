"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { useFrame, type ThreeEvent } from "@react-three/fiber"
import * as THREE from "three"
import { badgeCanvas, type AnimalKind } from "@/app/lib/animal-art"

interface HotspotProps {
  position: [number, number, number]
  color: string
  kind: AnimalKind
  // Critically endangered markers pulse; the rest hold still so the red ones stand out
  critical?: boolean
  isSelected: boolean
  onClick: () => void
  onPointerOver: () => void
  onPointerOut: () => void
}

export const BADGE_SIZE = 0.24
export const TOUCH_BADGE_SCALE = 1.35
const START_DISTANCE = 30 // camera distance the sizes above are meant for

// Touch devices get larger markers
function useIsTouchDevice() {
  const [isTouch, setIsTouch] = useState(false)

  useEffect(() => {
    const query = window.matchMedia("(pointer: coarse)")
    setIsTouch(query.matches)
    const onChange = (e: MediaQueryListEvent) => setIsTouch(e.matches)
    query.addEventListener("change", onChange)
    return () => query.removeEventListener("change", onChange)
  }, [])

  return isTouch
}

const worldPosition = new THREE.Vector3()

export function Hotspot({ position, color, kind, critical = false, isSelected, onClick, onPointerOver, onPointerOut }: HotspotProps) {
  const groupRef = useRef<THREE.Group>(null)
  const pulseRef = useRef<THREE.Sprite>(null)
  const [isHovered, setIsHovered] = useState(false)
  const isTouch = useIsTouchDevice()
  const size = BADGE_SIZE * (isTouch ? TOUCH_BADGE_SCALE : 1) * (isSelected ? 1.45 : isHovered ? 1.2 : 1)

  const texture = useMemo(() => {
    const badge = new THREE.CanvasTexture(badgeCanvas(kind, color, isSelected || isHovered))
    badge.colorSpace = THREE.SRGBColorSpace
    return badge
  }, [kind, color, isSelected, isHovered])
  useEffect(() => () => texture.dispose(), [texture])

  useFrame(({ clock, camera }) => {
    const group = groupRef.current
    if (!group) return
    // Badges draw over the globe so its curve never slices them, so hide those on the far side
    const distance = camera.position.length()
    group.getWorldPosition(worldPosition)
    group.visible = worldPosition.dot(camera.position) / (worldPosition.length() * distance) > 2 / distance
    // Grow more slowly than the globe when zooming in, so crowded markers spread apart
    group.scale.setScalar(Math.pow(distance / START_DISTANCE, 0.6))
    if (critical && pulseRef.current) {
      // Halo expands outward and fades, like a sonar ping
      const phase = (clock.elapsedTime * 0.7) % 1
      pulseRef.current.scale.setScalar(size * (1 + phase * 0.8))
      pulseRef.current.material.opacity = 0.5 * (1 - phase)
    }
  })

  // Hidden markers still receive pointer events, so ignore those behind the globe
  const isFacing = () => groupRef.current?.visible ?? false

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    if (!isFacing()) return
    e.stopPropagation()
    onClick()
  }

  // Hover preview is mouse/pen only: on touch, a tap opens the profile, and a fake
  // "hover" from the tap would leave the card stuck on screen
  const handlePointerOver = (e: ThreeEvent<PointerEvent>) => {
    if (e.pointerType === "touch" || !isFacing()) return
    setIsHovered(true)
    onPointerOver()
  }

  const handlePointerOut = (e: ThreeEvent<PointerEvent>) => {
    if (e.pointerType === "touch" || !isHovered) return
    setIsHovered(false)
    onPointerOut()
  }

  const order = isSelected ? 30 : critical ? 20 : 10

  return (
    <group ref={groupRef} position={position}>
      {critical && (
        <sprite ref={pulseRef} renderOrder={order - 1} raycast={() => null}>
          <spriteMaterial map={haloTexture()} color={color} transparent depthTest={false} depthWrite={false} toneMapped={false} />
        </sprite>
      )}
      <sprite
        scale={size}
        renderOrder={order}
        onClick={handleClick}
        onPointerOver={handlePointerOver}
        onPointerOut={handlePointerOut}
      >
        <spriteMaterial map={texture} transparent depthTest={false} depthWrite={false} toneMapped={false} />
      </sprite>
    </group>
  )
}

// A plain white disc, tinted per marker; kept for the life of the page
let halo: THREE.CanvasTexture | null = null
function haloTexture() {
  if (halo) return halo
  const canvas = document.createElement("canvas")
  canvas.width = canvas.height = 64
  const ctx = canvas.getContext("2d")
  if (ctx) {
    ctx.fillStyle = "#ffffff"
    ctx.beginPath()
    ctx.arc(32, 32, 31, 0, Math.PI * 2)
    ctx.fill()
  }
  halo = new THREE.CanvasTexture(canvas)
  return halo
}
