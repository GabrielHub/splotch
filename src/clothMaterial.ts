import { DoubleSide, MeshDepthMaterial, MeshLambertMaterial, RGBADepthPacking } from 'three'
import type { fighterArt } from './fighterArt.ts'
import { gloomHere, sunlightHere, sunlightShader, sunlightUniforms, sunwardHere } from './sunlight.ts'

// Use the same cutout in the shadow pass. The coordinates stay attached
// to the original weave even when the hem folds over itself.
const singe = /* glsl */ `
  vec2 st=clothUV.xy;
  float damp=clothUV.z, charred=clothUV.w;
  float thread=0., grain=0., tear=1.-st.y;
  if(damp>0. || charred>0.)
    thread=sin(38.*st.x+5.*st.y)*.38+sin(13.*st.x-4.*st.y)*.58;
  if(charred>0.){
    grain=sin(98.*st.x+cos(st.y*51.))*sin(81.*st.y)*.21;
    tear-=charred*(.095+.155*thread+.065*grain);
    if(tear<0.)discard;
  }
`

export function clothMaterial(outfit: string, effects: ReturnType<typeof fighterArt>['effects']) {
  const material = new MeshLambertMaterial({ side: DoubleSide, toneMapped: false })
  const depth = new MeshDepthMaterial({ side: DoubleSide, depthPacking: RGBADepthPacking })
  const cut = ['Jacket', 'Scarf', 'Flightsuit', 'BoltCape', 'SplitCape'].indexOf(outfit)
  for (const mat of [material, depth]) {
    mat.onBeforeCompile = (shader) => {
      shader.vertexShader =
        'attribute vec2 fabric; varying vec4 clothUV;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\nclothUV=vec4(uv,fabric);',
        )
      shader.fragmentShader = 'varying vec4 clothUV;\n' + shader.fragmentShader
      if (mat === depth) {
        shader.fragmentShader = shader.fragmentShader.replace('#include <alphatest_fragment>', singe)
        return
      }
      Object.assign(shader.uniforms, {
        dye: { value: effects.palette.value[2] },
        trim: { value: effects.palette.value[1] },
        heat: effects.heat,
        shock: effects.shock,
        hitFlash: effects.hitFlash,
        cut: { value: cut },
        ...sunlightUniforms,
      })
      shader.fragmentShader =
        /* glsl */ `
        uniform vec3 dye,trim;
        uniform float heat,shock,hitFlash,cut;
        ${sunlightShader}
      ` +
        shader.fragmentShader.replace(
          '#include <opaque_fragment>',
          /* glsl */ `
        ${singe}
        float edge=min(st.x,1.-st.x);
        float border=min(edge,tear*1.5);
        float aa=clamp(fwidth(border)*.55,.002,.05);
        float fold=dot(normal,${sunwardHere});
        float bands=.49+.31*smoothstep(-.18,-.11,fold)+.26*smoothstep(.44,.49,fold);
        vec3 col=dye;
        vec3 ink=vec3(.012,.008,.02);
        float piping=.027;
        if(cut<2.5){
          float chevron=st.y-.1*abs(2.*st.x-1.);
          float stripe=min(abs(edge-.078),abs(st.y-.84));
          if(cut>.5){
            piping=.055;
            stripe=min(abs(st.y-.69),abs(st.y-.82));
          }
          if(cut>1.5){
            col=mix(dye,ink,.77);
            stripe=min(abs(chevron-.57),abs(chevron-.73));
          }
          col=mix(col,trim,1.-smoothstep(.033-aa,.033+aa,stripe));
        }else if(cut<3.5){
          // Two raked strokes with a shared diagonal cut at the elbow.
          float x=1.-st.x;
          float elbow=st.y+.21*x-.56;
          float stroke=x+.84*st.y;
          float bolt=min(max(abs(stroke-.78)-.158,elbow),max(abs(stroke-.97)-.158,-elbow));
          col=mix(trim,dye,smoothstep(-aa,aa,bolt));
          col=mix(col,ink,smoothstep(.88-aa,.88+aa,st.y));
        }else{
          float angle=st.y-.22*st.x;
          col=mix(trim,ink,smoothstep(.54-aa,.54+aa,angle));
          col=mix(col,dye,smoothstep(.85-aa,.85+aa,st.y));
        }
        vec2 print=st*vec2(26.,48.);
        float dots=1.-smoothstep(.16,.27,length(fract(print)-.5));
        float detail=1.-smoothstep(.28,.74,max(fwidth(print.x),fwidth(print.y)));
        col*=1.-.68*dots*detail*(1.-smoothstep(-.3,.48,fold));
        vec3 light=clamp(outgoingLight*${sunlightHere},.12,1.35);
        col*=bands*(.48+.56*light);
        vec3 eye=normalize(vViewPosition);
        // A soft fibre sheen picks up the colour of nearby magic on folds.
        // Apply it before the singe and piping so the black hem stays crisp.
        float grazing=1.-clamp(dot(normal,eye),0.,1.);
        col+=(.025+.12*light)*grazing*grazing;
        float wet=smoothstep(.08,.58,damp+.09*thread);
        if(wet>0.){
          float shine=pow(max(0.,dot(reflect(-eye,normal),normalize(vec3(-.4,.7,.65)))),17.);
          col=mix(col,col*vec3(.37,.53,.62)+vec3(.09,.32,.42)*(.12+1.6*shine),wet);
        }
        float ash=charred*(.62+.58*st.y+.3*thread+grain);
        col=mix(col,vec3(.022,.012,.02)*bands,smoothstep(.18,.8,ash));
        col=mix(vec3(.005,.002,.011),col,smoothstep(piping-aa,piping+aa,border));
        col+=vec3(1.85,.27,.015)*heat*(1.-wet)*smoothstep(.01,.24,charred)
          * (1.-smoothstep(.015,.08,abs(tear-.026)+abs(thread)*.035));
        if(gloom>0.) col*=${gloomHere};
        outgoingLight=mix(mix(col,vec3(1.),hitFlash*.65),vec3(.03,.012,.1),shock);
        #include <opaque_fragment>
      `,
        )
    }
  }
  return { material, depth }
}
