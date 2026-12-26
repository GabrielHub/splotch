import { defineConfig } from 'vite-plus'
import { fighterFiles } from './tools/packFighter.mjs'

export default defineConfig({
  plugins: [fighterFiles()],
  // One copy of the engine. Its WebGPU build holds every class the plain one
  // does, apart from the old renderer.
  resolve: { alias: [{ find: /^three$/, replacement: 'three/webgpu' }] },
  fmt: { semi: false, singleQuote: true, printWidth: 110, trailingComma: 'all' },
  // Agent worktrees under .claude/ hold stale copies of the suite.
  test: { dir: 'tests' },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          includeDependenciesRecursively: false,
          groups: [
            { name: 'renderer', test: /node_modules[\\/]three[\\/]build[\\/]three\.(webgpu|tsl)/ },
            { name: 'geometry', test: /node_modules[\\/]three[\\/]build[\\/]three\.core/ },
          ],
        },
      },
    },
  },
})
