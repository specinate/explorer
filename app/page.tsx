"use client"

import { Canvas } from "@react-three/fiber"
import { TrackballControls } from "@react-three/drei"
import { Suspense, useState, useRef, useEffect } from "react"
import { Globe, type GlobeHandle } from "@/app/components/globe"
import { GlobeBoundary } from "@/app/components/globe-boundary"
import { FlatMap, type FlatMapHandle } from "@/app/components/flat-map"
import { useSpeciesMarkers } from "@/app/hooks/use-species-markers"
import { SpeciesSearch } from "@/app/components/species-search"
import { HotspotModal } from "@/app/components/hotspot-modal"
import { GlobeSkeleton } from "@/app/components/globe-skeleton"
import type { TrackballControls as TrackballControlsType } from "three-stdlib"
import { Quaternion, WebGLRenderer } from "three"
import { inaturalistAPI, type iNaturalistTaxon } from "@/app/lib/inaturalist"
import { SightingsRegister } from "@/app/components/sightings-register"
import { SpecimenTag } from "@/app/components/specimen-tag"
import { WATERMARK_MARK } from "@/app/lib/watermark"
import Image from "next/image"

// Static on both server and client: the signature is inlined at build time, so
// this string is byte-identical in each render pass and hydration is unaffected.
const FOOTER_OWNER = `SpeciNate Conservation LLC.${WATERMARK_MARK}`

// three.js needs WebGL 2; WebGL 1 alone can't run the globe
function isWebGLAvailable() {
  try {
    const gl = document.createElement("canvas").getContext("webgl2")
    if (!gl) return false
    // Browsers cap live contexts, so hand this one straight back
    gl.getExtension("WEBGL_lose_context")?.loseContext()
    return true
  } catch {
    return false
  }
}

type ViewMode = "globe" | "map"
const VIEW_STORAGE_KEY = "specinate-view"

// Storage can be blocked (managed or private browsers); the choice then lasts for this visit
function readSavedView(): ViewMode {
  try {
    return localStorage.getItem(VIEW_STORAGE_KEY) === "map" ? "map" : "globe"
  } catch {
    return "globe"
  }
}

function saveView(view: ViewMode) {
  try {
    localStorage.setItem(VIEW_STORAGE_KEY, view)
  } catch {}
}

// Never hold the globe back longer than this, even if marker lookups are slow
const SKELETON_MAX_MS = 8000

