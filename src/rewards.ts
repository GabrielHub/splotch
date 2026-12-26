// The chests, the lever and everything they say, standing on the cleared court.
// There is no menu for this: the signs hang over the stations, the clock is the
// ring on the floor, and a vote is somebody standing in it.
import {
  CanvasTexture,
  Color,
  CylinderGeometry,
  Group,
  LinearFilter,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  type Camera,
  type PerspectiveCamera,
  Vector3,
} from 'three'
import {
  atan,
  Discard,
  Fn,
  length,
  max,
  min,
  mix,
  positionGeometry,
  smoothstep,
  uniform,
  varying,
  vec3,
  vec4,
} from 'three/tsl'
import { Carving, ink, iron, light, scale, shell } from './beasts'
import { cardColor, cardPath } from './cardArt'
import { Carved, ease } from './carved'
import { BOUNCE, DROP, DROPS } from './ascent'
import { ground } from './collision'
import { ecs } from './ecs/world'
import { REFLECTED } from './layers'
import type { Game } from './model'
import { display, Drawn, type Shade } from './shade.ts'
import { CARDS, type CardId } from './systems/cards'
import {
  EARSHOT,
  leading,
  LEVER,
  REVEAL,
  RINGS,
  standing,
  VOTE,
  votersOf,
  type Draft,
} from './systems/chests'

const corner = new Vector3()
const GOLD = 0xffc02e
const PLAIN = '#f4ecdd'

const TUB = { w: 1.9, h: 0.9, d: 1.2 }
function chest() {
  const { w, h, d } = TUB
  const m = new Carving()
  m.joint('tub', [0, 0, 0])
  m.block(scale, [0, h / 2 + 0.12, 0], [w, h, d])
  // What lies inside. The lid hides it until it opens.
  m.block(ink, [0, h + 0.1, 0], [w - 0.24, 0.08, d - 0.24])
  m.gem(light, 0, h + 0.12, 0, w * 0.4, 0.09, d * 0.34, 10)
  for (const y of [0.2, h + 0.06]) {
    m.block(shell, [0, y, d / 2], [w + 0.12, 0.16, 0.14])
    m.block(shell, [0, y, -d / 2], [w + 0.12, 0.16, 0.14])
    for (const s of [-1, 1]) m.block(shell, [(s * w) / 2, y, 0], [0.14, 0.16, d])
  }
  for (const x of [-1, 1])
    for (const z of [-1, 1]) {
      m.block(shell, [(x * w) / 2, h / 2 + 0.1, (z * d) / 2], [0.24, h, 0.24])
      m.gem(iron, (x * w) / 2, 0.1, (z * d) / 2, 0.2, 0.15, 0.2, 7)
    }
  // Planks, and rivets along the straps.
  for (const x of [-0.45, 0, 0.45]) m.block(ink, [x, h / 2 + 0.12, d / 2], [0.03, h - 0.24, 0.03])
  for (const s of [-1, 1])
    m.horn(
      iron,
      [(s * w) / 2, 0.72, 0.22, 0.05],
      [s * (w / 2 + 0.22), 0.55, 0.16, 0.05],
      [s * (w / 2 + 0.22), 0.55, -0.16, 0.05],
      [(s * w) / 2, 0.72, -0.22, 0.05],
    )
  // The lid is a barrel top, hinged along the back.
  m.joint('lid', [0, h + 0.14, -d / 2])
  const staves = 5
  for (let i = 0; i < staves; i++) {
    const a = ((i + 0.5) / staves - 0.5) * Math.PI * 0.94
    const y = h + 0.16 + Math.cos(a) * 0.42,
      z = Math.sin(a) * (d / 2 - 0.04)
    m.block(scale, [0, y, z], [w - 0.06, 0.1, 0.44], 0, 0, undefined, -a)
    for (const x of [-0.94, -0.36, 0.36, 0.94])
      m.block(shell, [x * (w / 2), y + 0.02 * Math.cos(a), z], [0.17, 0.15, 0.47], 0, 0, undefined, -a)
  }
  for (const s of [-1, 1]) {
    m.gem(scale, s * (w / 2 - 0.08), h + 0.2, 0, 0.06, 0.36, d / 2 - 0.1, 9)
    m.block(shell, [(s * w) / 2, h + 0.18, 0], [0.14, 0.14, d])
  }
  m.block(ink, [0, h + 0.2, 0], [w - 0.26, 0.05, d - 0.2])
  m.gem(shell, 0, h + 0.16, d / 2 + 0.08, 0.24, 0.29, 0.1, 6)
  m.gem(light, 0, h + 0.17, d / 2 + 0.17, 0.1, 0.13, 0.05, 6)
  return m.finish()
}

