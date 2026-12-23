import { MeshPhongMaterial, type Color, type Texture } from 'three'
import { courtShader, SHORE, type Pigment } from './pigment.ts'
import { CRATER } from './collision.ts'
import { floorPages, pagesShader } from './floorPages.ts'
import { penWeight } from './resolution.ts'
import { FIELD, sunlight, sunlightShader, sunlightUniforms } from './sunlight.ts'
import { carried, weatheredShader, weatheredUniforms } from './weather.ts'
import { worldColorShader, type worldColor } from './worldColor.ts'

// The stock filter trades its banding for noise. A pen shadow needs a
// steady edge, so weigh a 5 x 5 tent with nine bilinear comparisons.
const penShadow = /* glsl */ `
float penShadow(){
  #if defined(USE_SHADOWMAP) && defined(SHADOWMAP_TYPE_PCF) && NUM_DIR_LIGHT_SHADOWS > 0
    if(!receiveShadow) return 1.;
    vec3 at=vDirectionalShadowCoord[0].xyz/vDirectionalShadowCoord[0].w;
    #ifdef USE_REVERSED_DEPTH_BUFFER
      at.z-=directionalLightShadows[0].shadowBias;
    #else
      at.z+=directionalLightShadows[0].shadowBias;
    #endif
    if(min(at.x,at.y)<0. || max(at.x,at.y)>1. || at.z>1.) return 1.;
    vec2 size=directionalLightShadows[0].shadowMapSize;
    vec2 grid=at.xy*size+.5;
    vec2 base=floor(grid);
    vec2 f=grid-base;
    base=(base-.5)/size;
    vec3 wx=vec3(4.-3.*f.x,7.,1.+3.*f.x), wy=vec3(4.-3.*f.y,7.,1.+3.*f.y);
    vec3 ox=vec3((3.-2.*f.x)/wx.x-2.,(3.+f.x)/7.,f.x/wx.z+2.)/size.x;
    vec3 oy=vec3((3.-2.*f.y)/wy.x-2.,(3.+f.y)/7.,f.y/wy.z+2.)/size.y;
    // Most of the court is wholly lit or wholly shaded. Its corners say so.
    float sum=0.;
    for(int j=0;j<3;j+=2) for(int i=0;i<3;i+=2)
      sum+=wx[i]*wy[j]*textureLod(directionalShadowMap[0],vec3(base+vec2(ox[i],oy[j]),at.z),0.);
    if(sum<.001) return 0.;
    if(sum>24.999) return 1.;
    for(int k=1;k<9;k+=2){
      int i=k%3, j=k/3;
      sum+=wx[i]*wy[j]*textureLod(directionalShadowMap[0],vec3(base+vec2(ox[i],oy[j]),at.z),0.);
    }
    sum+=49.*textureLod(directionalShadowMap[0],vec3(base+vec2(ox[1],oy[1]),at.z),0.);
    return sum/144.;
  #else
    return 1.;
  #endif
}
`

