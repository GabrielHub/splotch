import * as T from 'three'
import { sunlight, sunwardShader } from './sunlight.ts'

// Keep the two ink tones down each side of the leaf. Let a little light
// through the thin tips and roll off the peak of a nearby spell.
export function leafMaterial() {
  const mat = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide })
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.slant = sunlight.slant
    shader.vertexShader =
      sunwardShader +
      shader.vertexShader.replace(
        '#include <color_vertex>',
        /* glsl */ `
      #include <color_vertex>
      mat3 basis=mat3(instanceMatrix);
      vec3 n=normalize(basis*(normal/vec3(dot(basis[0],basis[0]),dot(basis[1],basis[1]),dot(basis[2],basis[2]))));
      float sun=dot(n,sunward());
      float tips=smoothstep(.08,.55,position.y);
      float through=max(0.,-sun);
      vColor.rgb*=.68+.46*max(0.,sun)+.48*through;
      vColor.rgb+=vec3(.18,.19,.045)*tips*(through+.35*(1.-abs(sun)));
    `,
      )
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      /* glsl */ `
        float rim=1.-abs(dot(normal,normalize(vViewPosition)));
        float peak=max(outgoingLight.r,max(outgoingLight.g,outgoingLight.b));
        vec3 light=outgoingLight/(1.+.65*peak);
        outgoingLight=diffuseColor.rgb*(.42+.23*rim*rim)+.84*light;
        #include <opaque_fragment>
      `,
    )
  }
  return mat
}

// A single tuft or flowering sprig per instance. The raised midrib and
// alternating sides keep each leaf readable from the overhead camera.
export function sprig(flower: boolean) {
  const points: number[] = [],
    colors: number[] = [],
    indices: number[] = []
  const tint = new T.Color()
  function blade(
    angle: number,
    foot: number,
    reach: number,
    lift: number,
    arch: number,
    width: number,
    base: string,
    tip: string,
  ) {
    const sn = Math.sin(angle),
      cs = Math.cos(angle)
    const dark = new T.Color(base),
      bright = new T.Color(tip)
    for (let j = 0; j <= 4; j++) {
      const u = j / 4
      const w = width * Math.sin(Math.PI * u) ** 0.72
      for (let side = -1; side <= 1; side++) {
        const across = side * w
        points.push(
          cs * reach * u - sn * across,
          foot + lift * u + arch * u * (1 - u) + (side === 0 ? w * 0.32 : 0),
          sn * reach * u + cs * across,
        )
        tint
          .copy(dark)
          .lerp(bright, u * u)
          .multiplyScalar(side === 0 ? 1.26 : side < 0 ? 0.42 : 1)
        colors.push(tint.r, tint.g, tint.b)
        if (j && side > -1) {
          const i = points.length / 3 - 1
          if (j > 1) indices.push(i - 4, i - 3, i)
          if (j < 4) indices.push(i - 4, i, i - 1)
        }
      }
    }
  }
  for (let i = 0; i < 8; i++) {
    const a = i * 2.4
    const grass = i % 3 === 0
    blade(
      a,
      0,
      0.59 - i * 0.047,
      grass ? 0.49 : 0.12 + i * 0.047,
      grass ? 0.34 : 1.12,
      grass ? 0.045 : 0.145,
      '#132539',
      i % 2 ? '#e2ff47' : '#69ed30',
    )
  }
  if (flower) {
    for (let i = 0; i < 5; i++) {
      const a = (i * Math.PI * 2) / 5
      blade(a, 0, 0.04, 0.67, 0, 0.04, '#347635', '#91d656')
      blade(a, 0.65, 0.31, 0.075, 0.24, 0.133, '#ff3471', '#fff6e0')
      blade(a, 0.68, 0.095, 0.16, 0.14, 0.07, '#ed8313', '#ffec50')
    }
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(points, 3))
  g.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  g.setIndex(indices)
  g.computeVertexNormals()
  return g
}
