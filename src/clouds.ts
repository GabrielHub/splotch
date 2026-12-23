import { BackSide, Color, Mesh, PlaneGeometry, ShaderMaterial, SphereGeometry, Vector2, Vector3 } from 'three'
import { penWeight } from './resolution.ts'
import { sunlight } from './sunlight.ts'

// Towards the sun that lights the sky and the clouds. It hangs lower than the
// one that lights the stone.
export const LOW_SUN = new Vector3(0.5, 0.2, -0.82).normalize()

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
      uniforms: { time, tint, dusk, sunward, pen: penWeight, gloom: sunlight.gloom },
      vertexShader: /* glsl */ `
      varying vec2 at;
      void main(){
        at=position.xy;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
      fragmentShader: /* glsl */ `
      uniform float time, pen, dusk, gloom;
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
        // With no sun over the tower there is only a hint of cloud below it.
        gl_FragColor=vec4(color*(1.-.93*gloom),1.);
      }`,
      defines: { LOW: '.36', MID: '.52', HIGH: '.68', CREST: '.5' },
    }),
  )
  mesh.rotation.x = -Math.PI / 2
  mesh.position.y = -31
  // After the paving, so the sky is only drawn where the court leaves it bare.
  mesh.renderOrder = 2.6
  // The sky that lights the clouds. Only where nothing stands before it.
  const heaven = new Mesh(
    new SphereGeometry(150, 32, 16),
    new ShaderMaterial({
      side: BackSide,
      depthWrite: false,
      uniforms: { time, sun: { value: LOW_SUN } },
      vertexShader: /* glsl */ `
      varying vec3 way;
      void main(){
        way=position;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
      fragmentShader: /* glsl */ `
      uniform float time;
      uniform vec3 sun;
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
      float wisps(vec2 p){
        float v=0.,a=.5;
        for(int i=0;i<5;i++){ v+=a*noise(p); p=mat2(1.7,1.1,-1.1,1.7)*p+3.; a*=.52; }
        return v;
      }
      void main(){
        vec3 d=normalize(way);
        float c=max(0.,dot(d,sun));
        float up=max(0.,d.y+.03);
        // Thick air near the horizon keeps only the warm end of the light.
        vec3 color=mix(vec3(.95,.36,.1),vec3(.52,.18,.2),smoothstep(0.,.16,up));
        color=mix(color,vec3(.17,.12,.3),smoothstep(.08,.36,up));
        color=mix(color,vec3(.035,.055,.2),smoothstep(.26,.85,up));
        color=mix(color*vec3(.62,.6,.85),color*1.25,.5+.5*dot(normalize(d.xz),normalize(sun.xz)));
        color+=vec3(1.,.42,.12)*(.3*pow(c,6.)+.5*pow(c,40.));
        color+=vec3(1.,.75,.45)*(1.2*pow(c,420.)+7.*smoothstep(.99955,.9998,c));
        // High ice cloud, lit from under its edge.
        vec2 at=d.xz/(up+.12)*vec2(1.1,2.4)+vec2(time*.004,0.);
        float ice=smoothstep(.5,.86,wisps(at+wisps(at*.6)*1.4))*smoothstep(.02,.2,up);
        color=mix(color,vec3(1.,.56,.4)*(.42+1.4*pow(c,5.))+.03,ice*.6);
        color=(color*(2.51*color+.03))/(color*(2.43*color+.59)+.14);
        gl_FragColor=vec4(pow(clamp(color,0.,1.),vec3(1./2.2)),1.);
      }`,
    }),
  )
  heaven.frustumCulled = false
  heaven.renderOrder = 2.6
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
