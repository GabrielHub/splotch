import { EqualStencilFunc } from 'three'
import { CRATER } from './collision.ts'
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

// Red holds how far each stone has sunk, green whether there is one.
export const FLOOR_CELLS = 25

export const floorShader = /* glsl */ `
uniform sampler2D elevation;
float floorAt(vec2 p){
  return -textureLod(elevation,p/float(${FIELD})+.5,0.).r*float(${CRATER});
}
`

// Follow the line of sight from anywhere on it down to the stone.
export const settleShader = /* glsl */ `
${floorShader}
vec3 settle(vec3 seen,float lift){
  vec3 ray=seen-cameraPosition;
  ray/=min(-.05,ray.y);
  // Per metre climbed. The floor lies between here and the deepest crater.
  vec3 top=seen+ray*(lift-seen.y);
  float high=-floorAt(top.xz);
  if(high<.002) return top;
  float a=0., b=float(${-CRATER}), low=floorAt((top+ray*b).xz)-b;
  float fb=-low, y=0.;
  float fa=high;
  for(int i=0;i<5;i++){
    y=mix(a,b,clamp(fa/max(1e-4,fa-fb),.06,.94));
    float f=y-floorAt((top+ray*y).xz);
    if(f>0.){ a=y; fa=f; } else { b=y; fb=f; }
  }
  y=mix(a,b,clamp(fa/max(1e-4,fa-fb),0.,1.));
  return top+ray*y;
}
bool stoneAt(ivec2 at){
  return texelFetch(elevation,at+${(FLOOR_CELLS - 1) / 2},0).g>.5;
}
// The curb straddles the rim, so a mark runs on over all of it.
bool paved(vec2 p){
  vec2 q=p*.5+.5;
  ivec2 cell=ivec2(floor(q));
  if(stoneAt(cell)) return true;
  vec2 f=q-floor(q);
  ivec2 near=ivec2(step(.88,f)-step(f,vec2(.12)));
  return near!=ivec2(0) && (stoneAt(cell+ivec2(near.x,0)) || stoneAt(cell+ivec2(0,near.y)) || stoneAt(cell+near));
}
`
