import { Color, Vector3 } from 'three'

// The colors each place had before they were washed away. A fight brings them
// back wherever it lands, so what stays on the ground is one planned picture
// and never a record of which spells were cast.
//
// Keep every tone paler and duller than a live spell.
type Scheme = { motif: number; ground: string; second: string; accent: string }
const COURT: Scheme = { motif: 0, ground: '#fbe3c8', second: '#bfd0dd', accent: '#fff6e4' }
const FOUNDRY: Scheme = { motif: 4, ground: '#ecb798', second: '#b5a6a8', accent: '#f0d79c' }
// Look a stage up by the name on its card, so its colors follow it when the
// tower gains a floor or changes their order.
export const SCHEMES: Readonly<Record<string, Scheme>> = {
  Floodgate: { motif: 1, ground: '#cbe3e0', second: '#a9c2d8', accent: '#f8f0d8' },
  Spillway: { motif: 2, ground: '#dfe9f8', second: '#c8bde6', accent: '#fbf5ff' },
  Glasshouse: { motif: 3, ground: '#cdd9ab', second: '#f7ecce', accent: '#ecc0bc' },
  'Type Foundry': FOUNDRY,
  'Crown Press': { motif: 5, ground: '#b7b9da', second: '#e4d29c', accent: '#f7f1e2' },
  'Loose Leaf': { motif: 14, ground: '#f3cdbb', second: '#c5d6e8', accent: '#fff6e4' },
  'High Water': { motif: 15, ground: '#c98d72', second: '#9fb8cf', accent: '#f1dcc0' },
  // The paper itself. Nothing was ever printed here.
  'Clean Sheet': { motif: 0, ground: '#ffffff', second: '#ffffff', accent: '#ffffff' },
  'Final Proof': { motif: 16, ground: '#efe6d4', second: '#d5cbe6', accent: '#ffe9b0' },
  'Drowned Quarter': { motif: 8, ground: '#e8dcc0', second: '#b9d9d3', accent: '#f3c9b6' },
  'Skittle Alley': { motif: 6, ground: '#f6dfc0', second: '#f0cad7', accent: '#cfe6df' },
  'High Court': { motif: 10, ground: '#ffe3cd', second: '#d3cdf3', accent: '#ffe9b0' },
  'Counting House': { motif: 13, ground: '#d3e0cd', second: '#efe3c2', accent: '#e6c98a' },
  Bindery: { motif: 12, ground: '#efe3cb', second: '#d8c0ae', accent: '#c9d3d6' },
  'Color Kitchen': { motif: 11, ground: '#e6efe2', second: '#c6e0d8', accent: '#e9d3ea' },
  'Choir Loft': { motif: 7, ground: '#d3d8f0', second: '#aeb0d4', accent: '#f5e8c4' },
  'Lamp House': { motif: 9, ground: '#e3d3bd', second: '#b9aebb', accent: '#f6e6c0' },
}
// Enamel for crates and gates where the floor has no color card of its own.
export const COVER = '#e58a6c'

export function worldColor() {
  const tones = [new Color(), new Color(), new Color()]
  const motif = { value: 0 }
  return {
    // Metres from the middle to which the page has been wiped blank.
    bare: { value: 0 },
    // Where all of the color gets out at once, and how far it has run.
    flood: { value: new Vector3() },
    tones: { value: tones },
    motif,
    set(stage?: string) {
      const scheme = (stage && SCHEMES[stage]) || COURT
      const { ground, second, accent } = scheme
      tones[0].set(ground)
      tones[1].set(second)
      tones[2].set(accent)
      motif.value = scheme.motif
    },
  }
}

