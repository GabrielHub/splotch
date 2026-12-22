// Bundle the server into one JavaScript file for production. Node can read the
// TypeScript directly, but keeping its compiler around costs nearly half of the
// server's memory.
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
