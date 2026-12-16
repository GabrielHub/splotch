import { readdir, readFile, writeFile } from 'node:fs/promises'
import { brotliCompressSync, constants } from 'node:zlib'
import { join } from 'node:path'

const dir = 'dist'
for (const path of await readdir(dir, { recursive: true })) {
  if (!/\.(glb|css|js|svg)$/.test(path)) continue
  const raw = await readFile(join(dir, path))
  if (raw.length < 2048) continue
  const compressed = brotliCompressSync(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 7 } })
  if (compressed.length < raw.length) await writeFile(join(dir, path + '.br'), compressed)
}
