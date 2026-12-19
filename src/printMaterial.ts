import { MeshPhongMaterial, type Texture } from 'three'
import { FIELD, type Pigment } from './pigment.ts'
import { CRATER } from './collision.ts'
import { penWeight } from './resolution.ts'

// Static screen print and wet paint share the same world projection. Chips,
// heaved paving and fragments keep their registration when a slab breaks.
export function printMaterial(
  paint: Pigment,
  court: Texture,
  seal: Texture,
  cracks: Texture,
  time: { value: number },
) {
  const mat = new MeshPhongMaterial({ specular: 0x414141, shininess: 32 })
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      seconds: time,
      pen: penWeight,
      level: { value: paint.depth },
      art: { value: court },
      seal: { value: seal },
      cracks: { value: cracks },
      wet: { value: paint.field.map },
      contact: { value: paint.occlusion.map },
    })
    const shared = /* glsl */ `
      varying vec3 worldP;
      varying vec3 localP;
      varying vec2 faceUV;
      flat varying vec3 faceInfo;
      flat varying vec3 surfaceData;
      flat varying vec4 state;
    `
    shader.vertexShader =
      shared +
      /* glsl */ `
      attribute vec3 finish;
      attribute vec4 wear;
      attribute float kind;
      uniform float seconds;
      uniform sampler2D level;
    ` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        /* glsl */ `
      #include <begin_vertex>
      localP = position;
      faceUV = uv;
      faceInfo = vec3(abs(normal.x),finish.z,normal.y);
      state = wear;
      surfaceData = vec3(finish.xy, kind);
      float phase = dot(instanceMatrix[3].xz, vec2(.59,.32));
      if(finish.y==7.){
        float a=seconds*.33+phase;
        transformed.xy=mat2(cos(a),sin(a),-sin(a),cos(a))*transformed.xy;
      } else if(finish.y==8. || finish.y==9.) {
        transformed.y+=.18*sin(seconds*1.27+phase);
      } else if(finish.y==10.){
        float a=seconds*.115*sign(instanceMatrix[3].x)+phase;
        transformed.xz=mat2(cos(a),sin(a),-sin(a),cos(a))*transformed.xz;
      }
      worldP = (modelMatrix*instanceMatrix*vec4(transformed,1.)).xyz;
      if(kind<.5 || kind==3.){
        float drop=texture2D(level,worldP.xz/float(${FIELD})+.5).r*float(${CRATER});
        transformed.y-=drop;
        worldP.y-=drop;
      }
    `,
      )
    shader.fragmentShader =
      shared +
      /* glsl */ `
      uniform sampler2D art, seal, cracks, wet, contact;
      uniform float seconds, pen;

      float hatch(float s) {
        float w=max(.01,.58*fwidth(s));
        return (1.-smoothstep(.115-w,.115+w,abs(fract(s)-.5)))*(1.-smoothstep(.23,.52,w));
      }

      float dots(vec2 p,float amount) {
        vec2 grid = mat2(.92,.39,-.39,.92)*p*16.;
        float d=length(fract(grid)-.5);
        float px=max(.012,fwidth(grid.x)*.52);
        float ink=1.-smoothstep(amount-px,amount+px,d);
        return mix(ink,amount*amount*3.14,smoothstep(.22,.68,px))*smoothstep(0.,.14,amount);
      }

      // The three stacked bands form a single angular thunderbolt. The
      // horizontal notch and arrow span the gaps between the pieces.
      float flash(vec2 p) {
        float x=p.x, y=p.y;
        float upper=x-1.27*y+2.40, lower=x-1.22*y+1.96;
        float top=max(max(1.322-y,-upper),upper-.57);
        float bridge=max(abs(y-1.428)-.106,max(-upper,lower-.48));
        float tail=max(max(.91-y,y-1.53),abs(lower-.24)-.24);
        float arrow=max(abs(x+.68)-1.40*(y-.59),y-1.);
        float sdf=min(min(top,bridge),min(tail,arrow));
        float w=max(.001,fwidth(x)*.64);
        return smoothstep(-w,w,sdf);
      }
    ` +
      shader.fragmentShader
        .replace(
          '#include <color_fragment>',
          /* glsl */ `
      #include <color_fragment>
      vec2 field=worldP.xz/float(${FIELD})+.5;
      vec4 tint=vec4(0.);
      if(surfaceData.z<3.5) tint=texture2D(wet,field);
      float shade=surfaceData.x, style=surfaceData.y;
      float soaked=0.;
      float contactShade=0.;
      float hard=0.;
      vec3 dye=state.rgb;
      bool dyed=dye.r>=0.;
      vec3 albedo=vec3(shade);
      vec2 crackUV=faceUV;
      if (surfaceData.z < .5) {
        vec3 printColor = texture2D(art,field).rgb;
        float ao = texture2D(contact,field).r;
        float tile = fract(dot(floor(worldP.xz*.5+.5),vec2(3.43,4.67)));
        float relief = .16 + .85*printColor.r;
        if (style == 1.) albedo*=printColor;
        if(dyed) {
          albedo=mix(albedo,albedo * (dye*1.7+.23),.25);
          if (style==1.) {
            float edge = abs(localP.x)+abs(localP.z);
            float seam = abs(edge-.97);
            float lines = 1.-smoothstep(.01,.032+fwidth(edge)*.57,seam);
            float pin = 1.-smoothstep(.115,.18,edge);
            albedo=mix(albedo,dye*.81,.43*(lines+pin));
          }
        }
        albedo*=1.-.37*smoothstep(.03,1.2,-worldP.y);
        float pool=0.;
        if(tint.a>.02){
          pool=smoothstep(.06,.82,tint.a);
          float lip=1.-smoothstep(.05,.34,abs(tint.a-.42));
          float slope=tint.a-texture2D(wet,field-vec2(.00084,.0012)).a;
          float bead=max(0.,slope);
          // Pigment only gathers at an edge, not across a stain that has faded.
          lip*=smoothstep(.05,.22,abs(slope)+abs(tint.a-texture2D(wet,field+vec2(.0012,-.00084)).a));
          vec3 paint=tint.rgb*relief*mix(.35,1.05,shade);
          paint+=vec3(.68)*smoothstep(.22,.79,bead);
          albedo=mix(albedo,paint,pool*.99);
          albedo*=1.-.68*lip;
        }
        albedo*=mix(.948,1.03,tile);
        contactShade=1.-ao;
        albedo*=1.-.62*smoothstep(1.35,4.4,-worldP.y);
        soaked=pool*ao;
        float angle=6.28*tile;
        mat2 rotate=mat2(cos(angle),sin(angle),-sin(angle),cos(angle));
        crackUV=rotate*localP.xz*(.38+.18*tile)+.5;
      } else if (surfaceData.z < 1.5) {
        vec3 p=localP;
        bool endcap=faceInfo.x>.55;
        vec2 face=vec2(endcap?p.z+.44*p.x:p.x*sign(p.z),p.y);
        float y=mod(p.y+.01,.53)/.53;
        crackUV=vec2(p.x*.28+.5,p.y*.41);
        if(style==2. || style==3. || style==4.) {
          if(style!=4.) {
            if(dyed) albedo = dye*min(1.22,shade*1.52);
            // Ink caught on the steps runs down in narrow, uneven drips.
            float run=pow(.5+.5*cos(17.*face.x+1.4*sin(6.*face.x)),6.);
            float coverage=smoothstep(.04,.15,tint.a-.24+.28*run-.27*(1.-y));
            albedo=mix(albedo,tint.rgb*min(1.27,shade*1.75),coverage);
          }
          float gloss=smoothstep(.814,.83,y)*(1.-smoothstep(.9,.95,y));
          if(style==4.) gloss=smoothstep(2.34,2.35,p.y)*(1.-smoothstep(2.385,2.41,p.y));
          albedo+=gloss*(.02+.19*smoothstep(-.33,1.55,-face.x));
          if(style==2. && !endcap) {
            albedo = mix(vec3(.006),albedo,flash(face));
          }
          float amount = (face.x-1.05)*.78 + (1.-y)*.32-.07;
          if(endcap) amount=.31-.18*y;
          if(p.y>2.4) amount=(p.x+p.z-1.22)*.64;
          float ink=dots(p.y>2.4?p.xz:face,clamp(amount,0.,.41));
          albedo*=1.-.95*ink;
          hard=dyed && style!=4. ? .71 : .28;
          if (style==4. && p.y>2.4 && faceInfo.z>.9) {
            float slash=p.x-p.z*.79;
            float shine=1.-smoothstep(.08,.1,abs(slash+.84));
            shine+=1.-smoothstep(.012,.039,abs(slash+.65));
            albedo+=vec3(.16)*shine*(.6-p.z);
            albedo=mix(albedo,tint.rgb,smoothstep(.11,.9,tint.a));
            soaked=tint.a;
          }
        }
      } else {
        if (style==11.) {
          float grain=dots(localP.xz,.41*clamp(abs(localP.x)*.94-1.2,0.,1.));
          albedo=mix(vec3(.039),dyed?dye:vec3(.79),step(.22,abs(localP.z)));
          albedo*=1.-.68*grain;
        } else if(style==6.) {
          float emblem=texture2D(seal,faceUV).r;
          albedo=mix(vec3(.016),dyed?dye:vec3(.89),emblem);
        } else if (dyed && style==5.) {
          albedo=mix(albedo,dye*1.65*shade,.93);
          hard=.41;
        }
        if(surfaceData.z<3.5 && style!=6.) {
          albedo=mix(albedo,tint.rgb*max(shade*1.34,.18),tint.a*.56);
          albedo*=.74+.26*smoothstep(.0,1.2,localP.y);
        }
        if(surfaceData.z>=3.5) {
          float fog = smoothstep(.0,19.,-worldP.y);
          albedo=mix(albedo*.81,vec3(.065),.04+.44*fog);
          if(style==10.) {
            albedo*=.72;
            if(dyed) {
              float r=length(localP.xz);
              float track=1.-smoothstep(.06,.14,abs(r-5.75));
              float collar=1.-step(2.26,r);
              float charge=.56+.26*sin(seconds*2.5+localP.x*.57+localP.z*.44);
              albedo+=dye*(.032+.37*track*charge+.17*collar);
              hard=.23;
            }
          }
          if(style==8.) {
            hard=.73;
            if(dyed) albedo+=dye*shade*1.54;
          }
        }
        crackUV=vec2(localP.x*.27+.5,localP.y*.285);
      }
      if(state.a>.025 && min(crackUV.x,crackUV.y)>0. && max(crackUV.x,crackUV.y)<1.) {
        float dist=length(crackUV-.5);
        float extent=state.a*.82+.02;
        float strength=(1.-smoothstep(extent-.13,extent,dist))*.89;
        albedo*=mix(1.,texture2D(cracks,crackUV).r,strength);
      }
      // A pixel-weight nib around the cut faces. Don't trace the internal
      // triangles of the stone tops, the seal, or the bevels of the paving.
      if(surfaceData.z>.5 && faceInfo.y>.5){
        vec2 pixel=max(fwidth(faceUV)*pen,vec2(.0001));
        vec2 border=min(faceUV,1.-faceUV)/pixel;
        float edge=min(border.x,border.y);
        float pressure=.86+.27*sin(13.*localP.y+21.*localP.x+3.*localP.z);
        float keyline=1.-smoothstep(.1,1.23*pressure,edge);
        albedo=mix(albedo,vec3(.003),keyline*.94);
      }
      diffuseColor.rgb = albedo;
      totalEmissiveRadiance += albedo * (.09*soaked+.14*hard);
    `,
        )
        .replace(
          '#include <normal_fragment_begin>',
          /* glsl */ `
      #include <normal_fragment_begin>
      if(surfaceData.z==0. && surfaceData.y==1.) normal=normalize(cross(dFdx(vViewPosition),dFdy(vViewPosition)));
    `,
        )
        .replace(
          '#include <specularmap_fragment>',
          /* glsl */ `
      #include <specularmap_fragment>
      specularStrength*=.025+soaked*.64+hard;
    `,
        )
        .replace(
          '#include <shadowmap_pars_fragment>',
          '#include <shadowmap_pars_fragment>\n#include <shadowmask_pars_fragment>',
        )
        .replace(
          '#include <lights_fragment_begin>',
          /* glsl */ `
      // Two printing passes. Separate the neutral key light from the
      // colored point lights so a moving fire still has continuous falloff.
      float key=dot(normal,directionalLights[0].direction);
      float visibility=getShadowMask();
      float shadeBand=smoothstep(.04,.11,key)*.46+smoothstep(.58,.67,key)*.54;
      float penumbra=smoothstep(.21,.76,visibility);
      float shadow=max(1.-penumbra, smoothstep(.25,.64,contactShade));
      float darkness=max(1.-shadeBand,shadow);
      float exposure=clamp(directionalLights[0].color.r/1.512,.48,1.);
      float light=mix(.24,1.,shadeBand)*mix(1.,.4,shadow);
      if(darkness>.001){
        vec2 paper=faceInfo.z>.6 ? worldP.xz : vec2(faceInfo.x>.55 ? localP.z : localP.x,localP.y);
        float nib=hatch(dot(paper,vec2(7.4,5.3))+.051*sin(14.*paper.x));
        float screen=dots(paper*.37,.37*darkness);
        float strokes=shadow>.001 ? hatch(dot(paper,vec2(-8.6,3.7))) : 0.;
        float brush=style==6. ? .08 : surfaceData.z>.5 ? .68 : 1.;
        light*=1.-.84*darkness*nib*brush;
        light*=1.-(.49*screen+.28*strokes*shadow)*brush;
      }
      light*=1.-.73*contactShade;
      // A hairline at the terminator makes even a cast shadow read as ink.
      light*=1.-.69*(1.-smoothstep(.03,.245,abs(visibility-.47)));
      reflectedLight.indirectDiffuse=albedo*light*exposure;
      #if NUM_POINT_LIGHTS > 0
        IncidentLight lamp;
        bool lit=false;
        vec3 viewDir=vec3(0.);
        for(int i=0;i<NUM_POINT_LIGHTS;i++){
          if(dot(pointLights[i].color,vec3(1.))<=.001) continue;
          if(!lit){ viewDir=normalize(vViewPosition); lit=true; }
          getPointLightInfo(pointLights[i],-vViewPosition,lamp);
          RE_Direct(lamp,-vViewPosition,normal,viewDir,vec3(0.),material,reflectedLight);
        }
        if(lit){
          vec3 bounce=reflectedLight.directDiffuse+reflectedLight.directSpecular;
          float energy=max(bounce.r,max(bounce.g,bounce.b));
          reflectedLight.indirectDiffuse*=1.-.69*energy/(.36+energy);
          reflectedLight.directDiffuse=bounce/(1.+energy*.94);
          reflectedLight.directSpecular=vec3(0.);
        }
      #endif
    `,
        )
        .replace('#include <lights_fragment_end>', '')
  }
  return mat
}