function lever() {
  const m = new Carving()
  m.joint('tub', [0, 0, 0])
  m.lathe(iron, [
    [0, 0],
    [0, 0.72],
    [0.2, 0.7],
    [0.34, 0.52],
    [0.34, 0],
  ])
  m.block(shell, [0, 0.42, 0], [0.62, 0.3, 0.9])
  m.block(ink, [0, 0.56, 0], [0.16, 0.08, 0.76])
  for (const s of [-1, 1]) {
    m.gem(shell, s * 0.36, 0.42, 0, 0.1, 0.2, 0.2, 8)
    m.block(iron, [s * 0.2, 0.62, 0], [0.09, 0.2, 0.7])
  }
  m.joint('lid', [0, 0.42, 0])
  m.horn(iron, [0, 0.42, 0, 0.08], [0, 1.1, 0, 0.065], [0, 1.75, 0, 0.06])
  m.gem(light, 0, 1.86, 0, 0.21, 0.21, 0.21, 10)
  return m.finish()
}

class Station extends Carved {
  // 0 shut, 1 wide open.
  open = 0
  private speed = 0
  readonly pulls: boolean
  constructor(pulls: boolean) {
    super(pulls ? [0xb9a7c9, 0x3b3350, 0xf4ecdd] : [GOLD, 0x7a2f3e, 0xffffff], pulls ? lever() : chest())
    this.pulls = pulls
    this.skin.traverse((o) => o.layers.enable(REFLECTED))
    this.standOut()
  }
  dye(color: string) {
    this.art.effects.palette.value[8].set(color)
    this.art.effects.palette.value[12].set(color)
  }
  // The lid has weight: it overshoots, falls back and settles.
  swing(dt: number, to: number, calm: boolean) {
    if (calm) this.open = to
    else {
      for (let left = Math.min(dt, 0.1); left > 0; left -= 1 / 120) {
        const h = Math.min(left, 1 / 120)
        this.speed += ((to - this.open) * 90 - this.speed * 11) * h
        this.open += this.speed * h
      }
      if (this.open < 0) {
        this.open = 0
        this.speed *= -0.3
      }
    }
    this.bone.lid.rotation.x = this.pulls ? -0.6 + 1.2 * this.open : -1.95 * this.open
  }
  animate() {}
}

