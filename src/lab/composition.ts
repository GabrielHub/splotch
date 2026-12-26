// Lines over the picture: thirds, the part the HUD takes, and where the court
// points. Drawn above the game in the page, so it can lie over any view.
import { Vector3 } from 'three'
import { activeIn, layout } from '../terrain.ts'
import { broken, type Block } from '../model.ts'
import type { LabApi } from './index.ts'

const at = new Vector3()
const line = (a: Spot, b: Spot, kind: string) =>
  `<line class="${kind}" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}"/>`
type Spot = { x: number; y: number }

// The boxes of the HUD that hold something now.
export function panels() {
  const found: DOMRect[] = []
  const visit = (el: Element) => {
    if (el.id === 'labels' || !(el instanceof HTMLElement) || el.hidden) return
    const style = getComputedStyle(el)
    if (style.display === 'none' || style.visibility === 'hidden' || +style.opacity < 0.05) return
    const box = el.getBoundingClientRect()
    // A box as big as the screen only holds the others.
    const holds = box.width * box.height > 0.4 * innerWidth * innerHeight || box.width * box.height < 1
    if (holds) for (const child of el.children) visit(child)
    else if (el.childElementCount || el.textContent!.trim()) found.push(box)
  }
  const hud = document.querySelector('#hud')
  if (hud) for (const el of hud.children) visit(el)
  return found
}
// How much of the screen they cover, counted on a grid so that overlaps count once.
export function covered(boxes: readonly DOMRect[], w = innerWidth, h = innerHeight) {
  const [nx, ny] = [160, 90]
  let hit = 0
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < ny; j++) {
      const x = ((i + 0.5) * w) / nx,
        y = ((j + 0.5) * h) / ny
      if (boxes.some((b) => x >= b.left && x <= b.right && y >= b.top && y <= b.bottom)) hit++
    }
  return hit / (nx * ny)
}

class Overlay {
  on = false
  private readonly svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  toggle(lab: LabApi) {
    this.on = !this.on
    this.svg.id = 'lab-lines'
    if (!this.on) return this.svg.remove()
    document.body.append(this.svg)
    const frame = () => {
      if (!this.on) return
      this.svg.innerHTML = this.draw(lab)
      requestAnimationFrame(frame)
    }
    frame()
  }
  private draw({ game, world }: LabApi) {
    const [w, h] = [innerWidth, innerHeight]
    let out = ''
    for (const k of [1 / 3, 2 / 3])
      out +=
        line({ x: k * w, y: 0 }, { x: k * w, y: h }, 'third') +
        line({ x: 0, y: k * h }, { x: w, y: k * h }, 'third')
    const boxes = panels()
    for (const b of boxes)
      out += `<rect class="hud" x="${b.left}" y="${b.top}" width="${b.width}" height="${b.height}"/>`
    const notes = [`HUD covers ${Math.round(100 * covered(boxes))}%`]
    if (game) {
      const spot = (x: number, y: number, z: number): Spot & { ahead: boolean } => {
        at.set(x, y, z).project(world.camera)
        return { x: w * (0.5 + 0.5 * at.x), y: h * (0.5 - 0.5 * at.y), ahead: at.z < 1 }
      }
      const map = layout(game)
      const me = game.actors.find((a) => a.kind === 'player' && a.hp > 0)
      const eye = spot(me?.x ?? 0, (me?.y ?? 0) + 1, me?.z ?? 0)
      out += `<circle class="eye" cx="${eye.x}" cy="${eye.y}" r="9"/>`
      // From whoever the camera follows to every way out.
      for (const gate of map.walls) {
        const to = spot(gate.x, 1.4, gate.z)
        if (!to.ahead) continue
        out += line(eye, to, broken(game, gate) ? 'open' : 'gate')
        out += `<circle class="way" cx="${to.x}" cy="${to.y}" r="6"/>`
      }
      // The long side of a piece of cover points somewhere. Let it be somewhere good.
      let toward = 0,
        long = 0
      for (const b of map.covers) {
        if (
          broken(game, b) ||
          !activeIn(game, map.blocks, b) ||
          Math.max(b.w, b.d) < 1.6 * Math.min(b.w, b.d)
        )
          continue
        const [a, z] = ends(b, 3)
        out += line(spot(a.x, 0, a.z), spot(z.x, 0, z.z), 'along')
        long++
        const [dx, dz] = [z.x - a.x, z.z - a.z]
        const off = Math.abs(b.x * dz - b.z * dx) / Math.hypot(dx, dz)
        if (off < 3) toward++
      }
      if (long) notes.push(`${toward} of ${long} long pieces point at the middle`)
      const thirds = [1 / 3, 2 / 3].flatMap((x) => [1 / 3, 2 / 3].map((y) => ({ x: x * w, y: y * h })))
      const near = Math.min(...thirds.map((p) => Math.hypot(p.x - eye.x, p.y - eye.y)))
      notes.push(`Fighter ${Math.round((100 * near) / h)}% of the height from a crossing`)
    }
    return (
      out +
      notes
        .map((n, i) => `<text x="${w / 2}" y="${h * 0.12 + 18 * i}" text-anchor="middle">${n}</text>`)
        .join('')
    )
  }
}
function ends(b: Block, more: number) {
  const along = b.w >= b.d ? b.yaw : b.yaw - Math.PI / 2
  const r = Math.max(b.w, b.d) / 2 + more
  const [x, z] = [Math.cos(along) * r, -Math.sin(along) * r]
  return [
    { x: b.x - x, z: b.z - z },
    { x: b.x + x, z: b.z + z },
  ]
}
export const overlay = new Overlay()