// Static screen print and wet paint share the same world projection. Chips,
// heaved paving and fragments keep their registration when a slab breaks. On a
// moving floor `worldP` is the place on the closed floor, and `adrift` is how
// far that page has gone.
export function printMaterial(
  paint: Pigment,
  court: { map: Texture; spot: Color },
  world: ReturnType<typeof worldColor>,
  seal: Texture,
  cracks: Texture,
  time: { value: number },
  drained: { value: number },
) {
  // Derive each face normal from its final position, including heaved slabs
  // and rotating machinery. The cuts in stands.ts are already faceted.
  const mat = new MeshPhongMaterial({ specular: 0x414141, shininess: 32, flatShading: true })
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      seconds: time,
      ...weatheredUniforms(),
      carried,
      ...floorPages,
      drained,
      pen: penWeight,
      level: { value: paint.depth },
      art: { value: court.map },
      spot: { value: court.spot },
      seal: { value: seal },
      cracks: { value: cracks },
      wet: { value: paint.splatter },
      wane: paint.wane,
      tide: paint.tide,
      restored: { value: paint.ground },
      tones: world.tones,
      motif: world.motif,
      bare: world.bare,
      flood: world.flood,
      contact: { value: paint.occlusion.map },
      ...sunlightUniforms,
      keyTint: sunlight.keyTint,
      inkTint: sunlight.inkTint,
    })
    const shared = /* glsl */ `
      varying vec3 worldP;
      varying vec3 localP;
      varying vec2 faceUV;
      flat varying vec3 faceInfo;
      flat varying vec3 surfaceData;
      flat varying vec4 state;
      flat varying vec2 adrift;
    `
    shader.vertexShader =
      shared +
      pagesShader +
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
      adrift=vec2(0.);
      if(kind<3.5){
        // A parapet stands on the edge of its stone, so ask just inside it.
        adrift=carried((modelMatrix*instanceMatrix*vec4(0.,0.,-.3,1.)).xz);
        worldP.xz-=adrift;
      }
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
      uniform sampler2D art, seal, cracks, wet, contact, restored;
      uniform vec3 spot, flood;
      uniform float seconds, pen, wane, tide, drained, bare;
      ${courtShader}
      ${weatheredShader}
      ${worldColorShader}
      ${sunlightShader}
      uniform vec3 keyTint, inkTint;

      // The live paint layer has a few texels per hand's width. Find the
      // direction of the strongest edge, read the flat color on either side
      // and cut between them at the weight of a screen pixel. Its colors stay
      // premultiplied until the cut is made.
      vec4 cutPaint(vec2 at,vec4 soft,float reach){
        vec2 texel=1./vec2(textureSize(wet,0));
        vec4 dx=textureLod(wet,at+vec2(texel.x,0.),0.)-textureLod(wet,at-vec2(texel.x,0.),0.);
        vec4 dy=textureLod(wet,at+vec2(0.,texel.y),0.)-textureLod(wet,at-vec2(0.,texel.y),0.);
        float xx=dot(dx,dx), yy=dot(dy,dy);
        if(xx+yy<.012) return soft;
        float turn=.5*atan(2.*dot(dx,dy),xx-yy+1e-6);
        vec2 across=1.3*texel*vec2(cos(turn),sin(turn));
        vec4 a=textureLod(wet,at-across,0.), b=textureLod(wet,at+across,0.);
        vec4 span=b-a;
        float t=dot(soft-a,span)/max(1e-4,dot(span,span));
        float w=clamp(.2*reach/texel.x,.05,.5);
        return mix(soft,mix(a,b,smoothstep(.5-w,.5+w,t)),smoothstep(.012,.07,xx+yy));
      }

      // 'change' is the fwidth of the line's place.
      float hatch(float s,float change) {
        float w=max(.01,.58*change);
        return (1.-smoothstep(.115-w,.115+w,abs(fract(s)-.5)))*(1.-smoothstep(.23,.52,w));
      }

      // 'across' and 'down' are how far p moves from one pixel to the next.
      float dots(vec2 p,vec2 across,vec2 down,float amount) {
        if(amount<=0.) return 0.;
        mat2 turn=16.*mat2(.92,.39,-.39,.92);
        float d=length(fract(turn*p)-.5);
        vec2 width=abs(turn*across)+abs(turn*down);
        float px=max(.012,max(width.x,width.y)*.52);
        float ink=1.-smoothstep(amount-px,amount+px,d);
        return mix(ink,amount*amount*3.14,smoothstep(.22,.68,px))*smoothstep(0.,.14,amount);
      }

      // Splatter at this moment, as plain color and coverage.
      vec4 thin(vec4 c){
        return vec4(c.rgb/max(c.a,.004),c.a*wane);
      }

      // How far the world's own color has come back. It arrives as a broken,
      // inked shore with a screen of dots running ahead of it.
      float shore(vec2 p){
        return (textureLod(restored,p/float(${FIELD})+.5,0.).r-.5)*float(${2 * SHORE})-tide
          +.2*sin(p.x*1.9+1.3*sin(p.y*1.1))+.16*sin(p.y*2.7+1.7*sin(p.x*1.6));
      }
      float revived(vec2 p,vec2 across,vec2 down,float d,float change){
        if(flood.z>0.) {
          float run=flood.z-length(p-flood.xy)+.5*sin(p.x*1.7+sin(p.y*2.1))+.3*sin(p.y*3.3);
          if(run>0.) return 1.;
        }
        float w=max(.02,change);
        if(d<-max(w,.8)) return 0.;
        return max(smoothstep(-w,w,d),dots(p*.34,across*.34,down*.34,.62*smoothstep(-.8,.05,d)));
      }

      // The three stacked bands form a single angular thunderbolt. The
      // horizontal notch and arrow span the gaps between the pieces.
      float flash(vec2 p,float change) {
        float x=p.x, y=p.y;
        float upper=x-1.27*y+2.40, lower=x-1.22*y+1.96;
        float top=max(max(1.322-y,-upper),upper-.57);
        float bridge=max(abs(y-1.428)-.106,max(-upper,lower-.48));
        float tail=max(max(.91-y,y-1.53),abs(lower-.24)-.24);
        float arrow=max(abs(x+.68)-1.40*(y-.59),y-1.);
        float sdf=min(min(top,bridge),min(tail,arrow));
        float w=max(.001,change*.64);
        return smoothstep(-w,w,sdf);
      }
    ` +
      shader.fragmentShader
        .replace(
          '#include <color_fragment>',
          /* glsl */ `
      #include <color_fragment>
      vec2 field=worldP.xz/float(${FIELD})+.5;
      // A graphics chip can only skip a branch that measures no slope and leaves
      // no texture level to be worked out. So all of that happens here, once,
      // and the branches below use fwidth, dFdx and texture2D nowhere.
      vec3 worldX=dFdx(worldP), worldY=dFdy(worldP);
      vec3 localX=dFdx(localP), localY=dFdy(localP);
      vec2 faceX=dFdx(faceUV), faceY=dFdy(faceUV);
      vec2 inks=texture2D(art,field).rg;
      float banks=shore(worldP.xz), bankChange=fwidth(banks);
      vec2 shapes=worldShapes(worldP.xz), shapeChange=fwidth(shapes);
      float diamond=abs(localP.x)+abs(localP.z), diamondChange=fwidth(diamond);
      float seam=1.-max(abs(localP.x),abs(localP.z));
      Ground ground=survey(worldP.xz,seam,seconds);
      vec4 tint=vec4(0.);
      vec4 wash=vec4(0.);
      float alive=0.;
      if(surfaceData.z<3.5){
        wash=textureLod(wet,field,0.);
        tint=thin(wash);
        alive=revived(worldP.xz,worldX.xz,worldY.xz,banks,bankChange);
      }
      float shade=surfaceData.x, style=surfaceData.y;
      float soaked=0.;
      vec2 paintSlope=vec2(0.);
      float contactShade=0.;
      float hard=0.;
      vec3 dye=state.rgb;
      bool dyed=dye.r>=0.;
      vec3 albedo=vec3(shade);
      vec2 crackUV=faceUV;
      if (surfaceData.z < .5) {
        vec3 printColor = courtPrint(inks,spot);
        float ao = textureLod(contact,field,0.).r;
        float tile = fract(dot(floor(worldP.xz*.5+.5),vec2(3.43,4.67)));
        float relief = .16 + .85*printColor.r;
        if (style == 1.) albedo*=printColor;
        if(dyed) {
          albedo=mix(albedo,albedo * (dye*1.7+.23),.25);
          if (style==1.) {
            float lines = 1.-smoothstep(.01,.032+diamondChange*.57,abs(diamond-.97));
            float pin = 1.-smoothstep(.115,.18,diamond);
            albedo=mix(albedo,dye*.81,.43*(lines+pin));
          }
        }
        if(alive>0. && style==1.) {
          // Sunken stone is broken and dark. Press its color harder so it
          // stays part of the picture instead of turning to mud.
          float worn=smoothstep(.04,.5,-worldP.y);
          vec3 tone=worldColor(shapes,shapeChange);
          tone=max(vec3(0.),mix(vec3(dot(tone,vec3(.3,.59,.11))),tone,1.+.4*worn))*(1.+.3*worn);
          albedo*=mix(vec3(1.),tone,alive*(1.-inks.r+inks.g));
        }
        albedo*=1.-.37*smoothstep(.03,1.2,-worldP.y);
        float sheen=0.;
        if(style==1.) albedo=weathered(albedo,worldP.xz,seam,seconds,ground,sheen);
        if(bare>.1) {
          // Wiped clean, down to paper and the faintest line between sheets.
          float r=length(worldP.xz)+.7*sin(worldP.x*1.3+sin(worldP.z*1.7))+.4*sin(worldP.z*2.9);
          float rim=max(abs(localP.x),abs(localP.z));
          vec3 paper=vec3(1.5,1.49,1.46)*(1.-.12*smoothstep(.93,.985,rim))*(1.-.4*smoothstep(.1,1.4,-worldP.y));
          albedo=mix(albedo,paper,1.-smoothstep(bare-.3,bare,r));
        }
        float pool=0.;
        if(tint.a>.02){
          vec4 cut=thin(cutPaint(field,wash,max(length(worldX.xz),length(worldY.xz))/float(${FIELD})));
          pool=smoothstep(.06,.82,cut.a);
          float lip=1.-smoothstep(.05,.34,abs(tint.a-.42));
          // Reuse the two samples across the lip as a height gradient.
          // Rotate from the nib's axes back to the paving's XZ axes.
          vec2 along=vec2(.00084,.0012);
          vec2 across=vec2(-along.y,along.x);
          vec2 slope=tint.a-wane*vec2(textureLod(wet,field-along,0.).a,textureLod(wet,field-across,0.).a);
          paintSlope=mat2(normalize(along),normalize(across))*slope;
          float bead=max(0.,slope.x);
          // Pigment only gathers at an edge, not across a stain that has faded.
          lip*=smoothstep(.05,.22,abs(slope.x)+abs(slope.y));
          vec3 paint=cut.rgb*relief*mix(.35,1.05,shade);
          paint+=vec3(.68)*smoothstep(.22,.79,bead);
          // Splatter stays a step duller than the live spells above it.
          paint=mix(vec3(dot(paint,vec3(.3,.59,.11))),paint,.86);
          albedo=mix(albedo,paint,pool*.84);
          albedo*=1.-.68*lip*smoothstep(.1,.6,pool);
        }
        albedo*=mix(.948,1.03,tile);
        contactShade=1.-ao;
        albedo*=1.-.62*smoothstep(1.35,4.4,-worldP.y);
        soaked=max(pool,sheen)*ao;
        if(state.a>.025){
          float angle=6.28*tile;
          mat2 rotate=mat2(cos(angle),sin(angle),-sin(angle),cos(angle));
          crackUV=rotate*localP.xz*(.38+.18*tile)+.5;
        }
      } else if (surfaceData.z < 1.5) {
        vec3 p=localP;
        bool endcap=faceInfo.x>.55;
        vec3 along=endcap ? vec3(.44,0.,1.) : vec3(sign(p.z),0.,0.);
        vec2 face=vec2(dot(p,along),p.y);
        vec2 across=vec2(dot(localX,along),localX.y), down=vec2(dot(localY,along),localY.y);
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
            albedo = mix(vec3(.006),albedo,flash(face,abs(across.x)+abs(down.x)));
          }
          float amount = (face.x-1.05)*.78 + (1.-y)*.32-.07;
          if(endcap) amount=.31-.18*y;
          if(p.y>2.4) amount=(p.x+p.z-1.22)*.64;
          bool top=p.y>2.4;
          float ink=dots(top?p.xz:face,top?localX.xz:across,top?localY.xz:down,clamp(amount,0.,.41));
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
          float grain=dots(localP.xz,localX.xz,localY.xz,.41*clamp(abs(localP.x)*.94-1.2,0.,1.));
          albedo=mix(vec3(.039),dyed?dye:vec3(.79),step(.22,abs(localP.z)));
          albedo*=1.-.68*grain;
        } else if(style==6.) {
          float emblem=textureGrad(seal,faceUV,faceX,faceY).r;
          albedo=mix(vec3(.016),dyed?dye:vec3(.89),emblem);
        } else if (dyed && style==5.) {
          albedo=mix(albedo,dye*1.65*shade,.93);
          hard=.41;
        }
        // Props (2.75) keep their own color. It says what is inside.
        if(surfaceData.z<3.5 && style!=6. && abs(surfaceData.z-2.75)>.1) {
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
          if(style>11.5) {
            // Long broken strokes slide along a sheet of moving liquid.
            vec2 run=faceInfo.z>.6 ? worldP.xz : vec2(dot(worldP.xz,vec2(.8,.6)),worldP.y);
            float lane=floor(run.x*2.6);
            float grain=fract(sin(lane*12.9898)*43758.5453);
            float pull=(style>12.5 ? -1. : 1.)*seconds*(.34+.3*grain);
            float stroke=abs(fract(run.y*.085+pull+grain*7.)-.5)*2.;
            float nib=abs(fract(run.x*2.6)-.5)*2.;
            float line=smoothstep(.42,.5,stroke-nib*.45);
            vec3 body=(dyed ? dye : vec3(.5))*shade;
            albedo=mix(body*.42,body*1.35+.12*shade,line)*(1.-.5*fog);
            hard=.34;
          }
          if(style==8.) {
            hard=.73;
            if(dyed) albedo+=dye*shade*1.54;
          }
        }
        crackUV=vec2(localP.x*.27+.5,localP.y*.285);
      }
      vec2 crackX=dFdx(crackUV), crackY=dFdy(crackUV);
      if(state.a>.025 && min(crackUV.x,crackUV.y)>0. && max(crackUV.x,crackUV.y)<1.) {
        float dist=length(crackUV-.5);
        float extent=state.a*.82+.02;
        float strength=(1.-smoothstep(extent-.13,extent,dist))*.89;
        albedo*=mix(1.,textureGrad(cracks,crackUV,crackX,crackY).r,strength);
      }
      // A pixel-weight nib around the cut faces. Don't trace the internal
      // triangles of the stone tops, the seal, or the bevels of the paving.
      if(surfaceData.z>.5 && faceInfo.y>.5){
        vec2 pixel=max((abs(faceX)+abs(faceY))*pen,vec2(.0001));
        vec2 border=min(faceUV,1.-faceUV)/pixel;
        float edge=min(border.x,border.y);
        float pressure=.86+.27*sin(13.*localP.y+21.*localP.x+3.*localP.z);
        float keyline=1.-smoothstep(.1,1.23*pressure,edge);
        albedo=mix(albedo,vec3(.003),keyline*.94);
      }
      // Hush takes the color of a place along with its sound.
      albedo=mix(albedo,vec3(dot(albedo,vec3(.3,.59,.11)))*vec3(.8,.81,.92),drained);
      diffuseColor.rgb = albedo;
      totalEmissiveRadiance += albedo * (.09*soaked+.14*hard);
    `,
        )
        .replace(
          '#include <specularmap_fragment>',
          /* glsl */ `
      #include <specularmap_fragment>
      specularStrength*=.025+soaked*.64+hard;
    `,
        )
        .replace('#include <shadowmap_pars_fragment>', '#include <shadowmap_pars_fragment>\n' + penShadow)
        .replace(
          '#include <lights_fragment_begin>',
          /* glsl */ `
      // Two printing passes. Separate the neutral key light from the
      // colored point lights so a moving fire still has continuous falloff.
      float key=dot(normal,directionalLights[0].direction);
      float visibility=penShadow();
      float shadeBand=smoothstep(.04,.11,key)*.46+smoothstep(.58,.67,key)*.54;
      float penumbra=smoothstep(.21,.76,visibility);
      float shadow=max(1.-penumbra, smoothstep(.25,.64,contactShade));
      float darkness=max(1.-shadeBand,shadow);
      vec3 beam=directionalLights[0].color;
      float exposure=clamp(max(beam.r,max(beam.g,beam.b))/1.512,.48,1.);
      float light=mix(.24,1.,shadeBand)*mix(1.,.4,shadow);
      bool lying=faceInfo.z>.6, end=faceInfo.x>.55;
      vec2 paper=lying ? worldP.xz : vec2(end ? localP.z : localP.x,localP.y);
      vec2 paperX=lying ? worldX.xz : vec2(end ? localX.z : localX.x,localX.y);
      vec2 paperY=lying ? worldY.xz : vec2(end ? localY.z : localY.x,localY.y);
      float ruled=dot(paper,vec2(7.4,5.3))+.051*sin(14.*paper.x), ruledChange=fwidth(ruled);
      if(darkness>.001){
        float nib=hatch(ruled,ruledChange);
        float screen=dots(paper*.37,paperX*.37,paperY*.37,.37*darkness);
        vec2 crossed=vec2(-8.6,3.7);
        float strokes=shadow>.001 ? hatch(dot(paper,crossed),abs(dot(paperX,crossed))+abs(dot(paperY,crossed))) : 0.;
        float brush=style==6. ? .08 : surfaceData.z>.5 ? .68 : 1.;
        light*=1.-.84*darkness*nib*brush;
        light*=1.-(.49*screen+.28*strokes*shadow)*brush;
      }
      light*=1.-.73*contactShade;
      // A hairline at the terminator makes even a cast shadow read as ink.
      light*=1.-.69*(1.-smoothstep(.03,.245,abs(visibility-.47)));
      // What hangs over the court shades it in a flat wash with a dotted edge
      // and no pen strokes. Hatching stays the mark of something solid.
      float filtered=surfaceData.z<3.5 ? (1.-sunlight(worldP+vec3(adrift.x,0.,adrift.y)))*(1.-.8*darkness*(1.-gloom)) : 0.;
      // With no sun the scenery is only a shape, but for the lamps in it.
      if(gloom>0. && surfaceData.z>=3.5) filtered=style==8. ? 0. : gloom*min(1.-sunlight(worldP+vec3(adrift.x,0.,adrift.y)),.98);
      if(filtered>.001){
        float soft=min(1.,filtered/veil);
        vec2 lay=worldP.xz, layX=worldX.xz, layY=worldY.xz;
        if(!lying){
          lay=vec2(lay.x+lay.y,worldP.y);
          layX=vec2(layX.x+layX.y,worldX.y);
          layY=vec2(layY.x+layY.y,worldY.y);
        }
        float edge=dots(lay*.32,layX*.32,layY*.32,.72*soft);
        filtered=mix(filtered,veil*edge,2.4*soft*(1.-soft));
        light*=1.-filtered;
      }
      // Print in the color of the light and mix the shadows from its ink.
      vec3 fill=mix(keyTint,inkTint*vec3(.86,.86,1.16),max(darkness,1.9*filtered));
      // Light deepens in color as it thins, then the cold of the room takes over.
      if(gloom>0.){
        vec3 hue=lampHue(worldP);
        vec3 thin=hue*mix(vec3(1.),hue,smoothstep(.08,.7,filtered));
        fill=mix(fill,mix(thin,inkTint,smoothstep(.9,.99,filtered)),gloom);
      }
      // The stone throws its own color back at whatever stands on it.
      if(surfaceData.z>.5 && surfaceData.z<3.5 && faceInfo.z<.6)
        fill*=mix(vec3(1.),tones[0]*1.12,.5*(1.-smoothstep(0.,2.6,localP.y)));
      // Pick up pigment from the paving just outside a gate or bumper.
      // Tint the fill low on the face, leaving its black linework intact.
      if(surfaceData.z>.5 && surfaceData.z<2.5 && faceInfo.z<.5 && localP.y<1.6){
        vec2 outward=(normal*mat3(viewMatrix)).xz;
        vec4 stain=thin(textureLod(wet,field+outward*(.53/float(${FIELD})),0.));
        float bleed=stain.a*(1.-smoothstep(.05,1.6,localP.y));
        fill*=mix(vec3(1.),.84+.38*stain.rgb,bleed);
      }
      reflectedLight.indirectDiffuse=albedo*light*exposure*fill;
      #if NUM_POINT_LIGHTS > 0
        IncidentLight lamp;
        bool lit=false;
        vec3 viewDir=vec3(0.);
        // Most frames have no spell alight. Ask once, so the whole loop is skipped.
        float ablaze=0.;
        for(int i=0;i<NUM_POINT_LIGHTS;i++) ablaze+=dot(pointLights[i].color,vec3(1.));
        if(ablaze>.001) for(int i=0;i<NUM_POINT_LIGHTS;i++){
          if(dot(pointLights[i].color,vec3(1.))<=.001) continue;
          vec3 delta=pointLights[i].position+vViewPosition;
          float d2=dot(delta,delta);
          float reach=pointLights[i].distance;
          if(reach>0. && d2>=reach*reach) continue;
          if(!lit){
            viewDir=normalize(vViewPosition);
            // Only the local lights pick up the relief of a stain. Keep
            // the broad sunlit bands continuous across the illustration.
            if(style==1. && soaked>.01)
              normal=normalize(normal-.32*mat3(viewMatrix)*vec3(paintSlope.x,0.,paintSlope.y));
            lit=true;
          }
          if(dot(normal,delta)<=0.) continue;
          getPointLightInfo(pointLights[i],-vViewPosition,lamp);
          if(style==1.){
            // Look up to two metres towards the light in the existing
            // contact map. A prop foot occludes a passing spark or flame.
            vec2 ray=(delta*mat3(viewMatrix)).xz*inversesqrt(9.+d2)/float(${FIELD});
            float clear=min(textureLod(contact,field+ray,0.).r,textureLod(contact,field+2.*ray,0.).r);
            lamp.color*=.18+.82*smoothstep(.01,.42,clear);
          }
          RE_Direct(lamp,-vViewPosition,normal,viewDir,vec3(0.),material,reflectedLight);
        }
        if(lit){
          vec3 bounce=reflectedLight.directDiffuse+reflectedLight.directSpecular;
          float energy=max(bounce.r,max(bounce.g,bounce.b));
          // Share headroom across the three channels. Overlapping lights
          // approach their combined hue without bleaching the paint white.
          float gain=1./(1.+energy);
          reflectedLight.indirectDiffuse*=gain;
          totalEmissiveRadiance*=gain;
          reflectedLight.directDiffuse=bounce*gain;
          reflectedLight.directSpecular=vec3(0.);
        }
      #endif
    `,
        )
        .replace('#include <lights_fragment_end>', '')
  }
  return mat
}
