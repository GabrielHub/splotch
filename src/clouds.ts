import { BackSide, Color, Mesh, PlaneGeometry, ShaderMaterial, SphereGeometry, Vector2 } from 'three'
import { penWeight } from './resolution.ts'

const SPAN = 180
const slate = new Color(0x8f93ad)

// The sky under the court is part of the drawing. Banks of cloud in four flat
// tones, a screen of dots between them and a broken pen line along the crests.
// Keep every tone darker than the stone so the court holds the brightest page.
export function makeClouds() {
  const time = { value: 0 }
  const tint = { value: new Color() }
  // 1 where the court stands above the weather, with the low sun on it.
  const dusk = { value: 0 }
  // One step across the drawing towards the sun.
  const sunward = { value: new Vector2(-1.3, -1) }
  const mesh = new Mesh(
    new PlaneGeometry(SPAN, SPAN),
    new ShaderMaterial({
      uniforms: { time, tint, dusk, sunward, pen: penWeight },
      vertexShader: /* glsl */ `
      varying vec2 at;
      void main(){
        at=position.xy;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
      fragmentShader: /* glsl */ `
      uniform float time, pen, dusk;
      uniform vec3 tint;
      uniform vec2 sunward;
      varying vec2 at;
      float hash(vec2 p){
        vec3 q=fract(vec3(p.xyx)*.1031);
        q+=dot(q,q.yzx+33.33);
        return fract((q.x+q.y)*q.z);
      }
      float noise(vec2 p){
        vec2 i=floor(p), f=fract(p);
        f=f*f*f*(f*(f*6.-15.)+10.);
        return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+1.),f.x),f.y);
      }
      // Broad banks with rounded heads. The layers drift at different speeds,
      // so the banks keep reshaping. Computed rather than sampled, because an
      // 8-bit texture leaves stairs along the edge of a flat tone.
      float bank(vec2 p){
        vec2 wind=vec2(time*.52,time*.19);
        float low=noise(p*.052+wind*.05);
        float mid=noise(p*.12-wind*.07+low*1.4);
        float head=1.-abs(2.*noise(p*.27+wind*.12+mid)-1.);
        return low*.54+mid*.31+head*.15;
      }
      void main(){
        float h=bank(at);
        // Rise towards the same sun that lights the court.
        float lit=(h-bank(at+sunward))*2.6;
        vec2 grid=mat2(.92,.39,-.39,.92)*at*1.15;
        vec2 cell=fwidth(grid);
        float dots=(length(fract(grid)-.5)-.36)*(1.-smoothstep(.3,.7,max(cell.x,cell.y)));
        float tone=h+.34*lit;
        float w=max(.004,fwidth(tone)*.7);
        float a=smoothstep(-w,w,tone-LOW+.13*dots);
        float b=smoothstep(-w,w,tone-MID+.13*dots);
        float c=smoothstep(-w,w,tone-HIGH+.11*dots);
        vec3 color=mix(vec3(.03,.025,.075)+tint*.04,vec3(.085,.085,.17)+tint*.11,a);
        color=mix(color,vec3(.18,.185,.29)+tint*.2,b);
        color=mix(color,vec3(.33,.34,.46)+tint*.32,c);
        if(dusk>0.){
          vec3 warm=mix(vec3(.43,.34,.62),vec3(.68,.49,.68),a);
          warm=mix(warm,vec3(.93,.64,.63),b);
          warm=mix(warm,vec3(1.,.84,.68),c);
          color=mix(color,warm,dusk);
        }
        float line=abs(h-CREST)/max(.0001,fwidth(h));
        float nib=pen*(.7+2.3*smoothstep(-.02,.1,lit));
        color=mix(color,mix(vec3(.02,.01,.06),vec3(.4,.24,.46),dusk),(.95-.45*dusk)*(1.-smoothstep(nib-.6,nib+.6,line)));
        gl_FragColor=vec4(color,1.);
      }`,
      defines: { LOW: '.36', MID: '.52', HIGH: '.68', CREST: '.5' },
    }),
  )
  mesh.rotation.x = -Math.PI / 2
  mesh.position.y = -31
  // Above the weather there is a sky to look at. It is drawn like the clouds,
  // in flat bands with a dotted edge, and only where nothing stands before it.
  const heaven = new Mesh(
    new SphereGeometry(150, 32, 16),
    new ShaderMaterial({
      side: BackSide,
      depthWrite: false,
      uniforms: { time },
      vertexShader: /* glsl */ `
      varying vec3 way;
      void main(){
        way=position;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
      fragmentShader: /* glsl */ `
      uniform float time;
      varying vec3 way;
      float hash(vec2 p){
        vec3 q=fract(vec3(p.xyx)*.1031);
        q+=dot(q,q.yzx+33.33);
        return fract((q.x+q.y)*q.z);
      }
      float noise(vec2 p){
        vec2 i=floor(p), f=fract(p);
        f=f*f*(3.-2.*f);
        return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+1.),f.x),f.y);
      }
      void main(){
        vec3 d=normalize(way);
        // Measured from the edge of the clouds rather than the true horizon.
        float up=d.y+.16;
        float turn=atan(d.x,-d.z);
        vec2 at=vec2(turn*9.,up*22.);
        // Long thin cloud lies across the bands and catches the light below.
        float streak=noise(vec2(at.x*.55+time*.02,at.y*1.5))*.6+noise(vec2(at.x*1.6-time*.03,at.y*3.7))*.4;
        float near=max(0.,cos(turn-.62));
        float h=up*1.55-.16*near*near+.05*(streak-.5);
        vec2 grid=mat2(.92,.39,-.39,.92)*gl_FragCoord.xy/7.;
        h+=.022*(length(fract(grid)-.5)-.38);
        float w=fwidth(h)*.8+.0004;
        vec3 color=vec3(1.,.86,.6);
        color=mix(color,vec3(1.,.72,.5),smoothstep(-w,w,h-.07));
        color=mix(color,vec3(.98,.57,.52),smoothstep(-w,w,h-.17));
        color=mix(color,vec3(.84,.46,.6),smoothstep(-w,w,h-.29));
        color=mix(color,vec3(.6,.4,.66),smoothstep(-w,w,h-.43));
        color=mix(color,vec3(.38,.33,.62),smoothstep(-w,w,h-.6));
        // The sun, half behind the last bank of cloud.
        vec2 s=vec2(turn-.62,d.y+.035);
        float disc=length(s)-.105;
        float e=fwidth(disc);
        color=mix(color,color+vec3(.12,.1,.05),1.-smoothstep(-e,e,disc-.055));
        color=mix(color,vec3(1.,.97,.84),1.-smoothstep(-e,e,disc));
        float ribbon=smoothstep(.6,.63,streak)*smoothstep(.02,.12,up)*(1.-smoothstep(.45,.7,up));
        color=mix(color,mix(vec3(1.,.8,.66),vec3(.93,.62,.68),smoothstep(.1,.4,up)),ribbon*.85);
        gl_FragColor=vec4(color,1.);
      }`,
    }),
  )
  heaven.frustumCulled = false
  return {
    mesh,
    heaven,
    time,
    dusk,
    sunward: sunward.value,
    tint(color?: Color) {
      tint.value.copy(color ?? slate).convertLinearToSRGB()
    },
    dispose() {
      for (const m of [mesh, heaven]) {
        m.geometry.dispose()
        m.material.dispose()
      }
    },
  }
}