// A sign is drawn once, when the chests arrive. The price hangs below the rest
// on a strip of its own and drops down once somebody stands close.
const SIGN = { w: 1024, h: 560, face: 400 }
const FONT = "'Barlow Condensed', Impact, sans-serif"
function wrap(ctx: CanvasRenderingContext2D, text: string, width: number) {
  const lines = ['']
  for (const word of text.split(' ')) {
    const next = (lines[lines.length - 1] + ' ' + word).trim()
    if (ctx.measureText(next).width > width && lines[lines.length - 1]) lines.push(word)
    else lines[lines.length - 1] = next
  }
  return lines
}
// The largest size at which the text fits the lines it is given.
function fit(
  ctx: CanvasRenderingContext2D,
  text: string,
  style: string,
  size: number,
  width: number,
  most: number,
) {
  for (; size > 30; size -= 4) {
    ctx.font = `${style} ${size}px ${FONT}`
    if (wrap(ctx, text, width).length <= most) break
  }
  // Even out the lines, so no word is left alone on the last one.
  const { length } = wrap(ctx, text, width)
  while (width > 200 && wrap(ctx, text, width - 20).length === length) width -= 20
  return { size, lines: wrap(ctx, text, width) }
}
function slab(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  lean: number,
  fill: string,
  edge: string,
) {
  ctx.beginPath()
  ctx.moveTo(x + lean, y)
  ctx.lineTo(x + w, y)
  ctx.lineTo(x + w - lean, y + h)
  ctx.lineTo(x, y + h)
  ctx.closePath()
  ctx.fillStyle = fill
  ctx.fill()
  ctx.lineWidth = 12
  ctx.strokeStyle = edge
  ctx.stroke()
}

const flat = (map: CanvasTexture) =>
  new MeshBasicMaterial({ map, transparent: true, depthWrite: false, fog: false, toneMapped: false })

class Sign {
  readonly root = new Group()
  private readonly canvas = document.createElement('canvas')
  private readonly map = new CanvasTexture(this.canvas)
  private readonly face
  private readonly strip
  near = 0
  // How far it floats above or below where it hangs.
  bob = 0
  constructor() {
    this.canvas.width = SIGN.w
    this.canvas.height = SIGN.h
    this.map.colorSpace = SRGBColorSpace
    this.map.minFilter = LinearFilter
    this.map.generateMipmaps = false
    const material = flat(this.map)
    const plate = (from: number, to: number) => {
      const tall = (to - from) / SIGN.w
      const geo = new PlaneGeometry(1, tall)
      const uv = geo.attributes.uv
      for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - (uv.getY(i) > 0.5 ? from : to) / SIGN.h)
      const mesh = new Mesh(geo, material)
      this.root.add(mesh)
      return mesh
    }
    this.face = plate(0, SIGN.face)
    this.strip = plate(SIGN.face, SIGN.h)
    // Over every spell and warning, which are all gone by now anyway.
    this.face.renderOrder = 21
    this.strip.renderOrder = 20
  }
  draw(id?: CardId) {
    const ctx = this.canvas.getContext('2d')!
    const { w, h, face } = SIGN
    ctx.clearRect(0, 0, w, h)
    ctx.lineJoin = 'round'
    ctx.textBaseline = 'middle'
    const dark = '#14101cf2'
    if (!id) {
      slab(ctx, 190, 120, 644, 170, 40, dark, PLAIN)
      ctx.font = `italic 800 112px ${FONT}`
      ctx.textAlign = 'center'
      ctx.fillStyle = PLAIN
      ctx.fillText('Leave both', w / 2, 210)
      this.map.needsUpdate = true
      return
    }
    const { name, boon, cost } = CARDS[id]
    const color = cardColor(id)
    slab(ctx, 16, 14, w - 32, face - 28, 46, dark, color)
    ctx.save()
    ctx.translate(76, 62)
    ctx.scale(6.6, 6.6)
    ctx.lineWidth = 2
    ctx.lineCap = 'round'
    ctx.strokeStyle = color
    ctx.stroke(new Path2D(cardPath(id)))
    ctx.restore()
    ctx.textAlign = 'left'
    const title = fit(ctx, name, 'italic 800', 128, 690, 1)
    ctx.fillStyle = color
    ctx.fillText(title.lines[0], 268, 112)
    const words = fit(ctx, boon, '700', 76, 690, 2)
    ctx.fillStyle = '#ffffff'
    words.lines.forEach((line, i) =>
      ctx.fillText(line, 262, 262 + (i - (words.lines.length - 1) / 2) * words.size * 1.04),
    )
    slab(ctx, 130, face + 14, w - 260, h - face - 28, 34, '#3a0d1af2', '#ff4b5c')
    const price = fit(ctx, cost, '700', 72, 620, 1)
    ctx.fillStyle = '#ffd9dc'
    ctx.textAlign = 'center'
    ctx.fillText(price.lines[0], w / 2, face + (h - face) / 2 + 4)
    this.map.needsUpdate = true
  }
  // `near` runs from 0 to 1 as somebody steps up.
  pose(width: number, near: number, shown: number, priced: boolean) {
    this.root.scale.setScalar(Math.max(0.001, width * shown))
    this.root.visible = shown > 0.01
    const tall = SIGN.face / SIGN.w,
      drop = (SIGN.h - SIGN.face) / SIGN.w
    this.strip.visible = priced && near > 0.02
    this.face.position.y = 0
    this.strip.position.set(0, -tall / 2 + drop / 2 - drop * near, -0.01)
  }
  // Whether a box, in the -1 to 1 of the screen, lies over any of its writing.
  under(camera: Camera, left: number, bottom: number, right: number, top: number) {
    if (!this.root.visible) return false
    const tall = SIGN.face / SIGN.w / 2
    const low = this.strip.visible ? this.strip.position.y - (SIGN.h - SIGN.face) / SIGN.w / 2 : -tall
    // Measured where it hangs, so its bobbing never uncovers anything.
    this.root.position.y -= this.bob
    this.root.updateWorldMatrix(true, false)
    this.root.position.y += this.bob
    // It faces the camera, so two corners give the whole of it.
    const a = this.root.localToWorld(corner.set(-0.5, Math.min(low, -tall), 0)).project(camera)
    const { x, y } = a
    const b = this.root.localToWorld(corner.set(0.5, tall, 0)).project(camera)
    return right > x && left < b.x && top > y && bottom < b.y
  }
  dispose() {
    this.face.geometry.dispose()
    this.strip.geometry.dispose()
    this.face.material.dispose()
    this.map.dispose()
  }
}

