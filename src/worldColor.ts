import { Color } from 'three'

// The colors each place had before they were washed away. A fight brings them
// back wherever it lands, so what stays on the ground is one planned picture
// and never a record of which spells were cast.
//
// Keep every tone paler and duller than a live spell.
type Scheme = { ground: string; second: string; accent: string }
const COURT = { ground: '#fbe3c8', second: '#bfd0dd', accent: '#fff6e4' }
export const SCHEMES: readonly Scheme[] = [
  COURT,
  { ground: '#cbe3e0', second: '#a9c2d8', accent: '#f8f0d8' },
  { ground: '#dfe9f8', second: '#c8bde6', accent: '#fbf5ff' },
  { ground: '#cdd9ab', second: '#f7ecce', accent: '#ecc0bc' },
  { ground: '#ecb798', second: '#b5a6a8', accent: '#f0d79c' },
  { ground: '#b7b9da', second: '#e4d29c', accent: '#f7f1e2' },
]
// Enamel for crates and gates where the floor has no color card of its own.
export const COVER = '#e58a6c'

export function worldColor() {
  const tones = [new Color(), new Color(), new Color()]
  const motif = { value: 0 }
  return {
    tones: { value: tones },
    motif,
    set(floor: number) {
      const { ground, second, accent } = SCHEMES[floor] ?? COURT
      tones[0].set(ground)
      tones[1].set(second)
      tones[2].set(accent)
      motif.value = SCHEMES[floor] ? floor : 0
    },
  }
}

// Large flat shapes in world space. They need no knowledge of the layout, so
// any court cut out of the page keeps a whole composition.
export const worldColorShader = /* glsl */ `
uniform vec3 tones[3];
uniform float motif;
float plate(float d){
  float w=max(.012,.7*fwidth(d));
  return smoothstep(-w,w,d);
}
vec3 worldColor(vec2 p){
  float r=length(p), a=atan(p.y,p.x);
  float second, accent;
  if(motif<.5){
    // Versus: broad chevrons folded about the middle of the court.
    float fold=mod(abs(p.x)*.8+abs(p.y)+1.5,11.);
    second=2.7-abs(fold-5.5);
    accent=.22-abs(abs(fold-5.5)-3.4);
  } else if(motif<1.5){
    // Floodgate: long swells rolling through the lock.
    float swell=p.y+1.1*sin(p.x*.42)+.4*sin(p.x*.93+1.);
    second=abs(mod(swell,8.)-4.)-2.1;
    accent=.26-abs(abs(mod(swell,8.)-4.)-1.5);
  } else if(motif<2.5){
    // Spillway: plates of ice split along three bearings.
    float u=dot(p,vec2(.94,.34)), v=dot(p,vec2(-.5,.87));
    float shard=abs(mod(u+.35*abs(mod(v,9.)-4.5),7.)-3.5);
    second=shard-2.;
    accent=.24-abs(shard-1.45);
  } else if(motif<3.5){
    // Glasshouse: beds between curved paths, with a rose at the middle.
    float petal=6.2+1.5*cos(6.*a);
    float path=abs(mod(p.x+1.7*sin(p.y*.33),10.)-5.);
    second=max(1.-path,.5-abs(r-petal));
    accent=min(petal-1.6-r,r-3.1);
  } else if(motif<4.5){
    // Type Foundry: molten channels stepping between the moulds. Hellbox
    // warns in rings and squares, so the floor has none.
    float bend=clamp(abs(mod(p.x,12.)-6.)-1.5,0.,3.);
    float channel=abs(mod(p.y+1.6*bend,8.)-4.);
    second=channel-2.4;
    accent=.24-abs(channel-1.75);
  } else {
    // Crown Press: rays, and the plate they are printed from.
    float ray=abs(mod(a*8./3.14159+.5,2.)-1.)-.62;
    second=ray*r*.36;
    second=r<5.4 ? -1. : second;
    accent=.34-abs(max(abs(p.x)+abs(p.y)*.42,abs(p.y)+abs(p.x)*.42)-6.6);
  }
  return mix(mix(tones[0],tones[1],plate(second)),tones[2],plate(accent));
}
`
