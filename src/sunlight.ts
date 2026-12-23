import { Color, Vector2, type Texture } from 'three'

// Metres of the world that the maps of the court cover.
export const FIELD = 50

// Shaders share these, so one update moves the floor, the air and the cast.
// They live apart from stageLight.ts because the menu's fighters need them.
export const sunlight = {
  // Where the sun gets through to the court, and how much it loses elsewhere.
  gobo: { value: null as Texture | null },
  veil: { value: 0 },
  // 1 where the place has no sun at all, and everything past the court is dark.
  gloom: { value: 0 },
  // How far light travels across the court for each metre it falls.
  slant: { value: new Vector2(0.5, -0.4) },
  keyTint: { value: new Color(1, 1, 1) },
  inkTint: { value: new Color(1, 1, 1) },
  // Display colors for the air near the court, below it and in the light.
  mist: { value: new Color() },
  abyss: { value: new Color() },
  shaft: { value: new Color() },
}

// The share of the sun that reaches a point. 1 is all of it.
// The sheet has no smaller copies. Asking for the full one by name lets a
// graphics chip leave out the branches that read it.
export const sunlightShader = /* glsl */ `
uniform sampler2D gobo;
uniform float veil;
uniform vec2 slant;
uniform float gloom;
float sunlight(vec3 p){
  if(veil<=0.) return 1.;
  return 1.-veil*(1.-textureLod(gobo,(p.xz+slant*p.y)/float(${FIELD})+.5,0.).r);
}
// The color of what lights a point where there is no sun to do it.
vec3 lampHue(vec3 p){
  return textureLod(gobo,(p.xz+slant*p.y)/float(${FIELD})+.5,0.).gba;
}
// What a body shows of itself there: a black shape until some light finds it.
vec3 lamplit(vec3 p){
  return vec3(.022,.026,.05)+sunlight(p)*mix(vec3(1.),lampHue(p),.7);
}
`
// Towards the sun, in the world and as the camera sees it.
const sunward = 'normalize(vec3(-slant.x,1.,-slant.y))'
export const sunwardShader = `uniform vec2 slant;\nvec3 sunward(){return ${sunward};}\n`
export const sunwardHere = `(mat3(viewMatrix)*${sunward})`
// The same for a fragment of any lit three.js material.
export const gloomHere = 'mix(vec3(1.),lamplit(cameraPosition-vViewPosition*mat3(viewMatrix)),gloom)'
export const sunlightHere = 'sunlight(cameraPosition-vViewPosition*mat3(viewMatrix))'
export const sunlightUniforms = {
  gobo: sunlight.gobo,
  veil: sunlight.veil,
  slant: sunlight.slant,
  gloom: sunlight.gloom,
}
