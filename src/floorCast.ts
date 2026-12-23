import { EqualStencilFunc, ReplaceStencilOp, type Material, type Mesh } from 'three'
import { CRATER } from './collision.ts'
import { pagesShader } from './floorPages.ts'
import { FLOOR_INK } from './layers.ts'
import { FIELD } from './sunlight.ts'

// Whatever is drawn on the court lies on the stone a player sees. The paving
// marks its visible pixels, so a mark there needs no depth test that a tilted
// shard could win, and never spills onto a fighter or a wall.
export const onPaving = {
  depthTest: false,
  stencilWrite: true,
  stencilFunc: EqualStencilFunc,
  stencilRef: FLOOR_INK,
} as const

// The court goes after the other solid things and marks where it shows. The
// scenery and the sky follow, so nothing is drawn under it only to be covered.
// Scenery that stands in front of the court takes its marks away again.
export function layPaving(mesh: Mesh, material: Material, scenery = false) {
  mesh.renderOrder = scenery ? 2.55 : 2.5
  material.stencilZPass = ReplaceStencilOp
  mesh.onBeforeRender = () => {
    material.stencilWrite = true
    material.stencilRef = scenery ? 0 : FLOOR_INK
  }
  mesh.onAfterRender = () => {
    material.stencilWrite = false
  }
}

// Red holds how far each stone has sunk, green whether there is one. Both are
// kept for the closed floor. Give the material `floorPages` as uniforms too.
export const FLOOR_CELLS = 25

export const floorShader = /* glsl */ `
${pagesShader}
uniform sampler2D elevation;
float floorAt(vec2 p){
  return -textureLod(elevation,board(p).xy/float(${FIELD})+.5,0.).r*float(${CRATER});
}
`

// Follow the line of sight from a point near the stone to the stone itself. The
// court is seen from well above, so each guess lands far closer than the last.
export const settleShader = /* glsl */ `
${floorShader}
const float DEEP=float(${-CRATER});
// Sideways travel for each metre climbed.
vec3 sight(vec3 seen){
  vec3 ray=seen-cameraPosition;
  return ray/min(-.05,ray.y);
}
vec3 settle(vec3 seen,float lift){
  vec3 ray=sight(seen);
  vec3 top=seen+ray*(lift-seen.y);
  float a=clamp(seen.y-lift,DEEP,0.);
  float b=floorAt((top+ray*a).xz);
  float off=b-a;
  for(int i=0;i<2;i++){
    float next=floorAt((top+ray*b).xz)-b;
    float turn=off-next;
    float c=b+(b-a)*(abs(turn)>1e-4 ? clamp(next/turn,-1.5,1.5) : 0.);
    a=b; off=next;
    b=clamp(c,DEEP,0.);
  }
  return top+ray*b;
}
// Whether the line of sight stays further than this from a spot on the court,
// however deep the stone lies. Cheap enough to ask before looking for it.
bool misses(vec3 seen,vec2 spot,float far){
  vec3 ray=sight(seen);
  vec2 from=seen.xz-ray.xz*seen.y-spot, down=ray.xz*DEEP;
  vec2 near=from+down*clamp(-dot(from,down)/max(1e-6,dot(down,down)),0.,1.);
  return dot(near,near)>far*far;
}
bool stoneAt(ivec2 at){
  return texelFetch(elevation,at+${(FLOOR_CELLS - 1) / 2},0).g>.5;
}
// The curb straddles the rim, so a mark runs on over all of it.
bool paved(vec2 p){
  // Nothing lies on the air between two pages.
  vec3 on=board(p);
  if(on.z<.5) return false;
  vec2 q=on.xy*.5+.5;
  ivec2 cell=ivec2(floor(q));
  if(stoneAt(cell)) return true;
  vec2 f=q-floor(q);
  ivec2 near=ivec2(step(.88,f)-step(f,vec2(.12)));
  return near!=ivec2(0) && (stoneAt(cell+ivec2(near.x,0)) || stoneAt(cell+ivec2(0,near.y)) || stoneAt(cell+near));
}
`
