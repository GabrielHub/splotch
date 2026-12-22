import {
  BackSide,
  DoubleSide,
  FrontSide,
  MeshDepthMaterial,
  type Camera,
  type InstancedMesh,
  type Material,
  type Mesh,
  type Scene,
  type SkinnedMesh,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from 'three'

// Keep one MeshDepthMaterial per (side, geometry variant) so Three.js does not
// release the previous variant's compiled WebGLProgram when compiling the next.
const shadowSide: Record<number, typeof FrontSide | typeof BackSide | typeof DoubleSide> = {
  [FrontSide]: BackSide,
  [BackSide]: FrontSide,
  [DoubleSide]: DoubleSide,
}
const depthMaterials = new Map<string, MeshDepthMaterial>()

function depthMaterialFor(mesh: Mesh, side: number) {
  const flipped = shadowSide[side] ?? BackSide
  const key =
    flipped +
    '|' +
    Number(!!(mesh as InstancedMesh).isInstancedMesh) +
    '|' +
    Number(!!(mesh as SkinnedMesh).isSkinnedMesh) +
    '|' +
    Number(!!(mesh as InstancedMesh).instanceColor)
  let mat = depthMaterials.get(key)
  if (!mat) {
    mat = new MeshDepthMaterial({ side: flipped })
    depthMaterials.set(key, mat)
  }
  return mat
}

export function compileShadowAsync(
  renderer: WebGLRenderer,
  mesh: Mesh,
  camera: Camera,
  scene: Scene,
  target: WebGLRenderTarget,
) {
  const prevMat = mesh.material
  const prevTarget = renderer.getRenderTarget()
  const base = Array.isArray(prevMat) ? prevMat[0] : (prevMat as Material)
  const side = base.shadowSide ?? base.side
  mesh.material = mesh.customDepthMaterial ?? depthMaterialFor(mesh, side)
  // Three draws shadows without the scene's fog, and fog is part of the key it
  // looks programs up by. With fog on, these would never be used.
  const { fog } = scene
  scene.fog = null
  renderer.setRenderTarget(target)
  try {
    return renderer.compileAsync(mesh, camera, scene)
  } finally {
    mesh.material = prevMat
    scene.fog = fog
    renderer.setRenderTarget(prevTarget)
  }
}
