"use client"

import { useRef, forwardRef, useImperativeHandle, useEffect, useMemo } from "react"
import { useFrame, useThree } from "@react-three/fiber"
import { Sphere, Html } from "@react-three/drei"
import * as THREE from "three"
import { Hotspot } from "./hotspot"
import { HotspotTooltip } from "./hotspot-tooltip"
import { latLngToXYZ } from "@/app/lib/land"
import { worldCanvas } from "@/app/lib/world-art"
import { MARKER_RADIUS, type SpeciesMarker } from "@/app/hooks/use-species-markers"
import { useHoverCard } from "@/app/hooks/use-hover-card"

// Commented out static hotspots - now using only iNaturalist data
/*
export const HOTSPOTS = [
  {
    id: "amazon",
    name: "Amazon Rainforest",
    position: [-1.2, -0.3, 1.5],
    urgency: "critical",
    species: "Jaguar, Poison Dart Frog",
  },
  { id: "madagascar", name: "Madagascar", position: [1.3, -0.8, 0.8], urgency: "critical", species: "Lemurs, Fossa" },
  { id: "borneo", name: "Borneo", position: [1.8, 0.2, 0.5], urgency: "high", species: "Orangutan, Pygmy Elephant" },
  {
    id: "galapagos",
    name: "Galápagos Islands",
    position: [-1.5, -0.1, 1.2],
    urgency: "moderate",
    species: "Giant Tortoise, Marine Iguana",
  },
  {
    id: "congo",
    name: "Congo Basin",
    position: [0.8, -0.2, 1.5],
    urgency: "critical",
    species: "Mountain Gorilla, Okapi",
  },
  { id: "arctic", name: "Arctic Circle", position: [0, 1.8, 0.5], urgency: "high", species: "Polar Bear, Arctic Fox" },
  {
    id: "coral-triangle",
    name: "Coral Triangle",
    position: [1.7, -0.5, 0.8],
    urgency: "critical",
    species: "Sea Turtles, Reef Sharks",
  },
  {
    id: "himalayas",
    name: "Himalayas",
    position: [1.2, 0.8, 1.0],
    urgency: "high",
    species: "Snow Leopard, Red Panda",
  },
]
*/

export const HOTSPOT_DATA: Record<
  string,
  {
    name: string
    region: string
    urgency: "critical" | "high" | "moderate"
    species: Array<{ name: string; population: string; status: string }>
    threats: string[]
    opportunities: string
  }