// A line this wide either side of where `d` is 0, soft over one pixel.
const line = (d: Shade, w: number): Shade => {
  const px = d.fwidth().toVar()
  return d.abs().smoothstep(px.negate().add(w), px.add(w)).oneMinus()
}
// The ring on the floor: an arc for each voter that lights when theirs is here,
// chevrons that point in, and a disc that fills as the choice settles.
export const ballot = Fn(
  ([at, tone, seats, votesHere, filled, turn]: [Shade, Shade, Shade, Shade, Shade, Shade]) => {
    const TAU = 6.2831853
    const r = length(at).toVar()
    const a: Shade = atan(at.x, at.y.negate()).div(TAU).add(0.5)
    // Arcs are counted from the front, so the first voter's faces the camera.
    const cell = a.mul(seats).toVar()
    const split = cell.fract().toVar()
    const between: Shade = min(split, split.oneMinus())
    const gap = between.mul(TAU).mul(r).div(seats)
    const cut = seats.greaterThan(1.5).select(gap.smoothstep(0.03, 0.05), 1).toVar()
    const on = votesHere.step(cell.floor().add(0.5)).toVar()
    const dark = line(r.sub(1), 0.085).mul(cut)
    const rim = line(r.sub(1), 0.05).mul(cut).toVar()
    const wing = a.mul(8).add(turn).fract().sub(0.5).abs().mul(2).toVar()
    const tip = line(r.sub(1.15).add(wing.mul(0.16)), 0.035)
    const arrow = wing.smoothstep(0.2, 0.26).oneMinus().mul(tip).toVar()
    const inner = r.div(0.93).toVar()
    const begun = filled.step(0.001).toVar()
    const disc = inner.smoothstep(filled.sub(0.02), filled).oneMinus().mul(begun).toVar()
    const edge = line(inner.sub(filled), 0.022).mul(begun).toVar()
    const hem = line(inner.sub(filled), 0.05).mul(begun).toVar()
    const haze = smoothstep(0.2, 1, r).oneMinus().mul(0.12).toVar()
    const lit: Shade = max(rim.mul(mix(0.42, 1, on)), max(arrow, max(disc.mul(hem.oneMinus()), haze.mul(4))))
    const color = lit.mix(vec3(0.06, 0.05, 0.09), tone)
    const alpha = max(max(dark, arrow.mul(0.9)), max(disc.mul(0.5), max(max(edge, hem.mul(0.8)), haze)))
    return vec4(mix(color, vec3(1, 0.99, 0.93), max(edge, rim.mul(on).mul(0.35))), alpha)
  },
)
function ring() {
  const uniforms = {
    tone: uniform(new Color()),
    seats: uniform(1),
    votesHere: uniform(0),
    filled: uniform(0),
    shown: uniform(0),
    turn: uniform(0),
  }
  const { tone, seats, votesHere, filled, shown, turn } = uniforms
  const at: Shade = varying(positionGeometry.xy)
  const material = new Drawn(uniforms, {
    transparent: true,
    depthWrite: false,
    fragmentNode: Fn(() => {
      const c = ballot(at, tone, seats, votesHere, filled, turn).toVar()
      Discard(length(at).greaterThan(1.24))
      return display(c.rgb).toVec4(c.a.mul(shown))
    })(),
  })
  const mesh = new Mesh(new PlaneGeometry(2.5, 2.5), material)
  mesh.rotation.x = -Math.PI / 2
  mesh.renderOrder = 7.5
  return { mesh, uniforms, material }
}