// Large flat shapes in world space. They need no knowledge of the layout, so
// any court cut out of the page keeps a whole composition.
export const worldColorShader = /* glsl */ `
uniform vec3 tones[3];
uniform float motif;
float plate(float d,float change){
  float w=max(.012,.7*change);
  return smoothstep(-w,w,d);
}
// How far inside the second tone and the accent a point lies.
vec2 worldShapes(vec2 p){
  float r=length(p), a=atan(p.y,p.x);
  float second, accent;
  if(motif>13.5){
    if(motif<14.5){
      // Loose Leaf: ruled lines and a margin, seen from the front.
      second=.32-abs(mod(p.y+1.2,3.5)-1.75);
      accent=.16-abs(p.x+11.);
    } else if(motif<15.5){
      // High Water: courses of roof tiles, each row laid over the last.
      float row=floor(p.y/2.);
      vec2 q=vec2(mod(p.x+1.25*mod(row,2.),2.5)-1.25,mod(p.y,2.));
      float tile=1.75-length(vec2(q.x*1.25,q.y));
      second=mod(row+floor((p.x+1.25*mod(row,2.))/2.5)*3.,5.)<1.5 ? tile : -1.;
      accent=.09-abs(tile);
    } else {
      // Final Proof: register marks and the four corners of the trim.
      float ring=abs(r-7.)-.2;
      vec2 q=abs(p);
      second=max(-ring,min(.22-min(q.x,q.y),r-5.));
      accent=.18-abs(max(q.x,q.y)-12.4);
    }
  } else if(motif<.5){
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
  } else if(motif<5.5) {
    // Crown Press: rays, and the plate they are printed from.
    float ray=abs(mod(a*8./3.14159+.5,2.)-1.)-.62;
    second=ray*r*.36;
    second=r<5.4 ? -1. : second;
    accent=.34-abs(max(abs(p.x)+abs(p.y)*.42,abs(p.y)+abs(p.x)*.42)-6.6);
  } else if(motif<6.5) {
    // Skittle Alley: the big tilted check of an old bowling hall.
    vec2 q=abs(mod(vec2(p.x+p.y,p.x-p.y)*.7071,12.)-6.)-3.;
    second=abs(q.x)<abs(q.y) ? q.x*sign(q.y) : q.y*sign(q.x);
    accent=.62-abs(q.x)-abs(q.y);
  } else if(motif>12.5 && motif<13.5) {
    // Counting House: a ledger, ruled into columns, with a total under each.
    float page=mod(p.x+2.,14.);
    second=min(page-8.6,13.6-page);
    float rule=min(abs(page-8.6),abs(page-13.6));
    float column=floor((p.x+2.)/14.);
    float total=abs(mod(p.y+5.*column+3.,15.)-7.5);
    accent=max(.11-rule,min(.09-abs(total-.34),second-.7));
  } else if(motif>11.5 && motif<12.5){
    // Bindery: a column of text set on every page, with a ruled margin.
    vec2 q=abs(p);
    float block=min(min(q.x-3.2,11.-q.x),min(q.y-3.2,11.-q.y));
    float rows=abs(mod(p.y,2.)-1.)-.42;
    second=min(block,rows);
    accent=.13-abs(block+.75);
  } else if(motif>7.5 && motif<8.5) {
    // Drowned Quarter: sand combed by the tide, over the bands of an old street.
    float bend=p.y+1.5*sin(p.x*.27+.6)+.5*sin(p.x*.71+p.y*.2);
    float dune=abs(mod(bend,9.)-4.5);
    second=dune-2.6;
    accent=.2-abs(dune-1.7-.35*sin(p.x*.5));
  } else if(motif>9.5 && motif<10.5) {
    // High Court: a key pattern, folded round the court in wide bands.
    vec2 q=abs(p.x)>abs(p.y) ? vec2(p.y,abs(p.x)) : vec2(p.x,abs(p.y));
    q=vec2(mod(q.x+2.5,5.)-2.5,mod(q.y-1.2,7.)-2.5);
    #define KEY(cx,cy,hx,hy) max(abs(q.x-(cx))-(hx),abs(q.y-(cy))-(hy))
    float key=min(KEY(0.,2.,2.5,.32),min(KEY(-1.9,.2,.32,2.1),KEY(-.1,-1.6,2.1,.32)));
    key=min(key,min(KEY(1.7,-.6,.32,1.3),KEY(.6,.5,1.2,.32)));
    second=-key;
    accent=.12-abs(abs(q.y-.2)-2.7);
  } else if(motif>10.5 && motif<11.5) {
    // Color Kitchen: two paints folded into each other and left half mixed.
    vec2 q=p*.34;
    q+=1.1*vec2(sin(q.y*1.3+.6),cos(q.x*1.1));
    q+=.55*vec2(sin(q.y*2.3),sin(q.x*2.1+1.7));
    float fold=sin(q.x+.7*q.y)*1.9;
    second=fold;
    accent=.2-abs(fold+.75);
  } else if(motif<7.5) {
    // Choir Loft: tall pointed windows, laid flat by the light behind them.
    float row=floor(p.y/11.);
    vec2 q=vec2(abs(mod(p.x+4.*mod(row,2.),8.)-4.),mod(p.y,11.));
    float lancet=min(min(2.7-q.x,9.8-q.y),(q.y-1.2-.42*q.x*q.x)*.6);
    second=lancet;
    accent=min(.17-abs(lancet-.55),.4);
  } else {
    // Lamp House: a floor of worn boards laid in bays, with a brass line between.
    vec2 q=mod(p+vec2(5.*mod(floor((p.y+4.)/8.),2.),4.),vec2(10.,8.));
    float bay=min(min(q.x,10.-q.x),min(q.y,8.-q.y));
    second=.9-abs(mod(q.x+q.y*.5,4.)-2.);
    second=min(second,bay-.7);
    accent=.13-abs(bay-.35);
  }
  return vec2(second,accent);
}
// 'change' is the fwidth of the shapes. See the note in printMaterial.ts.
vec3 worldColor(vec2 shapes,vec2 change){
  return mix(mix(tones[0],tones[1],plate(shapes.x,change.x)),tones[2],plate(shapes.y,change.y));
}
`
