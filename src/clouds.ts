import { Color, Mesh, PlaneGeometry, ShaderMaterial, Vector2 } from 'three'
import { penWeight } from './resolution.ts'
import { sunlight } from './sunlight.ts'

const SPAN = 180
const slate = new Color(0x8f93ad)

// The sky under the court is part of the drawing. Banks of cloud in four flat
// tones, a screen of dots between them and a broken pen line along the crests.
// Keep every tone darker than the stone so the court holds the brightest page.
export function makeClouds() {
  const time = { value: 0 }
  const tint = { value: new Color() }
  // One step across the drawing towards the sun.
  const sunward = { value: new Vector2(-1.3, -1) }
  const mesh = new Mesh(
    new PlaneGeometry(SPAN, SPAN),
    new ShaderMaterial({
      uniforms: { time, tint, sunward, pen: penWeight, gloom: sunlight.gloom },
      vertexShader: /* glsl */ `
      varying vec2 at;
      void main(){
        at=position.xy;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
      fragmentShader: /* glsl */ `
      uniform float time, pen, gloom;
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
        float line=abs(h-CREST)/max(.0001,fwidth(h));
        float nib=pen*(.7+2.3*smoothstep(-.02,.1,lit));
        color=mix(color,vec3(.02,.01,.06),.95*(1.-smoothstep(nib-.6,nib+.6,line)));
        // With no sun over the tower there is only a hint of cloud below it.
        gl_FragColor=vec4(color*(1.-.93*gloom),1.);
      }`,
      defines: { LOW: '.36', MID: '.52', HIGH: '.68', CREST: '.5' },
    }),
  )
  mesh.rotation.x = -Math.PI / 2
  mesh.position.y = -31
  return {
    mesh,
    time,
    sunward: sunward.value,
    tint(color?: Color) {
      tint.value.copy(color ?? slate).convertLinearToSRGB()
    },
    dispose() {
      mesh.geometry.dispose()
      mesh.material.dispose()
    },
  }
}
