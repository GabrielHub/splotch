import {
  CanvasTexture,
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  type Texture,
} from 'three'
import {
  cameraProjectionMatrix,
  cameraViewMatrix,
  Discard,
  float,
  Fn,
  max,
  positionGeometry,
  texture,
  uniform,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { ground } from './collision'
import { floorOn, onPaving } from './floorCast'
import type { Game } from './model'
import { display, Drawn, type Shade } from './shade.ts'
import { REVEAL } from './systems/chests'
import { DECK } from './systems/tower'

const ORIGIN = { x: 0, z: 0 }
const SIZE = 2 * DECK + 1.6

// A square of the court of this size, a little larger to leave room for the
// parts that lie deeper, which show further down the screen.
export const spreadOut = Fn(([p, size]: [Shade, Shade]) => vec3(p.x, 0, p.y.negate()).mul(size.add(2.4)))
// Where the point seen there falls on a mark of this size, from 0 to 1.
export const inlaid = (elevation: Shade) => {
  const { settle } = floorOn(elevation)
  return Fn(([seen, size]: [Shade, Shade]) => settle(seen, float(0.02)).xz.div(size).add(0.5))
}
// The color and coverage of the mark there, out of the three on the sheet.
export const struck = (sheet: Shade) =>
  Fn(([at, column]: [Shade, Shade]) => {
    const c = sheet.sample(vec2(at.x.add(column).div(3), at.y.oneMinus())).toVar()
    return display(c.rgb).toVec4(c.a)
  })

// The head of the lift, inked onto the middle of a cleared court once the team
// has chosen: a ring, chevrons that lead to it, and a plate that fills as it
// readies. It takes everyone along, wherever they stand.
export function makeLift(elevation: Texture) {
  const canvas = document.createElement('canvas')
  canvas.width = 1536
  canvas.height = 512
  const ctx = canvas.getContext('2d')!
  const ink = '#14101c'
  const gold = '#ffe000'
  const paint = (d: string, width: number) => {
    const shape = new Path2D(d)
    ctx.lineJoin = 'round'
    ctx.strokeStyle = ink
    ctx.lineWidth = width
    ctx.stroke(shape)
    ctx.fillStyle = gold
    ctx.fill(shape)
  }
  // The ring, broken by four gaps, with a chevron pointing in through each.
  ctx.save()
  ctx.translate(256, 256)
  for (let i = 0; i < 4; i++) {
    ctx.rotate(Math.PI / 2)
    for (const [width, color] of [
      [22, ink],
      [12, gold],
    ] as const) {
      ctx.beginPath()
      ctx.arc(0, 0, 208, -1.14, -0.43)
      ctx.lineWidth = width
      ctx.strokeStyle = color
      ctx.stroke()
    }
    paint('M-30 -250H-4L0 -244L4 -250H30L0 -204Z', 9)
    paint('M-24 -204H-4L0 -198L4 -204H24L0 -166Z', 8)
  }
  ctx.restore()
  // The plate.
  ctx.save()
  ctx.translate(768, 256)
  ctx.beginPath()
  ctx.arc(0, 0, 236, 0, Math.PI * 2)
  ctx.fillStyle = gold
  ctx.globalAlpha = 0.5
  ctx.fill()
  ctx.globalAlpha = 1
  ctx.lineWidth = 9
  ctx.strokeStyle = '#fffae0'
  ctx.stroke()
  ctx.restore()
  // The arrow that hangs over it.
  ctx.save()
  ctx.translate(1024, 0)
  paint('M256 40L436 236H342V318H170V236H76Z', 40)
  paint('M170 352H342V404H170Z', 34)
  paint('M170 436H342V466H170Z', 28)
  ctx.restore()
  const map = new CanvasTexture(canvas)
  map.colorSpace = SRGBColorSpace
  const group = new Group()
  const panel = (size: number, column: number) => {
    const geo = new PlaneGeometry(size, size)
    const uv = geo.attributes.uv
    for (let i = 0; i < uv.count; i++) uv.setX(i, (uv.getX(i) + column) / 3)
    const mesh = new Mesh(
      geo,
      new MeshBasicMaterial({ map, transparent: true, depthWrite: false, fog: false }),
    )
    group.add(mesh)
    return mesh
  }
  // The ring and the plate lie on the stone, however broken it is.
  const stone = texture(elevation)
  const sheet = texture(map)
  const onStone = inlaid(stone)
  const mark = struck(sheet)
  const inlay = (span: number, place: number) => {
    const column = uniform(place)
    const size = uniform(span)
    const opacity = uniform(1)
    const at: Shade = spreadOut(positionGeometry, size)
    const seen: Shade = varying(at)
    const mesh = new Mesh(
      new PlaneGeometry(1, 1),
      new Drawn(
        { map: sheet, elevation: stone, column, opacity, size },
        {
          vertexNode: cameraProjectionMatrix.mul(cameraViewMatrix).mul(at.toVec4(1)),
          fragmentNode: Fn(() => {
            const here: Shade = onStone(seen, size).toVar()
            const c = mark(here, column).toVar()
            const off = here.sub(0.5).abs().toVar()
            Discard(max(off.x, off.y).greaterThan(0.5))
            return vec4(c.rgb, c.a.mul(opacity))
          })(),
          transparent: true,
          depthWrite: false,
          ...onPaving,
        },
      ),
    )
    mesh.frustumCulled = false
    group.add(mesh)
    return mesh
  }
  const ring = inlay(SIZE, 0)
  const plate = inlay(SIZE * 0.82, 1)
  const arrow = panel(1.9, 2)
  arrow.rotation.x = -0.6
  group.visible = false
  let elapsed = 0
  let clear = 1
  return {
    group,
    update(g: Game, dt: number, calm: boolean) {
      const won = g.draft?.won
      group.visible = won !== undefined
      if (won === undefined) {
        elapsed = 0
        clear = 1
        return
      }
      elapsed += dt
      const rise = calm ? 1 : Math.min(1, elapsed * 2)
      const beat = calm ? 0 : Math.sin(elapsed * 4.2)
      const ready = Math.max(0, 1 - g.timer / REVEAL[won])
      const y = ground(g, ORIGIN)
      ring.material.uniforms.size.value = SIZE * ((calm ? 1 : 1.5 - 0.5 * rise) + 0.018 * beat)
      plate.visible = ready > 0
      plate.material.uniforms.size.value = SIZE * 0.82 * Math.max(0.01, ready)
      arrow.position.set(0, y + 3.5 + 0.18 * beat, 0)
      // It points the way in. It steps aside for whoever is already under it.
      const under = g.actors.some((a) => a.kind === 'player' && a.hp > 0 && Math.hypot(a.x, a.z) < 3)
      clear += ((under ? 0.22 : 1) - clear) * (1 - Math.exp(-dt * 9))
      ring.material.uniforms.opacity.value = rise
      arrow.material.opacity = rise * clear
    },
    dispose() {
      for (const mesh of [ring, plate, arrow]) {
        mesh.geometry.dispose()
        mesh.material.dispose()
      }
      map.dispose()
    },
  }
}
