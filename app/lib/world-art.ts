import { COASTLINES } from "./coastlines"

// The world as one plain picture, in degrees (x = longitude, y = -latitude), wrapped round
// the 3D globe and laid out as the flat map. Land is a single colour so the animal markers
// are the only thing competing for attention.

export const SEA = "#0d3c4c"
export const COAST = "#1f6570"
export const LAND = "#6fa398"

// Built on first use: Path2D only exists in the browser
let landPath: Path2D | null = null
const landShape = () => {
  if (landPath) return landPath
  let d = ""
  // Repeated a full turn either side, so coasts near the date line carry on across the edge
  for (const turn of [-360, 0, 360]) {
    for (const ring of COASTLINES) {
      for (let i = 0; i < ring.length; i += 2) d += `${i ? "L" : "M"}${(ring[i] + turn).toFixed(1)} ${-ring[i + 1]}`
      d += "Z"
    }
  }
  return (landPath = new Path2D(d))
}

function paint(ctx: CanvasRenderingContext2D) {
  const land = landShape()

  ctx.fillStyle = SEA
  ctx.fillRect(-180, -90, 360, 180)

  // Shallows: rings of lighter water round every coast
  ctx.lineJoin = "round"
  for (const [width, color] of [[12, "#10475a"], [7.5, "#165565"], [3.4, COAST]] as const) {
    ctx.lineWidth = width
    ctx.strokeStyle = color
    ctx.stroke(land)
  }

  // The land's thickness, showing below its southern edges
  ctx.save()
  ctx.translate(0, 1.1)
  ctx.fillStyle = "#0a2a30"
  ctx.fill(land)
  ctx.restore()

  ctx.fillStyle = LAND
  ctx.fill(land)
}

// The whole world as a bitmap twice as wide as it is tall
export function worldCanvas(width: number) {
  const canvas = document.createElement("canvas")
  canvas.width = width
  canvas.height = width / 2
  const ctx = canvas.getContext("2d")
  if (ctx) {
    ctx.scale(width / 360, width / 360)
    ctx.translate(180, 90)
    paint(ctx)
  }
  return canvas
}
