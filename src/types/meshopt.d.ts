// Three ships the simplifier without types for it.
declare module 'three/addons/libs/meshopt_simplifier.module.js' {
  type Flag = 'LockBorder' | 'Sparse' | 'ErrorAbsolute' | 'Prune' | 'Regularize' | 'Permissive'
  type Simplified = [indices: Uint32Array, error: number]
  export const MeshoptSimplifier: {
    supported: boolean
    ready: Promise<void>
    simplify(
      indices: Uint32Array,
      positions: Float32Array,
      stride: number,
      target: number,
      error: number,
      flags?: Flag[],
    ): Simplified
    simplifyWithAttributes(
      indices: Uint32Array,
      positions: Float32Array,
      stride: number,
      attributes: Float32Array,
      attributeStride: number,
      weights: number[],
      lock: Uint8Array | null,
      target: number,
      error: number,
      flags?: Flag[],
    ): Simplified
  }
}