export default function Page() {
  const [selectedHotspot, setSelectedHotspot] = useState<string | null>(null)
  const [selectedSpecies, setSelectedSpecies] = useState<iNaturalistTaxon | null>(null)
  const [hoveredHotspot, setHoveredHotspot] = useState<string | null>(null)
  const [isModalOpen, setIsModalOpen] = useState(false)
  // False when the profile was opened because the species has no marker to show
  const [modalHasMarker, setModalHasMarker] = useState(true)
  const [globeSpecies, setGlobeSpecies] = useState<iNaturalistTaxon[]>([])
  const [isGlobeLoaded, setIsGlobeLoaded] = useState(false)
  // The loading screen stays up until it has shown every marker landing (or time runs out)
  const { markers, progress: placement, locate } = useSpeciesMarkers(globeSpecies)
  const [markersShown, setMarkersShown] = useState(false)
  const [skeletonTimedOut, setSkeletonTimedOut] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setSkeletonTimedOut(true), SKELETON_MAX_MS)
    return () => clearTimeout(timer)
  }, [])
  const [webGLSupported, setWebGLSupported] = useState<boolean | null>(null)
  const [viewMode, setViewMode] = useState<ViewMode>("globe")
  const showGlobe = webGLSupported === true && viewMode === "globe"
  const showMap = webGLSupported === false || (webGLSupported === true && viewMode === "map")
  const [mapZoomed, setMapZoomed] = useState(false)
  const viewName = showMap ? "map" : "globe"
  const controlsRef = useRef<TrackballControlsType>(null)
  const globeRef = useRef<GlobeHandle>(null)
  const mapRef = useRef<FlatMapHandle>(null)
  const specimenRef = useRef<HTMLElement>(null)
  // Name shown while waiting for a selected species' marker to load
  const [locatingName, setLocatingName] = useState<string | null>(null)
  const selectRequestRef = useRef(0)

  useEffect(() => {
    setWebGLSupported(isWebGLAvailable())
    setViewMode(readSavedView())
  }, [])

  const switchView = (view: ViewMode) => {
    setHoveredHotspot(null)
    setViewMode(view)
    saveView(view)
  }

  // Bring a species' marker into view on whichever of the globe or map is showing
  const goToMarker = async (hotspotId: string) => {
    const result = await locate(hotspotId)
    if (typeof result === "string") return result
    ;(globeRef.current ?? mapRef.current)?.focusOn(result.lat, result.lng)
    return "found"
  }

  const handleSpeciesSelect = async (species: iNaturalistTaxon) => {
    setSelectedSpecies(species)
    // Add the selected species to globe species if not already present
    setGlobeSpecies(prev => {
      if (!prev.find(s => s.id === species.id)) {
        return [...prev, species]
      }
      return prev
    })

    const hotspotId = `dynamic-${species.id}`
    setSelectedHotspot(hotspotId)

    // Turn to the species marker and show its popup; species with no known
    // wild location have no marker, so open their details instead
    // (its marker may still be loading, so this can wait on the location lookup)
    const request = ++selectRequestRef.current
    // Only flash the indicator if the lookup is actually slow
    const showTimer = setTimeout(() => {
      if (selectRequestRef.current === request) {
        setLocatingName(species.preferred_common_name || species.name)
      }
    }, 150)
    const result = await goToMarker(hotspotId)
    clearTimeout(showTimer)
    if (selectRequestRef.current === request) setLocatingName(null)
    if (result === 'found') {
      setHoveredHotspot(hotspotId)
    } else if (result === 'no-marker') {
      setModalHasMarker(false)
      setIsModalOpen(true)
    }
  }

  // Smoothly move the camera toward/away from the globe, respecting the controls' limits
  const zoomBy = (factor: number) => {
    if (showMap) {
      mapRef.current?.zoomBy(1 / factor)
      return
    }
    const controls = controlsRef.current
    if (!controls) return
    const camera = controls.object
    const start = camera.position.length()
    const end = Math.min(controls.maxDistance, Math.max(controls.minDistance, start * factor))
    const t0 = performance.now()
    const step = (now: number) => {
      const t = Math.min(1, (now - t0) / 250)
      const eased = 1 - Math.pow(1 - t, 3)
      camera.position.setLength(start + (end - start) * eased)
      controls.update()
      if (t < 1) requestAnimationFrame(step)
    }
    requestAnimationFrame(step)
  }

  // Swing back to the starting view: north up, facing the front, default distance
  const resetView = () => {
    if (showMap) {
      mapRef.current?.reset()
      return
    }
    const controls = controlsRef.current
    if (!controls) return
    const camera = controls.object
    const fromQuat = camera.quaternion.clone()
    const toQuat = new Quaternion() // camera at +Z looking at the origin, Y up
    const fromDist = camera.position.length()
    const toDist = 30
    const t0 = performance.now()
    const step = (now: number) => {
      const t = Math.min(1, (now - t0) / 600)
      const eased = 1 - Math.pow(1 - t, 3)
      const q = fromQuat.clone().slerp(toQuat, eased)
      camera.position.set(0, 0, fromDist + (toDist - fromDist) * eased).applyQuaternion(q)
      camera.up.set(0, 1, 0).applyQuaternion(q)
      camera.quaternion.copy(q)
      controls.update()
      if (t < 1) requestAnimationFrame(step)
    }
    requestAnimationFrame(step)
  }

  // On large screens the specimen tag sits beside the globe, so a marker tap just fills it;
  // on phones the tag is below the fold, so open the full profile instead
  const handleHotspotClick = (hotspotId: string) => {
    setSelectedHotspot(hotspotId)
    const taxonId = Number(hotspotId.replace("dynamic-", ""))
    const taxon = globeSpecies.find((s) => s.id === taxonId)
    if (taxon) setSelectedSpecies(taxon)
    if (!window.matchMedia("(min-width: 1024px)").matches) {
      setModalHasMarker(true)
      setIsModalOpen(true)
    }
  }

  // From the profile: close it and bring the species' marker into view
  const showMarker = async () => {
    if (!selectedSpecies) return
    const hotspotId = `dynamic-${selectedSpecies.id}`
    setIsModalOpen(false)
    document.querySelector(".globe-container")?.scrollIntoView({ behavior: "smooth", block: "center" })
    const result = await goToMarker(hotspotId)
    if (result === "found") setHoveredHotspot(hotspotId)
  }

  // Open with a species on the tag: the first critically endangered one on the globe
  useEffect(() => {
    if (selectedSpecies || globeSpecies.length === 0) return
    const first =
      globeSpecies.find((s) => inaturalistAPI.getIUCNStatus(s) === "Critically Endangered") ?? globeSpecies[0]
    setSelectedSpecies(first)
    setSelectedHotspot(`dynamic-${first.id}`)
  }, [globeSpecies, selectedSpecies])

  const ctrlBtn = "w-10 h-10 lg:w-11 lg:h-11 flex items-center justify-center text-frost text-xl hover:bg-frost/10 active:bg-frost/15 transition-colors"

  return (
    <main className="w-full min-h-dvh lg:h-dvh bg-night text-frost flex flex-col gap-3 px-[max(16px,env(safe-area-inset-left))] py-3 lg:py-4">
      <div className="mx-auto w-full max-w-[1480px] flex-1 min-h-0 flex flex-col gap-3">
        {/* Header: brand and search */}
        <header className="relative z-30 flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex items-center gap-3 min-w-0">
            <Image src="/android-chrome-192x192.png" alt="" width={40} height={40} className="w-9 h-9 lg:w-10 lg:h-10 rounded-lg shrink-0" priority />
            <div className="min-w-0">
              <h1 className="font-display text-xl lg:text-2xl font-extrabold tracking-tight leading-tight">
                SpeciNate <span className="font-medium text-mist">Explorer</span>
              </h1>
              <p className="text-xs lg:text-sm text-mist leading-snug">
                Every point is a real iNaturalist sighting. The{" "}
                <span className="font-semibold text-[#ff5a3c]">red</span> ones are running out of time.
              </p>
            </div>
          </div>
          <div className="w-full lg:w-auto lg:max-w-lg">
            <SpeciesSearch onSelectHotspot={handleSpeciesSelect} onGlobeSpecies={setGlobeSpecies} viewName={viewName} />
          </div>
        </header>

        {/* Stage: register | globe | specimen tag on large screens; globe first on phones */}
        <div className="flex-1 min-h-0 flex flex-col gap-3 lg:grid lg:grid-cols-[270px_minmax(0,1fr)_320px] xl:grid-cols-[290px_minmax(0,1fr)_340px]">
          <div className="order-2 lg:order-none min-h-0 flex flex-col">
            <SightingsRegister
              viewName={viewName}
              species={globeSpecies}
              selectedId={selectedSpecies?.id ?? null}
              onSelect={handleSpeciesSelect}
            />
          </div>

          {/* Globe */}
          {/* `isolate` keeps the marker card's huge z-index inside the globe, so it can't cover the search dropdown */}
          <section className="globe-container isolate order-1 lg:order-none relative overflow-hidden rounded-2xl border border-rule bg-[radial-gradient(circle_at_50%_45%,#10303c_0%,transparent_62%)] h-[min(100vw,62vh)] min-h-[320px] max-h-[560px] lg:h-auto lg:max-h-none lg:min-h-0">
            {showMap && (
              <FlatMap
                ref={mapRef}
                markers={markers}
                selectedHotspot={selectedHotspot}
                hoveredHotspot={hoveredHotspot}
                onHotspotClick={handleHotspotClick}
                onHotspotHover={setHoveredHotspot}
                onZoomedChange={setMapZoomed}
              />
            )}
            {showGlobe && (
            <GlobeBoundary onError={() => setWebGLSupported(false)}>
            <Canvas
              camera={{ position: [0, 0, 30], fov: 12 }}
              style={{ touchAction: 'none' }}
              dpr={[1, 2]}
              performance={{ min: 0.5 }}
              // Tapping empty globe dismisses the marker card (touch has no "pointer leave")
              onPointerMissed={() => setHoveredHotspot(null)}
              // The renderer is created asynchronously, out of the error boundary's reach
              gl={(defaults) => {
                try {
                  return new WebGLRenderer(defaults)
                } catch (error) {
                  setWebGLSupported(false)
                  throw error
                }
              }}
              onCreated={({ gl }) => {
                const canvas = gl.domElement
                canvas.addEventListener("webglcontextlost", () => {
                  // Also fires as the globe is torn down, once its canvas has left the page
                  if (canvas.isConnected) setWebGLSupported(false)
                })
              }}
            >
              <Suspense fallback={null}>
                <ambientLight intensity={0.9} />
                <directionalLight position={[-10, 8, 6]} intensity={1.6} color="#cfe8ee" />
                <Globe
                  ref={globeRef}
                  onHotspotClick={handleHotspotClick}
                  selectedHotspot={selectedHotspot}
                  onHotspotHover={setHoveredHotspot}
                  hoveredHotspot={hoveredHotspot}
                  markers={markers}
                  onGlobeLoad={() => setIsGlobeLoaded(true)}
                />
                {/* Trackball rather than orbit controls so the globe tumbles freely over the poles */}
                <TrackballControls
                  ref={controlsRef}
                  noPan
                  minDistance={7}
                  maxDistance={60}
                  rotateSpeed={3}
                  zoomSpeed={1.2}
                  dynamicDampingFactor={0.1}
                  onChange={(e) => {
                    // Slow rotation as you zoom in so markers don't fly past your finger
                    const c = e?.target as TrackballControlsType | undefined
                    if (!c) return
                    const d = c.object.position.length()
                    c.rotateSpeed = Math.min(3, 3 * ((d - 2) / 28))
                  }}
                />
              </Suspense>
            </Canvas>
            </GlobeBoundary>
            )}

            {/* Spinning wireframe in the globe's place until it's ready, then fades out */}
            <GlobeSkeleton
              visible={!showMap && (!isGlobeLoaded || (!markersShown && !skeletonTimedOut))}
              progress={placement}
              onMarkersShown={() => setMarkersShown(true)}
            />

            {/* Switch views, for devices where the globe runs but too slowly to use */}
            {webGLSupported && (
              <div role="group" aria-label="View" className="absolute top-3 right-3 z-10 flex rounded-xl overflow-hidden border border-rule bg-deep/85 backdrop-blur-md divide-x divide-rule">
                {(["globe", "map"] as const).map((view) => (
                  <button
                    key={view}
                    type="button"
                    aria-pressed={viewMode === view}
                    onClick={() => switchView(view)}
                    className={`h-10 px-3.5 text-sm font-medium transition-colors ${viewMode === view ? "bg-frost/15 text-frost" : "text-mist hover:bg-frost/10"}`}
                  >
                    {view === "globe" ? "Globe" : "Map"}
                  </button>
                ))}
              </div>
            )}
            {webGLSupported === false && (
              <p className="absolute top-3 right-3 z-10 pointer-events-none rounded-lg bg-night/70 px-2 py-1 text-[11px] text-mist">
                Flat map: 3D isn&apos;t available on this device
              </p>
            )}

            {/* The globe has its own loading screen; the map just says what it's waiting for */}
            {showMap && !placement?.done && !locatingName && (
              <p role="status" className="absolute top-16 sm:top-3 left-1/2 -translate-x-1/2 z-10 pointer-events-none px-4 py-2 rounded-full border border-rule bg-deep/90 text-sm text-frost">
                Placing sightings&hellip;
              </p>
            )}

            {/* Shown while a selected species' marker is still loading */}
            {locatingName && (
              <div
                role="status"
                aria-live="polite"
                className="absolute top-16 sm:top-3 left-1/2 -translate-x-1/2 z-10 flex items-center gap-2 px-4 py-2 rounded-full border border-rule bg-deep/90 backdrop-blur-md text-sm text-frost shadow-lg max-w-[calc(100%-2rem)]"
              >
                <span className="w-4 h-4 shrink-0 rounded-full border-2 border-rule border-t-iucn-lc animate-spin" aria-hidden />
                <span className="truncate">Locating {locatingName}&hellip;</span>
              </div>
            )}

            {/* Red List legend */}
            <ul className="absolute top-3 left-3 z-10 hidden sm:flex flex-col gap-1 pointer-events-none text-[11px] text-mist rounded-lg bg-night/70 px-2 py-1.5 -ml-2 -mt-1.5" aria-label="Marker colours">
              {[
                ["CR", "Critically endangered", "bg-iucn-cr"],
                ["EN", "Endangered", "bg-iucn-en"],
                ["VU", "Vulnerable", "bg-iucn-vu"],
                ["NT", "Near threatened", "bg-iucn-nt"],
                ["LC", "Least concern", "bg-iucn-lc"],
              ].map(([code, label, bg]) => (
                <li key={code} className="flex items-center gap-2">
                  <span className={`w-2 h-2 rounded-full ${bg}`} aria-hidden />
                  <span className="font-mono text-frost/80">{code}</span>
                  <span>{label}</span>
                </li>
              ))}
            </ul>

            {/* Zoom, reset and help */}
            {webGLSupported !== null && (
              <div className="absolute bottom-3 right-3 z-10 flex flex-col rounded-xl overflow-hidden border border-rule bg-deep/85 backdrop-blur-md divide-y divide-rule">
                <button type="button" aria-label="Zoom in" onClick={() => zoomBy(0.7)} className={ctrlBtn}>+</button>
                <button type="button" aria-label="Zoom out" onClick={() => zoomBy(1 / 0.7)} className={ctrlBtn}>&minus;</button>
                <button type="button" aria-label="Reset view" title="Reset view" onClick={resetView} className={ctrlBtn}>
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h5M4.6 15a8 8 0 1 0 1.9-8.3L4 9" />
                  </svg>
                </button>
              </div>
            )}

            <div className="absolute bottom-3 left-3 z-10 flex flex-col items-start gap-2 max-w-[calc(100%-5rem)]">
              <p className="pointer-events-none rounded-lg bg-night/70 px-2 py-1 -ml-2 text-xs text-mist">
                <span className="lg:hidden">Tap a point to learn more</span>
                <span className="hidden lg:inline">{showGlobe && "Drag to turn · "}
                  {showMap && mapZoomed && "Drag to move · "}
                  {showMap && !mapZoomed ? "Scroll" : "scroll"} or pinch to zoom · tap a point</span>
              </p>
              {/* Below lg the species card sits under the globe, out of sight; this points to it */}
              {selectedSpecies && (
                <button
                  type="button"
                  onClick={() => specimenRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })}
                  className="lg:hidden flex items-center gap-1.5 max-w-full rounded-full border border-rule bg-deep/85 backdrop-blur-md px-3 py-2 text-sm font-medium text-frost shadow-lg active:bg-frost/15"
                >
                  <span className="truncate">{selectedSpecies.preferred_common_name || selectedSpecies.name}</span>
                  <svg className="w-4 h-4 shrink-0 animate-bounce motion-reduce:animate-none" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                  </svg>
                  <span className="sr-only">: see details below</span>
                </button>
              )}
            </div>
          </section>

          {/* Specimen tag */}
          <aside ref={specimenRef} className="scroll-mt-3 order-3 lg:order-none min-h-0 lg:overflow-y-auto flex flex-col gap-3 lg:pb-1" aria-live="polite">
            <SpecimenTag species={selectedSpecies} onOpenProfile={() => {
              setModalHasMarker(true)
              setIsModalOpen(true)
            }} />
            <footer className="mt-auto pt-2 text-[11px] leading-snug text-mist">
              © {new Date().getFullYear()} {FOOTER_OWNER} Need help?{" "}
              <a href="mailto:corianoharris@specinate.com" className="font-medium text-frost underline-offset-2 hover:underline">
                corianoharris@specinate.com
              </a>
            </footer>
          </aside>
        </div>
      </div>

      {/* Hotspot Modal */}
      <HotspotModal
        hotspotId={selectedSpecies ? `dynamic-${selectedSpecies.id}` : selectedHotspot}
        preview={selectedSpecies}
        onShowMarker={modalHasMarker ? showMarker : undefined}
        viewName={viewName}
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
      />
    </main>
  )
}