> = {
  amazon: {
    name: "Amazon Rainforest",
    region: "South America",
    urgency: "critical",
    species: [
      { name: "Jaguar", population: "~64,000", status: "Near Threatened" },
      { name: "Poison Dart Frog", population: "Unknown", status: "Vulnerable" },
      { name: "Harpy Eagle", population: "~50,000", status: "Near Threatened" },
    ],
    threats: ["Deforestation", "Climate change", "Illegal hunting"],
    opportunities: "Support reforestation projects and indigenous land rights to protect 10% of Earth's biodiversity.",
  },
  madagascar: {
    name: "Madagascar",
    region: "East Africa",
    urgency: "critical",
    species: [
      { name: "Ring-tailed Lemur", population: "~2,000", status: "Endangered" },
      { name: "Fossa", population: "<2,500", status: "Vulnerable" },
      { name: "Aye-aye", population: "Unknown", status: "Endangered" },
    ],
    threats: ["Habitat loss", "Slash-and-burn agriculture", "Hunting"],
    opportunities: "Fund community-led conservation to save species found nowhere else on Earth.",
  },
  borneo: {
    name: "Borneo",
    region: "Southeast Asia",
    urgency: "high",
    species: [
      { name: "Bornean Orangutan", population: "~104,000", status: "Critically Endangered" },
      { name: "Pygmy Elephant", population: "~1,500", status: "Endangered" },
      { name: "Proboscis Monkey", population: "~7,000", status: "Endangered" },
    ],
    threats: ["Palm oil plantations", "Logging", "Forest fires"],
    opportunities: "Support sustainable palm oil initiatives and wildlife corridors.",
  },
  galapagos: {
    name: "Galápagos Islands",
    region: "Pacific Ocean",
    urgency: "moderate",
    species: [
      { name: "Galápagos Giant Tortoise", population: "~15,000", status: "Vulnerable" },
      { name: "Marine Iguana", population: "~250,000", status: "Vulnerable" },
      { name: "Galápagos Penguin", population: "~2,000", status: "Endangered" },
    ],
    threats: ["Invasive species", "Climate change", "Tourism pressure"],
    opportunities: "Fund breeding programs that have brought species back from the brink.",
  },
  congo: {
    name: "Congo Basin",
    region: "Central Africa",
    urgency: "critical",
    species: [
      { name: "Mountain Gorilla", population: "~1,000", status: "Endangered" },
      { name: "Okapi", population: "~10,000", status: "Endangered" },
      { name: "Forest Elephant", population: "~10,000", status: "Critically Endangered" },
    ],
    threats: ["Poaching", "Civil conflict", "Mining"],
    opportunities: "Support ranger programs protecting the world's second-largest rainforest.",
  },
  arctic: {
    name: "Arctic Circle",
    region: "Northern Hemisphere",
    urgency: "high",
    species: [
      { name: "Polar Bear", population: "~26,000", status: "Vulnerable" },
      { name: "Arctic Fox", population: "Stable", status: "Least Concern" },
      { name: "Narwhal", population: "~80,000", status: "Near Threatened" },
    ],
    threats: ["Sea ice loss", "Climate change", "Oil exploration"],
    opportunities: "Fund climate research and habitat monitoring in rapidly changing ecosystems.",
  },
  "coral-triangle": {
    name: "Coral Triangle",
    region: "Indo-Pacific",
    urgency: "critical",
    species: [
      { name: "Hawksbill Sea Turtle", population: "~8,000", status: "Critically Endangered" },
      { name: "Reef Manta Ray", population: "Unknown", status: "Vulnerable" },
      { name: "Napoleon Wrasse", population: "Declining", status: "Endangered" },
    ],
    threats: ["Overfishing", "Coral bleaching", "Plastic pollution"],
    opportunities: "Support marine protected areas in the world's most biodiverse ocean region.",
  },
  himalayas: {
    name: "Himalayas",
    region: "South Asia",
    urgency: "high",
    species: [
      { name: "Snow Leopard", population: "~4,000", status: "Vulnerable" },
      { name: "Red Panda", population: "~10,000", status: "Endangered" },
      { name: "Himalayan Monal", population: "Unknown", status: "Least Concern" },
    ],
    threats: ["Habitat fragmentation", "Poaching", "Climate change"],
    opportunities: "Fund community conservation programs in high-altitude ecosystems.",
  },
}

export interface GlobeHandle {
  // Swings the camera round until this location faces it
  focusOn: (lat: number, lng: number) => void
}

interface GlobeProps {
  onHotspotClick: (id: string) => void
  selectedHotspot: string | null
  onHotspotHover: (id: string | null) => void
  hoveredHotspot: string | null
  markers: SpeciesMarker[]
  onGlobeLoad?: () => void
}

const SHADE_VERTEX = `
  varying vec3 vNormal;
  void main() {
    vNormal = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`
const SHADE_FRAGMENT = `
  varying vec3 vNormal;
  void main() {
    float lit = dot(normalize(vNormal), normalize(vec3(-0.4, 0.45, 0.8)));
    gl_FragColor = vec4(0.005, 0.02, 0.03, 0.6 * smoothstep(0.75, -0.15, lit));
  }
`

const latLngToPosition = (lat: number, lng: number, radius = MARKER_RADIUS) => latLngToXYZ(lat, lng, radius)