// The card itself, struck as a coin that hangs in the light of its chest.
function coin() {
  const root = new Group()
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 256
  const map = new CanvasTexture(canvas)
  map.colorSpace = SRGBColorSpace
  const body = new MeshBasicMaterial({ fog: false, toneMapped: false })
  const rim = new MeshBasicMaterial({ color: 0x14101c, fog: false, toneMapped: false })
  const print = new MeshBasicMaterial({ map, transparent: true, fog: false, toneMapped: false })
  const disc = new Mesh(new CylinderGeometry(0.5, 0.5, 0.13, 6).rotateX(Math.PI / 2), body)
  const back = new Mesh(new CylinderGeometry(0.57, 0.57, 0.09, 6).rotateX(Math.PI / 2), rim)
  const face = new Mesh(new PlaneGeometry(0.82, 0.82), print)
  const tail = new Mesh(face.geometry, print)
  face.position.z = 0.075
  tail.position.z = -0.075
  tail.rotation.y = Math.PI
  root.add(disc, back, face, tail)
  return {
    root,
    draw(id: CardId) {
      const ctx = canvas.getContext('2d')!
      ctx.clearRect(0, 0, 256, 256)
      ctx.save()
      ctx.translate(20, 20)
      ctx.scale(9, 9)
      ctx.lineJoin = ctx.lineCap = 'round'
      ctx.lineWidth = 2.1
      ctx.strokeStyle = '#14101c'
      ctx.stroke(new Path2D(cardPath(id)))
      ctx.restore()
      map.needsUpdate = true
      body.color.set(cardColor(id))
    },
    dispose() {
      for (const mesh of [disc, back, face]) mesh.geometry.dispose()
      for (const m of [body, rim, print]) m.dispose()
      map.dispose()
    },
  }
}

const WIDE = { far: 6.4, near: 6.8, lever: 4.4 }
export class Rewards {
  readonly root = new Group()
  private readonly stations = [0, 1, 2].map((i) => ({
    model: new Station(i === LEVER),
    sign: new Sign(),
    ring: ring(),
    coin: i === LEVER ? undefined : coin(),
    near: 0,
    fill: 0,
  }))
  private offer = ''
  private draft?: Draft
  private elapsed = 0
  private settled = -1

  constructor() {
    for (const s of this.stations) {
      this.root.add(s.model.root, s.sign.root, s.ring.mesh)
      if (s.coin) this.root.add(s.coin.root)
      s.sign.draw(s.model.pulls ? undefined : 'volatile')
    }
    this.root.visible = false
  }

