"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { latLngToXYZ } from "@/app/lib/land"
import { animalKind, type AnimalKind } from "@/app/lib/animal-art"
import { inaturalistAPI, getStatusMarkerColor, type iNaturalistTaxon, type LatLng } from "@/app/lib/inaturalist"

// Where each species' marker goes. Shared by the 3D globe and the flat map, and held by
// the page so switching between them doesn't fetch anything again.

export interface SpeciesMarker {
  id: string
  name: string
  lat: number
  lng: number
  color: string
  kind: AnimalKind
  critical: boolean
}

export interface PlacementProgress {
  total: number
  // Species whose location lookup has finished, in list order; position (on the globe's
  // surface) is null when the species has no wild sighting to place
  resolved: Array<{ id: number; position: [number, number, number] | null; color: string; kind: AnimalKind; critical: boolean }>
  done: boolean
}

// A marker's location once known; 'no-marker' when the species has no mappable sighting,
// 'superseded' if another selection came in first
export type LocateResult = LatLng | "no-marker" | "superseded"

export const MARKER_RADIUS = 2.1

// Upper bound on markers; the search list adds species 20 at a time via "Show more"
const MAX_MARKERS = 100
const BULK_BATCH_SIZE = 20
// Parallel per-species lookups for species the bulk request missed
const LOOKUP_CONCURRENCY = 4

const taxonIdOf = (hotspotId: string) => Number(hotspotId.replace("dynamic-", ""))

export function useSpeciesMarkers(globeSpecies: iNaturalistTaxon[]) {
  const [markers, setMarkers] = useState<SpeciesMarker[]>([])
  const [progress, setProgress] = useState<PlacementProgress | null>(null)

  // null = no wild sighting with coordinates, so no marker. Kept across searches and
  // "Show more" so nothing is fetched twice
  const placementsRef = useRef(new Map<number, LatLng | null>())
  // Species covered by the last finished load, including any whose lookup failed
  const settledIdsRef = useRef(new Set<number>())
  // A selection waiting on its marker's location to load
  const pendingRef = useRef<{ taxonId: number; resolve: (r: LocateResult) => void } | null>(null)

  useEffect(() => {
    let cancelled = false
    const placements = placementsRef.current

    const settle = () => {
      settledIdsRef.current = new Set(globeSpecies.map((taxon) => taxon.id))
      const pending = pendingRef.current
      if (!pending) return
      pendingRef.current = null
      pending.resolve(placements.get(pending.taxonId) ?? "no-marker")
    }

    const placeSpecies = async () => {
      const species = globeSpecies.slice(0, MAX_MARKERS)
      const missingIds = species.map((taxon) => taxon.id).filter((id) => !placements.has(id))

      const report = (done = false) => {
        if (cancelled) return
        setProgress({
          total: species.length,
          done,
          resolved: species.filter((taxon) => placements.has(taxon.id)).map((taxon) => {
            const status = inaturalistAPI.getIUCNStatus(taxon)
            const latLng = placements.get(taxon.id)
            return {
              id: taxon.id,
              position: latLng ? latLngToXYZ(latLng.lat, latLng.lng, MARKER_RADIUS) : null,
              color: getStatusMarkerColor(status),
              kind: animalKind(taxon),
              critical: status === "Critically Endangered",
            }
          }),
        })
      }
      report()

      // One bulk request covers most species, but it returns the newest sightings across
      // all of them, so common species can crowd out rare ones
      const unplaced: number[] = []
      for (let i = 0; i < missingIds.length; i += BULK_BATCH_SIZE) {
        const batch = missingIds.slice(i, i + BULK_BATCH_SIZE)
        const batchPlacements = await inaturalistAPI.getBulkSpeciesPlacements(batch)
        for (const id of batch) {
          const latLng = batchPlacements[id]
          if (latLng) placements.set(id, latLng)
          else unplaced.push(id)
        }
        report()
      }

      // Look the crowded-out species up individually, a few at a time
      const queue = [...unplaced]
      await Promise.all(Array.from({ length: LOOKUP_CONCURRENCY }, async () => {
        for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
          placements.set(id, await inaturalistAPI.getSpeciesPlacement(id))
          report()
        }
      }))

      if (cancelled) return
      report(true)
      setMarkers(species.flatMap((taxon) => {
        const latLng = placements.get(taxon.id)
        if (!latLng) return []
        const status = inaturalistAPI.getIUCNStatus(taxon)
        return [{
          id: `dynamic-${taxon.id}`,
          name: taxon.preferred_common_name || taxon.name,
          lat: latLng.lat,
          lng: latLng.lng,
          color: getStatusMarkerColor(status),
          kind: animalKind(taxon),
          critical: status === "Critically Endangered",
        }]
      }))
      settle()
    }

    placeSpecies().catch((error) => {
      console.error("Failed to place species markers:", error)
      if (cancelled) return
      settle()
      setProgress({ total: 0, resolved: [], done: true })
    })
    return () => {
      cancelled = true
    }
  }, [globeSpecies])

  const locate = useCallback((hotspotId: string): Promise<LocateResult> => {
    pendingRef.current?.resolve("superseded")
    pendingRef.current = null
    const taxonId = taxonIdOf(hotspotId)
    const known = placementsRef.current.get(taxonId)
    if (known) return Promise.resolve(known)
    if (known === null || settledIdsRef.current.has(taxonId)) return Promise.resolve("no-marker")
    // Marker still loading; settled when the placement effect finishes
    return new Promise((resolve) => {
      pendingRef.current = { taxonId, resolve }
    })
  }, [])

  return { markers, progress, locate }
}
