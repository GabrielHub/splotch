import {
  AlwaysStencilFunc,
  InstancedBufferGeometry,
  Mesh,
  MeshBasicMaterial,
  NotEqualStencilFunc,
  ReplaceStencilOp,
  SkinnedMesh,
  Vector2,
  type BufferGeometry,
  type Material,
} from 'three'
import { patchTwoBoneSkinning, shapeOf } from './fighterArt.ts'
import { FLOOR_INK } from './layers.ts'

patchTwoBoneSkinning()

// A bright contour around an opponent, cut cleanly against scorched ground
// and against other dark bodies in a crowd. Each fighter marks its own pixels
// in the stencil, then six nudged copies fill in just outside of them.
const COPIES = 6
// Width of the contour as a fraction of the picture's height.
const WIDTH = 0.0026
const nudge = { value: new Vector2() }
export function frameOutlines(aspect: number, weight = 1) {
  const width = 2 * WIDTH * weight
  nudge.value.set(width / aspect, width)
}

// Fighters share their geometry, and so do the copies. Disposing of one would
// release the vertex buffers of the original.
const shells = new WeakMap<BufferGeometry, InstancedBufferGeometry>()
function shell(source: BufferGeometry) {
  let copy = shells.get(source)
  if (!copy) {
    copy = new InstancedBufferGeometry()
    copy.index = shapeOf(source).index
    copy.attributes = source.attributes
    copy.instanceCount = COPIES
    shells.set(source, copy)
  }
  return copy
}

let used = 0
export function outlineKey() {
  used = (used % (FLOOR_INK - 1)) + 1
  return used
}

export function markSilhouette(source: Mesh, key: number) {
  const own = source.material as Material
  own.stencilWrite = true
  own.stencilFunc = AlwaysStencilFunc
  own.stencilZPass = ReplaceStencilOp
  own.stencilRef = key
  return own
}

// Monsters stay traced through flames and smoke. Rival players keep their
// cover when they step into a cloud.
// `lean` brings the line toward the camera so the paving doesn't swallow the
// feet. `team` colors the line, and thickens it to carry the color.
export function outline(source: Mesh, key: number, through: boolean, lean = 0.07, team?: string) {
  const own = markSilhouette(source, key)
  const material = new MeshBasicMaterial({
    color: team ?? 0xfffbe8,
    fog: false,
    toneMapped: false,
    depthWrite: false,
    transparent: through,
    // Both sides of loose cloth print the same opaque stencil color.
    forceSinglePass: true,
    side: own.side,
    stencilWrite: true,
    stencilFunc: NotEqualStencilFunc,
    stencilRef: key,
  })
  material.onBeforeCompile = (shader) => {
    shader.uniforms.nudge = nudge
    shader.uniforms.lean = { value: lean }
    shader.uniforms.weight = { value: team ? 1.7 : 1 }
    shader.vertexShader =
      'uniform vec2 nudge;uniform float lean;uniform float weight;\n' +
      shader.vertexShader.replace('#include <skinnormal_vertex>', '').replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        float spoke=float(gl_InstanceID)*${((Math.PI * 2) / COPIES).toFixed(6)};
        vec4 near=projectionMatrix*vec4(mvPosition.xyz+vec3(0.,0.,lean),1.);
        gl_Position.z=near.z/near.w*gl_Position.w;
        gl_Position.xy+=vec2(cos(spoke),sin(spoke))*nudge*weight*gl_Position.w;`,
      )
  }
  const geometry = shell(source.geometry)
  let contour: Mesh
  if (source instanceof SkinnedMesh) {
    const skin = new SkinnedMesh(geometry, material)
    skin.boundingSphere = source.boundingSphere
    skin.bind(source.skeleton, source.bindMatrix)
    source.parent!.add(skin)
    contour = skin
  } else {
    contour = new Mesh(geometry, material)
    source.add(contour)
  }
  contour.renderOrder = through ? 12 : 3
  contour.frustumCulled = false
  return contour
}
