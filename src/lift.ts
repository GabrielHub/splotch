import { CanvasTexture, Group, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace } from 'three'
import { ground } from './collision'
import type { Game, Point } from './model'

// A pair of inked cutouts: the arch stands on the newly raised bridge,
// with a moving trail of chevrons on the approach. Both share one atlas.
export function makeLift() {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 1024
  const ctx = canvas.getContext('2d')!
  const ink = '#14101c'
  const gold = '#ffe000'
  const path = (d: string, color: string, width = 0) => {
    const shape = new Path2D(d)
    if (width) {
      ctx.strokeStyle = ink
      ctx.lineWidth = width
      ctx.stroke(shape)
    }
    ctx.fillStyle = color
    ctx.fill(shape)
  }
  const glow = ctx.createLinearGradient(0, 95, 0, 490)
  glow.addColorStop(0, '#ffc400')
  glow.addColorStop(0.84, '#fff780')
  glow.addColorStop(1, '#ffffff')
  ctx.fillStyle = glow
  ctx.fill(new Path2D('M70 465V184L256 37L442 184V465Z'))
  for (const side of [1, -1]) {
    ctx.save()
    ctx.translate(256, 0)
    ctx.scale(side, 1)
    path('M-3 12L212 154V404H165V184L-3 68Z', gold, 22)
    path('M154 476V338L212 296L202 333L236 313V476Z', '#fffaf3', 22)
    path('M-1 100L129 201V307L-1 211Z', ink)
    path('M-1 247L97 318V373L-1 301Z', ink)
    path('M-2 112L115 204V270L-2 192Z', '#fffdf0')
    for (let i = 0; i < 5; i++) ctx.fillRect(28 + i * 28, 410 - (i % 3) * 24, 6, 70)
    ctx.restore()
  }
  path('M16 463H496L478 501H34Z', gold, 18)
  for (let i = 0; i < 3; i++) {
    ctx.save()
    ctx.translate(256, 540 + i * 160)
    ctx.scale(1 - i * 0.13, 1)
    path('M-185 68L0 0L185 68V120L0 62L-185 120Z', gold, 26)
    ctx.restore()
  }
  const map = new CanvasTexture(canvas)
  map.colorSpace = SRGBColorSpace
  const mat = new MeshBasicMaterial({ map, transparent: true, depthWrite: false, fog: false })
  const group = new Group()
  const panel = (w: number, h: number, offset: number) => {
    const geo = new PlaneGeometry(w, h)
    const uv = geo.attributes.uv
    for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * 0.5 + offset)
    const mesh = new Mesh(geo, mat)
    group.add(mesh)
    return mesh
  }
  const arch = panel(5.6, 5.6, 0.5)
  arch.rotation.x = -0.5
  const steps = panel(4.1, 4.4, 0)
  steps.rotation.x = -Math.PI / 2
  group.visible = false
  let elapsed = 0
  return {
    group,
    update(g: Game, lift: Point, dt: number, calm: boolean) {
      group.visible = g.phase === 'exit'
      if (!group.visible) {
        elapsed = 0
        return
      }
      elapsed += dt
      const rise = calm ? 1 : Math.min(1, elapsed * 2)
      group.position.set(lift.x, 0, lift.z)
      arch.position.set(0, ground(g, lift) + 2.45 * rise, -1.25)
      arch.scale.y = rise
      steps.position.set(0, 0.09, 3.15 + (calm ? 0 : Math.cos(elapsed * 5) * 0.21))
      mat.opacity = rise
    },
    dispose() {
      arch.geometry.dispose()
      steps.geometry.dispose()
      mat.dispose()
      map.dispose()
    },
  }
}
