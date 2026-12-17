import { readdir, readFile, writeFile } from 'node:fs/promises'
import { brotliCompressSync, constants, gzipSync } from 'node:zlib'
import { join } from 'node:path'

const dir = 'dist'
const COMPRESSIBLE = /\.(bin|glb|css|js|svg|html)$/
const TEXT = /\.(css|js|svg|html)$/

for (const path of await readdir(dir, { recursive: true })) {
  if (!COMPRESSIBLE.test(path)) continue
  const raw = await readFile(join(dir, path))
  if (raw.length < 256) continue
  const mode = TEXT.test(path) ? constants.BROTLI_MODE_TEXT : constants.BROTLI_MODE_GENERIC
  const brotli = brotliCompressSync(raw, {
    params: {
      [constants.BROTLI_PARAM_MODE]: mode,
      [constants.BROTLI_PARAM_QUALITY]: 11,
      [constants.BROTLI_PARAM_SIZE_HINT]: raw.length,
    },
  })
  if (brotli.length < raw.length) await writeFile(join(dir, path + '.br'), brotli)
  const gzip = gzipSync(raw, { level: 9 })
  if (gzip.length < raw.length) await writeFile(join(dir, path + '.gz'), gzip)
}