export const Globe = forwardRef<GlobeHandle, GlobeProps>(function Globe(
  { onHotspotClick, selectedHotspot, onHotspotHover, hoveredHotspot, markers, onGlobeLoad },
  ref,
) {
  const globeRef = useRef<THREE.Group>(null)
  const { camera } = useThree()
  // Camera swing toward a selected marker: the full turn, the camera's start pose, and progress
  const cameraSwing = useRef<{
    turn: THREE.Quaternion
    fromPosition: THREE.Vector3
    fromUp: THREE.Vector3
    progress: number
  } | null>(null)
  const { scheduleShow, scheduleHide, cancelHide } = useHoverCard(onHotspotHover)

  // Positions keep their identity between renders, so the scene isn't touched needlessly
  const hotspots = useMemo(
    () => markers.map((marker) => ({ ...marker, position: latLngToPosition(marker.lat, marker.lng) })),
    [markers],
  )

  const rotateToPosition = (position: [number, number, number]) => {
    // Swing the camera round the globe until the marker faces it; works from any viewing
    // angle, since the controls let the camera tumble freely
    const globe = globeRef.current
    if (!globe) return
    const markerDir = new THREE.Vector3(...position).applyMatrix4(globe.matrixWorld).normalize()
    const cameraDir = camera.position.clone().normalize()
    cameraSwing.current = {
      turn: new THREE.Quaternion().setFromUnitVectors(cameraDir, markerDir),
      fromPosition: camera.position.clone(),
      fromUp: camera.up.clone(),
      progress: 0,
    }
  }

  // Notify parent once the globe has drawn its first frame
  const hasNotifiedLoad = useRef(false)
  useFrame(() => {
    if (!hasNotifiedLoad.current) {
      hasNotifiedLoad.current = true
      onGlobeLoad?.()
    }
  })

  useImperativeHandle(ref, () => ({
    focusOn: (lat, lng) => rotateToPosition(latLngToPosition(lat, lng)),
  }))

  useFrame((state, delta) => {
    const swing = cameraSwing.current
    if (swing) {
      // About one second, easing out
      swing.progress = Math.min(1, swing.progress + delta)
      const eased = 1 - Math.pow(1 - swing.progress, 3)
      const step = new THREE.Quaternion().slerp(swing.turn, eased)
      camera.position.copy(swing.fromPosition).applyQuaternion(step)
      camera.up.copy(swing.fromUp).applyQuaternion(step)
      camera.lookAt(0, 0, 0)
      if (swing.progress >= 1) cameraSwing.current = null
    } else if (globeRef.current && !hoveredHotspot) {
      // Slow idle spin, paused while the camera swings or a species card is open, so the
      // marker (and the card pinned to it) holds still
      globeRef.current.rotation.y += delta * 0.05
    }
  })

  const hoveredHotspotData = hoveredHotspot ? hotspots.find((h) => h.id === hoveredHotspot) : undefined

  // The painted world, wrapped round the sphere
  const gl = useThree((state) => state.gl)
  const worldTexture = useMemo(() => {
    const texture = new THREE.CanvasTexture(worldCanvas(Math.min(4096, gl.capabilities.maxTextureSize)))
    texture.colorSpace = THREE.SRGBColorSpace
    texture.anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy())
    return texture
  }, [gl])
  useEffect(() => () => worldTexture.dispose(), [worldTexture])

  return (
    <group>
      {/* Globe and markers rotate together so markers stay pinned to their locations */}
      <group ref={globeRef}>
        <Sphere args={[2, 64, 64]}>
          <meshBasicMaterial map={worldTexture} toneMapped={false} />
        </Sphere>

        {/* Shading from a light over the viewer's left shoulder, whichever way they turn it */}
        <Sphere args={[2.004, 64, 64]}>
          <shaderMaterial transparent depthWrite={false} vertexShader={SHADE_VERTEX} fragmentShader={SHADE_FRAGMENT} />
        </Sphere>

        {/* Atmosphere */}
        <Sphere args={[2.12, 48, 48]}>
          <meshBasicMaterial color="#5ab4c8" transparent opacity={0.07} side={THREE.BackSide} />
        </Sphere>

        {/* Dynamic hotspots from search results */}
        {hotspots.map((hotspot) => (
          <Hotspot
            key={hotspot.id}
            position={hotspot.position}
            color={hotspot.color}
            kind={hotspot.kind}
            critical={hotspot.critical}
            isSelected={selectedHotspot === hotspot.id}
            onClick={() => onHotspotClick(hotspot.id)}
            onPointerOver={() => scheduleShow(hotspot.id)}
            onPointerOut={scheduleHide}
          />
        ))}

        {hoveredHotspotData && (
          <Html 
            position={hoveredHotspotData.position}
            zIndexRange={[99999, 100000]}
            style={{ zIndex: 99999 }}
          >
            <div onPointerEnter={cancelHide} onPointerLeave={scheduleHide}>
              <HotspotTooltip hotspotId={hoveredHotspotData.id} />
            </div>
          </Html>
        )}
      </group>
    </group>
  )
})
