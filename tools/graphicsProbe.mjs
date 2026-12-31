// Runs in the page before the game and writes down what it asks of the graphics
// card, on WebGPU or on the WebGL fallback. Pass it to `page.addInitScript`.
//
// `__graphics.shaders` holds every shader with the time it was asked for and the
// time it was ready. `built` tells that the frame had to wait for it.
// `__graphics.calls` holds uploads, and calls that took over 3 ms.
export function graphicsProbe() {
  const log = (window.__graphics = { shaders: [], calls: [] })
  const timed = (proto, key, noted, about = () => '') => {
    const call = proto?.[key]
    if (!call) return
    proto[key] = function (...args) {
      const at = performance.now()
      const result = call.apply(this, args)
      const ms = performance.now() - at
      if (noted || ms > 3) log.calls.push({ at, ms: +ms.toFixed(1), name: key, about: about(...args) })
      return result
    }
  }

  if (window.GPUDevice) {
    const code = new WeakMap()
    const { createShaderModule, createRenderPipeline, createRenderPipelineAsync } = GPUDevice.prototype
    GPUDevice.prototype.createShaderModule = function (descriptor) {
      const made = createShaderModule.call(this, descriptor)
      code.set(made, descriptor.code.length)
      return made
    }
    const shader = (descriptor, built) => {
      const { label, vertex, fragment } = descriptor
      const size = (code.get(vertex.module) ?? 0) + (code.get(fragment?.module) ?? 0)
      const entry = { name: label ?? '', size, built, at: performance.now(), ready: 0 }
      log.shaders.push(entry)
      return entry
    }
    GPUDevice.prototype.createRenderPipeline = function (descriptor) {
      const entry = shader(descriptor, true)
      const made = createRenderPipeline.call(this, descriptor)
      entry.ready = performance.now()
      return made
    }
    GPUDevice.prototype.createRenderPipelineAsync = function (descriptor) {
      const entry = shader(descriptor, false)
      const made = createRenderPipelineAsync.call(this, descriptor)
      made.then(() => (entry.ready = performance.now())).catch(() => {})
      return made
    }
    const wide = ({ size }) => [
      size.width ?? size[0],
      size.height ?? size[1],
      size.depthOrArrayLayers ?? size[2] ?? 1,
    ]
    timed(GPUDevice.prototype, 'createTexture', true, (d) => wide(d).join('x') + ' ' + d.format)
    timed(GPUDevice.prototype, 'createBuffer')
    timed(GPUQueue.prototype, 'writeTexture')
    timed(GPUQueue.prototype, 'writeBuffer')
    timed(GPUQueue.prototype, 'copyExternalImageToTexture')
    timed(GPUQueue.prototype, 'submit')
  }

  const gl = WebGL2RenderingContext.prototype
  const sources = new WeakMap()
  const parts = new WeakMap()
  const { shaderSource, attachShader, linkProgram, getProgramParameter } = gl
  gl.shaderSource = function (shader, text) {
    sources.set(shader, text)
    return shaderSource.call(this, shader, text)
  }
  gl.attachShader = function (program, shader) {
    parts.set(program, [...(parts.get(program) ?? []), sources.get(shader) ?? ''])
    return attachShader.call(this, program, shader)
  }
  gl.linkProgram = function (program) {
    const texts = parts.get(program) ?? []
    const entry = { name: '', size: texts.join('').length, built: false, at: performance.now(), ready: 0 }
    linkProgram.call(this, program)
    log.shaders.push(entry)
    // Asking for anything but this status would wait for the compile.
    const parallel = this.getExtension('KHR_parallel_shader_compile')
    if (!parallel) return
    const poll = () => {
      const done =
        !this.isProgram(program) || getProgramParameter.call(this, program, parallel.COMPLETION_STATUS_KHR)
      if (done) entry.ready = performance.now()
      else setTimeout(poll, 4)
    }
    setTimeout(poll)
  }
  const numbers = (...a) =>
    a
      .filter((x) => typeof x === 'number')
      .slice(1, 7)
      .join('x')
  for (const key of ['texStorage2D', 'texStorage3D']) timed(gl, key, true, numbers)
  for (const key of ['texImage2D', 'texSubImage2D', 'texImage3D', 'texSubImage3D'])
    timed(gl, key, false, numbers)
  for (const key of [
    'bufferData',
    'getProgramParameter',
    'getProgramInfoLog',
    'getUniformLocation',
    'getActiveUniform',
  ])
    timed(gl, key)
  for (const key of [
    'generateMipmap',
    'readPixels',
    'drawElements',
    'drawArrays',
    'drawElementsInstanced',
    'clientWaitSync',
  ])
    timed(gl, key)
}
