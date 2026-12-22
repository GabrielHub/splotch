import { defineConfig } from 'vite-plus'
import { fighterFiles } from './tools/packFighter.mjs'

export default defineConfig({
  plugins: [fighterFiles()],
  fmt: { semi: false, singleQuote: true, printWidth: 110, trailingComma: 'all' },
  // Agent worktrees under .claude/ hold stale copies of the suite.
  test: { dir: 'tests' },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          includeDependenciesRecursively: false,
          groups: [
            { name: 'webgl', test: /node_modules[\\/]three[\\/]build[\\/]three\.module/ },
            { name: 'geometry', test: /node_modules[\\/]three[\\/]build[\\/]three\.core/ },
          ],
        },
      },
    },
  },
})
