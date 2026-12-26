// node tools/shadeTypes.mjs — list what three/tsl exports in src/types/tsl.d.ts.
import { readFileSync, writeFileSync } from 'node:fs'

const file = 'src/types/tsl.d.ts'
const old = readFileSync(file, 'utf8')
const head = old.slice(0, old.indexOf('export const '))
const names = Object.keys(await import('three/tsl')).filter(
  (n) => /^[A-Za-z_]\w*$/.test(n) && n !== 'default',
)
writeFileSync(
  file,
  head +
    names
      .sort()
      .map((n) => `export const ${n}: Make`)
      .join('\n') +
    '\n',
)