  // `self` is undefined on a shared screen, where anyone close opens a chest.
  // `offset` is how far the floor under a point has fallen as the tower moves.
  update(
    game: Game,
    dt: number,
    camera: Camera,
    calm: boolean,
    self: string | undefined,
    offset: (x: number, z: number) => number,
  ) {
    const { draft } = game
    if (draft) this.arrive(game, draft)
    else if (calm || game.phase !== 'ascend') this.draft = undefined
    this.root.visible = !!this.draft
    if (!this.draft) {
      this.offer = ''
      return
    }
    this.elapsed += dt
    if (draft) this.draft = draft
    const { spots, votes, won } = this.draft
    const world = ecs(game)
    const voters = votersOf(world.humans, world.rivals)
    const leaders = leading(votes, voters)
    const state = standing(votes, voters)
    const settling = won !== undefined
    if (settling) this.settled = this.settled < 0 ? 0 : this.settled + dt
    const opened = settling ? this.settled : 0
    const lens = camera as PerspectiveCamera
    const narrow = lens.aspect < 1
    // The other signs step back while somebody reads one.
    const reading = Math.max(...this.stations.map((s) => s.near))
    for (let i = 0; i < 3; i++) {
      const s = this.stations[i]
      const { x, z } = spots[i]
      const { root } = s.model
      const mine = won === i
      const arrived = calm ? 1 : Math.min(1, Math.max(0, (this.elapsed - DROPS[i].from) / DROP))
      const fell = offset(x, z)
      const floor = ground(game, spots[i]) + fell
      // They drop out of the dark over the court and bounce once.
      const u = arrived * BOUNCE
      const high = u < 1 ? 13 * (1 - u * u) : 1.5 * Math.max(0, 1 - ((u - 1.18) / 0.18) ** 2)
      const gone = settling && !mine ? ease((opened - 0.15) / 0.6) : 0
      root.position.set(x, floor + (calm ? 0 : high) - 1.9 * gone, z)
      root.visible = arrived > 0 && gone < 1 && fell > -40
      // Turned a little towards the middle of the court.
      root.rotation.y = MathUtils.clamp(-x * 0.055, -0.4, 0.4)
      const squash =
        calm || u < 1 ? 0 : Math.sin(Math.min(1, (u - 1) / 0.36) * Math.PI * 2) * 0.1 * (BOUNCE - u) * 2.7
      root.scale.set(1 + squash, 1 - squash, 1 + squash)

      const visitor = world.team.some(
        (a) =>
          a.hp > 0 &&
          (self === undefined ? !a.bot : a.id === self) &&
          Math.hypot(a.x - x, a.z - z) < RINGS[i] + EARSHOT,
      )
      // The one that wins stays open for whoever is reading it.
      const close = (!settling || mine) && visitor && arrived === 1 ? 1 : 0
      s.near = calm ? close : MathUtils.damp(s.near, close, 9, dt)
      const backed = voters.some((a) => votes[a.id] === i)
      const breath = calm ? 0 : Math.sin(this.elapsed * 2.1 + i * 2) * 0.5 + 0.5
      const lid = s.model.pulls
        ? mine
          ? 1
          : 0
        : mine
          ? 1
          : settling
            ? 0
            : arrived < 1
              ? 0
              : backed || visitor
                ? 0.42
                : 0.1 + 0.03 * breath
      s.model.swing(dt, lid, calm)

      const shown = arrived < 1 ? 0 : ease((this.elapsed - DROPS[i].from - DROP) / 0.25)
      const leave = settling
        ? mine
          ? 1 - ease((opened - REVEAL[i] + 0.9) / 0.4)
          : 1 - ease(opened / 0.22)
        : 1
      s.sign.near = s.near
      const width =
        (s.model.pulls ? WIDE.lever : MathUtils.lerp(WIDE.far, WIDE.near, s.near)) *
        (narrow ? 0.86 : 1) *
        (1 - 0.4 * Math.max(0, reading - s.near))
      s.sign.pose(width, s.near, shown * leave, !s.model.pulls)
      // Clear of the chest behind it, and of the coin once that rises.
      const above = s.model.pulls ? 2.9 : 3.5 + Math.max(1.9 * s.near, mine ? 1.6 * ease(opened / 0.4) : 0)
      s.sign.bob = calm ? 0 : 0.06 * Math.sin(this.elapsed * 1.7 + i)
      s.sign.root.position.set(x, floor + above + s.sign.bob, z - 0.5)
      s.sign.root.quaternion.copy(camera.quaternion)

      const { uniforms, mesh } = s.ring
      mesh.position.set(x, floor + 0.06, z)
      mesh.scale.setScalar(RINGS[i] * (calm ? 1 : 1 + 0.35 * (1 - shown)))
      mesh.visible = fell > -0.5 && shown * (1 - gone) > 0
      const limit = state === 'agreed' ? VOTE.agreed : state === 'tied' ? VOTE.tied : VOTE.patience
      const clock = !settling && leaders.includes(i as 0) ? 1 - game.timer / limit : mine ? 1 : 0
      s.fill = calm ? clock : MathUtils.damp(s.fill, clock, clock < s.fill ? 9 : 22, dt)
      uniforms.filled.value = s.fill
      uniforms.shown.value = shown * (1 - gone) * (settling && mine ? 1 - ease((opened - 0.5) / 0.5) : 1)
      uniforms.seats.value = Math.max(1, voters.length)
      uniforms.votesHere.value = voters.filter((a) => votes[a.id] === i).length
      uniforms.turn.value = 0

      if (s.coin) {
        // It hides in the light, rises as somebody comes close, and leaves the
        // chest for good when it wins.
        const { root: medal } = s.coin
        const lift = mine ? ease(opened / 0.5) : 0
        const rise = MathUtils.lerp(s.near * 0.42, 1, lift)
        const away = mine ? ease((opened - REVEAL[i] + 1.1) / 0.4) : 0
        medal.visible = root.visible && s.model.open > 0.2 && away < 1
        medal.position.set(x, floor + 0.8 + rise * 0.75 + lift * 0.8, z + 0.1 + lift * 0.5)
        medal.quaternion.copy(camera.quaternion)
        medal.rotateY(calm ? 0 : mine ? 12 * (1 - ease(opened / 0.9)) : Math.sin(this.elapsed * 1.6) * 0.5)
        medal.scale.setScalar(Math.max(0.001, (0.7 + 0.7 * lift) * (1 - away)))
      }
    }
  }

  covers(camera: Camera, left: number, bottom: number, right: number, top: number) {
    return this.root.visible && this.stations.some((s) => s.sign.under(camera, left, bottom, right, top))
  }

  private arrive(game: Game, draft: Draft) {
    const offer = draft.offer.join() + game.wave
    if (offer === this.offer) return
    this.offer = offer
    this.draft = draft
    // Someone who joins late finds them already standing.
    this.elapsed = game.timer < VOTE.patience - 0.5 || draft.won !== undefined ? 5 : 0
    this.settled = -1
    this.stations.forEach((s, i) => {
      s.near = s.fill = 0
      s.model.open = 0
      const color = i === LEVER ? PLAIN : cardColor(draft.offer[i])
      s.model.dye(color)
      s.ring.uniforms.tone.value.set(color)
      s.sign.draw(i === LEVER ? undefined : draft.offer[i])
      s.coin?.draw(draft.offer[i])
    })
  }

  dispose() {
    for (const s of this.stations) {
      s.model.dispose()
      s.sign.dispose()
      s.ring.mesh.geometry.dispose()
      s.ring.material.dispose()
      s.coin?.dispose()
    }
  }
}
