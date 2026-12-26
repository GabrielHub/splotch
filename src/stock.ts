import {
  MeshBasicNodeMaterial,
  MeshLambertNodeMaterial,
  MeshPhongNodeMaterial,
  type NodeBuilder,
} from 'three/webgpu'
import { vec4 } from 'three/tsl'
import type { Renderer } from './passes.ts'
import { display, type Shade } from './shade.ts'

// Finish the color before the fog is laid over it, as Three's old materials
// did. The haze is mixed in the colors we picked it in.
const finish = (out: Shade) => vec4(display(out.rgb), out.a)

export class PlainBasic extends MeshBasicNodeMaterial {
  override setupOutput(builder: NodeBuilder, out: Shade) {
    return super.setupOutput(builder, finish(out) as never)
  }
}
export class PlainLambert extends MeshLambertNodeMaterial {
  override setupOutput(builder: NodeBuilder, out: Shade) {
    return super.setupOutput(builder, finish(this.shade(out)) as never)
  }
  // The light that reached the surface, before it is finished.
  protected shade(out: Shade): Shade {
    return out
  }
}
export class PlainPhong extends MeshPhongNodeMaterial {
  override setupOutput(builder: NodeBuilder, out: Shade) {
    return super.setupOutput(builder, finish(out) as never)
  }
}

export function useStock(renderer: Renderer) {
  const { library } = renderer as unknown as { library: { materialNodes: Map<string, unknown> } }
  library.materialNodes.set('MeshBasicMaterial', PlainBasic)
  library.materialNodes.set('MeshLambertMaterial', PlainLambert)
  library.materialNodes.set('MeshPhongMaterial', PlainPhong)
}
