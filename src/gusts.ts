import { Vector4, type IUniform } from 'three'
import type { GameEvent, Point } from './model.ts'

// The air a big blow shoves outward. Whatever is loose on the court leans on
// it: flakes and seeds, tufts, scarves and coats. Nothing in the match reads
// it, so a gust can't move a fighter or a spell.
const MOST = 4
const LIFE = 1.7
// Metres a second the front travels.
const FRONT = 24
const reach = (power: number) => 4 + 5 * power

// Where each one started, how old it is, and its strength.
export const gusts: IUniform<Vector4[]> = {
  value: Array.from({ length: MOST }, () => new Vector4(0, 0, LIFE, 0)),
}

export function stillAir() {
  for (const g of gusts.value) g.set(0, 0, LIFE, 0)
}

export function gust(e: GameEvent) {
  if (e.small || e.hazard === 'echo') return
  let power = 0
  if (e.kind === 'impact' && (e.heavy || e.hazard || e.r >= 2.2))
    power = Math.min(1, e.r * (e.heavy || e.hazard ? 0.24 : 0.16))
  // A surge, a cone of fire or a run of vines leaves the hand with a shove.
  if (e.kind === 'wash' && e.heavy) power = 0.45 + 0.4 * (e.charge ?? 0)
  if (!power) return
  // Give up the one with the least left in it.
  let spent = gusts.value[0]
  const left = (g: Vector4) => g.w * (1 - g.z / LIFE)
  for (const g of gusts.value) if (left(g) < left(spent)) spent = g
  if (left(spent) < power) spent.set(e.x, e.z, 0, power)
}

export function blow(dt: number) {
  for (const g of gusts.value) if (g.w && (g.z += dt) >= LIFE) g.w = 0
}

// The push at a point. It arrives with the front, then swings back and settles.
export function draught(x: number, z: number, out: Point) {
  out.x = out.z = 0
  for (const g of gusts.value) {
    if (!g.w) continue
    const dx = x - g.x,
      dz = z - g.y
    const d = Math.hypot(dx, dz)
    const near = 1 - d / reach(g.w)
    const t = g.z - d / FRONT
    if (near <= 0 || t <= 0) continue
    const push = (g.w * near * Math.min(1, t * 20) * Math.exp(-4.5 * t) * Math.cos(9 * t)) / Math.max(0.3, d)
    out.x += dx * push
    out.z += dz * push
  }
  return out
}

// How far the same blows have carried something adrift, in metres. It eases
// home again long after the front has passed, too slowly to look pulled.
export const gustShader = /* glsl */ `
uniform vec4 gusts[${MOST}];
vec3 blown(vec2 p){
  vec3 at=vec3(0.);
  for(int i=0;i<${MOST};i++){
    vec4 g=gusts[i];
    if(g.w<=0.) continue;
    vec2 away=p-g.xy;
    float d=length(away), near=1.-d/(4.+5.*g.w), t=g.z-d/${FRONT.toFixed(1)};
    if(near<=0. || t<=0.) continue;
    float carry=g.w*near*(1.-exp(-9.*t))*(1.-smoothstep(.25,1.,g.z/${LIFE.toFixed(1)}));
    at+=carry*vec3(6.*away/max(d,.3),1.5).xzy;
  }
  return at;
}
`
