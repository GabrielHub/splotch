import { FOLD, REACH, SHAPES, THROW, type Family } from './footprint.ts'

export const FAMILIES = Object.keys(SHAPES) as Family[]
const slots = Math.max(...FAMILIES.map((f) => SHAPES[f].length))
const waves = FAMILIES.flatMap((f) =>
  Array.from({ length: slots }, (_, i) => SHAPES[f][i] ?? ([1, 0, 0, 0, 0] as const)),
)
const real = (n: number) => n.toFixed(4)

// The outline in footprint.ts, for marks drawn on the ground. A cut holds the
// world position that seeds the edge, its family and the heading of the splash.
export const contourShader = /* glsl */ `
const vec4 WAVES[${waves.length}]=vec4[](${waves.map(([n, h, , e, s]) => `vec4(${[n, h, e, s].map(real)})`)});
const float CUTS[${waves.length}]=float[](${waves.map(([, , cut]) => real(cut))});
float contour(vec4 cut,float heading){
  float a=heading-cut.w;
  float r=1.+${real(THROW[0])}*cos(a)+${real(THROW[1])}*cos(2.*a);
  int first=int(cut.z+.5)*${slots};
  for(int i=first;i<first+${slots};i++){
    vec4 wave=WAVES[i];
    float t=wave.x*heading+dot(wave.zw,cut.xy);
    r+=wave.y*(CUTS[i]==0. ? cos(t) : CUTS[i]*(2.*abs(cos(t*.5))-${real(FOLD)}));
  }
  return clamp(r,${real(REACH.min)},${real(REACH.max)});
}
`

// Fire is printed like everything else: a key line and four flat plates. The
// dye plate carries a strip of halftone where it meets the orange.
export const fireShader = /* glsl */ `
const vec3 KEY=vec3(.055,.034,.105);
// 'change' is the fwidth of the heat. A shader that prints fire in only some of
// its branches measures it outside them. See magic.ts.
vec3 plates(float heat,float dots,float change){
  float w=clamp(change*.6,.003,.05);
  vec3 c=mix(KEY,vec3(.74,.055,.12),smoothstep(-w,w,heat-.13));
  c=mix(c,vec3(1.,.33,.045),smoothstep(-w,w,heat-.4+.1*dots));
  c=mix(c,vec3(1.,.76,.13),smoothstep(-w,w,heat-.61));
  return mix(c,vec3(1.,.98,.8),smoothstep(-w,w,heat-.83));
}
vec3 plates(float heat,float dots){ return plates(heat,dots,fwidth(heat)); }
// Coverage of the key line and everything inside it.
float plateEdge(float heat,float change){
  float w=clamp(change*.6,.003,.05);
  return smoothstep(-w,w,heat-.03);
}
float plateEdge(float heat){ return plateEdge(heat,fwidth(heat)); }
// One on the paper between dots, minus one at the center of each.
float halftone(vec2 p){
  vec2 cell=mat2(.92,.39,-.39,.92)*p;
  float ink=smoothstep(.0,.62,length(fract(cell)-.5))*2.-1.;
  // Blend to the cell's average as a dot shrinks below a pixel. The
  // stepped flame stays sharp without the dot pattern flickering in motion.
  vec2 width=fwidth(cell);
  return mix(ink,.286,smoothstep(.32,.81,max(width.x,width.y)));
}
`
