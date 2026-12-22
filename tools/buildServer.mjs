// Bundle the server into one JavaScript file for production. Node can read the
// TypeScript directly, but that keeps a compiler in memory.
import { copyFile } from 'node:fs/promises'
import { build } from 'vite-plus'

await build({
  configFile: false,
  logLevel: 'warn',
  publicDir: false,
  ssr: { noExternal: ['sirv', 'ws'] },
  build: {
    ssr: 'server/start.ts',
    outDir: 'dist-server',
    emptyOutDir: true,
    minify: false,
    rolldownOptions: { external: ['vite-plus'] },
  },
})
// The Windows controller reader is compiled from source when it is first used.
await copyFile('server/xinput.cs', 'dist-server/xinput.cs')
