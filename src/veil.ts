import { Vector2, Vector3, Vector4, type Camera, type Material, type WebGLRenderer } from 'three'
import { penWeight } from './resolution'

// Something huge between the camera and the players opens into dots around
// each of them, so nobody has to dodge blind. Only what is nearer than the
// player opens. The shadow it throws stays whole.
const SEATS = 4
const seats = Array.from({ length: SEATS }, () => new Vector4())
const at = new Vector3()
const size = new Vector2()

export function veilAround(
  points: readonly { x: number; y: number; z: number }[],
  camera: Camera,
  renderer: WebGLRenderer,
) {
  renderer.getDrawingBufferSize(size)
  seats.forEach((seat, i) => {
    const p = points[i]
    if (!p) return seat.set(0, 0, 0, 0)
    at.set(p.x, p.y + 1.1, p.z).project(camera)
    seat.set((at.x * 0.5 + 0.5) * size.x, (at.y * 0.5 + 0.5) * size.y, size.y * 0.15, at.z * 0.5 + 0.5)
  })
}

export function veiled(material: Material) {
  const before = material.onBeforeCompile
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer)
    shader.uniforms.watched = { value: seats }
    shader.uniforms.pen = penWeight
    shader.fragmentShader =
      `uniform vec4 watched[${SEATS}];\nuniform float pen;\n` +
      shader.fragmentShader.replace(
        'void main() {',
        `void main() {
        float clearing=0.;
        for(int i=0;i<${SEATS};i++){
          vec4 seat=watched[i];
          if(seat.z>0.&&gl_FragCoord.z<seat.w)
            clearing=max(clearing,1.-smoothstep(.45,1.,distance(gl_FragCoord.xy,seat.xy)/seat.z));
        }
        if(clearing>0.){
          vec2 cell=mat2(.866,.5,-.5,.866)*gl_FragCoord.xy/(pen*6.);
          if(length(fract(cell)-.5)>mix(.72,.2,clearing))discard;
        }`,
      )
  }
  const key = material.customProgramCacheKey.bind(material)
  material.customProgramCacheKey = () => key() + '|veil'
}
